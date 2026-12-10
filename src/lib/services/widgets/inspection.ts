import type {
	JsonValue,
	WidgetControlProbe,
	WidgetData,
	WidgetElement,
	WidgetFinding,
	WidgetIssue,
	WidgetLayout,
	WidgetReadFound,
	WidgetShownElement,
	WidgetShows,
	WidgetSourcesKnown,
	WidgetState,
	WidgetVisibility
} from '$lib/models/widgets';

/**
 * Faults a person sees in a widget, whatever it was built for (ADR 0043): a read that finds
 * nothing, a formula that fails, a choice on none of its options, a column no row fills, a
 * template that prints itself; and, reported without refusing anything, blank text, a table with
 * no rows, Markdown in plain text and a control that changes nothing else.
 *
 * Everything here is a function of the layout, its data and the state the formula rule worked
 * out from them, so the write path, the view, the agent tools and the evals reach one answer.
 *
 * The production fault this began from: a guide whose heading, texts, table and card read
 * `{ "$state": "/derived/topic.rows" }`. A `$state` path is a JSON Pointer, so `.rows` is part of
 * a key, every read found nothing, and the guide was saved and shown blank.
 */
export interface IWidgetInspectionService {
	/**
	 * The faults on `state`. Where the sources' rows are `unknown`, as when a layout is written,
	 * anything that reads them is left out: an empty list there says nothing about the widget.
	 */
	findings(
		layout: WidgetLayout,
		state: WidgetState,
		sources: WidgetSourcesKnown
	): readonly WidgetFinding[];
	/**
	 * The findings that refuse a create, as issues an author can act on: the structural faults, a
	 * choice on none of its options, and a key no row of a read-only table or chart holds.
	 */
	rejections(findings: readonly WidgetFinding[]): readonly WidgetIssue[];
	/**
	 * The refusing findings a layout write introduces: those in `after` that the stored layout,
	 * on the same data, did not already have. A fault the write does not touch refuses nothing.
	 */
	introduced(
		before: readonly WidgetFinding[],
		after: readonly WidgetFinding[]
	): readonly WidgetIssue[];
	/** Whether a finding is a fault the layout can never show past, whatever its data. */
	structural(finding: WidgetFinding): boolean;
	/**
	 * Where the view states a structural fault: `in-place`, instead of the part, only for a leaf
	 * that no repeat draws and a person does not operate; `listed` once under the widget for any
	 * other, so a card keeps its children, every row of a repeat still renders and a control stays
	 * usable. A finding that is not structural is not stated in the view at all.
	 */
	placement(layout: WidgetLayout, finding: WidgetFinding): 'in-place' | 'listed' | 'none';
	/** Each choice, slider and number that steers the widget, moved to its other values. */
	controlProbes(layout: WidgetLayout, data: WidgetData): readonly WidgetControlProbe[];
	/**
	 * What the widget shows on `state`, with every fault a person would notice. `moved` holds the
	 * states of `controlProbes`, so a control that changes nothing else is reported.
	 */
	shows(input: {
		readonly layout: WidgetLayout;
		readonly state: WidgetState;
		readonly moved: readonly {
			readonly probe: WidgetControlProbe;
			readonly states: readonly WidgetData[];
		}[];
	}): WidgetShows;
	/** A finding as one line a person or an agent can act on. */
	describe(finding: WidgetFinding): string;
}

type JsonObject = { readonly [key: string]: JsonValue };

const isObject = (value: JsonValue | undefined): value is JsonObject =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const tokens = (pointer: string): readonly string[] =>
	pointer === ''
		? []
		: pointer
				.slice(1)
				.split('/')
				.map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));

const pointerOf = (path: readonly string[]): string =>
	path.map((token) => `/${token.replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');

const read = (document: JsonValue, pointer: string): JsonValue | undefined =>
	tokens(pointer).reduce<JsonValue | undefined>(
		(current, key) =>
			Array.isArray(current) ? current[Number(key)] : isObject(current) ? current[key] : undefined,
		document
	);

/** The shortest part of `pointer` that reads `null`, or that nothing is there at all. */
const foundAlong = (document: JsonValue, pointer: string): WidgetReadFound => {
	const path = tokens(pointer);
	for (let length = 1; length <= path.length; length += 1) {
		const at = pointerOf(path.slice(0, length));
		if (read(document, at) === null) return { kind: 'null', at };
	}
	return { kind: 'nothing' };
};

/** Where a prop is read: the rendered state, and the current item inside a repeat. */
interface Scope {
	readonly state: JsonValue;
	readonly item?: { readonly value: JsonValue; readonly index: number };
	/** Inside a repeat over rows the inspection cannot know, such as unknown sources. */
	readonly uncertain: boolean;
}

/** One element as it is drawn: once, or once per item of the repeat around it. */
interface Drawn {
	readonly key: string;
	readonly element: WidgetElement;
	readonly scope: Scope;
	readonly repeated: boolean;
	/** The drawn element it sits in, for a card's body. */
	readonly parent: Drawn | undefined;
}

/** A field of the current item; `owner/name` reads a nested field, as json-render's `getByPath` does. */
const itemField = (scope: Scope, field: string): JsonValue | undefined =>
	scope.item === undefined
		? undefined
		: field === ''
			? scope.item.value
			: read(scope.item.value, field.startsWith('/') ? field : `/${field}`);

/** A `${…}` read in a template: a pointer, or a field of the current item as json-render reads it. */
const TEMPLATE_READ = /\$\{([^}]+)\}/g;

const templateRead = (scope: Scope, raw: string): JsonValue | undefined => {
	if (raw.startsWith('/')) return read(scope.state, raw);
	const fromItem = scope.item === undefined ? undefined : read(scope.item.value, `/${raw}`);
	return fromItem ?? read(scope.state, `/${raw}`);
};

const resolve = (value: JsonValue | undefined, scope: Scope): JsonValue | undefined => {
	if (!isObject(value)) return value;
	if (typeof value.$state === 'string') return read(scope.state, value.$state);
	if (typeof value.$bindState === 'string') return read(scope.state, value.$bindState);
	if (typeof value.$item === 'string') return itemField(scope, value.$item);
	if (typeof value.$bindItem === 'string') return itemField(scope, value.$bindItem);
	if (value.$index === true) return scope.item?.index;
	if (typeof value.$template === 'string')
		return value.$template.replace(TEMPLATE_READ, (_match, raw: string) => {
			const found = templateRead(scope, raw);
			return found === undefined || found === null ? '' : String(found);
		});
	return value;
};

/** json-render's visibility rules, as `widgetVisibilitySchema` admits them. */
const visible = (condition: WidgetVisibility | undefined, scope: Scope): boolean => {
	if (condition === undefined || typeof condition === 'boolean') return condition ?? true;
	if (Array.isArray(condition)) return condition.every((entry) => visible(entry, scope));
	if ('$and' in condition) return condition.$and.every((entry) => visible(entry, scope));
	if ('$or' in condition) return condition.$or.some((entry) => visible(entry, scope));
	const actual =
		'$state' in condition
			? read(scope.state, condition.$state)
			: '$item' in condition
				? itemField(scope, condition.$item)
				: scope.item?.index;
	const operand = (raw: JsonValue | undefined) =>
		raw === undefined ? undefined : resolve(raw, scope);
	const number = (value: JsonValue | undefined) => (typeof value === 'number' ? value : 0);
	const checks: boolean[] = [];
	if ('eq' in condition)
		checks.push(JSON.stringify(actual) === JSON.stringify(operand(condition.eq)));
	if ('neq' in condition)
		checks.push(JSON.stringify(actual) !== JSON.stringify(operand(condition.neq)));
	if ('gt' in condition) checks.push(number(actual) > number(operand(condition.gt)));
	if ('gte' in condition) checks.push(number(actual) >= number(operand(condition.gte)));
	if ('lt' in condition) checks.push(number(actual) < number(operand(condition.lt)));
	if ('lte' in condition) checks.push(number(actual) <= number(operand(condition.lte)));
	const held = checks.length > 0 ? checks.every(Boolean) : Boolean(actual);
	return condition.not === true ? !held : held;
};

/** The `$state` pointers a visibility condition reads. */
const visibilityReads = (condition: WidgetVisibility | undefined): readonly string[] => {
	if (condition === undefined || typeof condition === 'boolean') return [];
	if (Array.isArray(condition)) return condition.flatMap(visibilityReads);
	if ('$and' in condition) return condition.$and.flatMap(visibilityReads);
	if ('$or' in condition) return condition.$or.flatMap(visibilityReads);
	return '$state' in condition ? [condition.$state] : [];
};

/** Every element a person sees on `state`, in order, with the scope it is drawn in. */
const drawn = (layout: WidgetLayout, state: JsonValue, unknown: Unknown): readonly Drawn[] => {
	const visit = (
		key: string,
		scope: Scope,
		repeated: boolean,
		parent: Drawn | undefined,
		path: readonly string[]
	): Drawn[] => {
		const element = layout.elements[key];
		if (!element || path.includes(key) || !visible(element.visible, scope)) return [];
		const self: Drawn = { key, element, scope, repeated, parent };
		const inside = (inner: Scope, innerRepeated: boolean) =>
			element.children.flatMap((child) => visit(child, inner, innerRepeated, self, [...path, key]));
		if (!element.repeat) return [self, ...inside(scope, repeated)];
		const list = read(scope.state, element.repeat.statePath);
		const uncertain = scope.uncertain || isUnknown(unknown, element.repeat.statePath);
		return [
			self,
			...(Array.isArray(list)
				? list.flatMap((value, index) =>
						inside({ ...scope, uncertain, item: { value, index } }, true)
					)
				: [])
		];
	};
	return visit(layout.root, { state, uncertain: false }, false, undefined, []);
};

/** Text a person would read, or '' when the value shows nothing. */
const shown = (value: JsonValue | undefined): string =>
	typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

/** Choices: their value must be one of their options. */
const CHOICES: ReadonlySet<string> = new Set(['Select']);

/** Controls that steer the widget: a choice, a slider or a number the rest should follow. */
const DRIVERS: ReadonlySet<string> = new Set(['Select', 'Slider', 'NumberInput']);

const ROW_TABLES: ReadonlySet<string> = new Set(['Table', 'DataTable']);
const CHARTS: ReadonlySet<string> = new Set(['LineChart', 'AreaChart', 'BarChart']);

/** Props whose text a person reads as it is written. */
const TEXT_PROPS: Readonly<Record<string, readonly string[]>> = {
	Heading: ['text'],
	Text: ['text'],
	Badge: ['text'],
	Card: ['title', 'description'],
	Callout: ['title', 'text'],
	Metric: ['label', 'value', 'detail']
};

const MARKDOWN = /\*\*[^*\n]+\*\*|__[^_\n]+__|^#{1,6}\s/m;

/**
 * The pointer a dotted path meant, when reading it slash by slash finds something: the guide's
 * `/derived/topic.rows` meant `/derived/topic/rows`.
 */
const memberSyntaxIntent = (pointer: string, state: JsonValue): string | undefined => {
	if (!tokens(pointer).some((token) => token.includes('.'))) return undefined;
	const intended = pointer.replaceAll('.', '/');
	const found = read(state, intended);
	return found === undefined || found === null ? undefined : intended;
};

interface PropRead {
	readonly read: string;
	readonly pointer?: string;
	readonly found: JsonValue | undefined;
	readonly binds: boolean;
}

/** The reads a prop makes: `$state`, `$bindState`, `$item`, `$bindItem`, and each `${…}`. */
const readsOf = (value: JsonValue, scope: Scope): readonly PropRead[] => {
	if (!isObject(value)) return [];
	if (typeof value.$state === 'string')
		return [
			{
				read: `$state ${value.$state}`,
				pointer: value.$state,
				found: read(scope.state, value.$state),
				binds: false
			}
		];
	if (typeof value.$bindState === 'string')
		return [
			{
				read: `$bindState ${value.$bindState}`,
				pointer: value.$bindState,
				found: read(scope.state, value.$bindState),
				binds: true
			}
		];
	if (typeof value.$item === 'string')
		return [{ read: `$item ${value.$item}`, found: itemField(scope, value.$item), binds: false }];
	if (typeof value.$bindItem === 'string')
		return [
			{
				read: `$bindItem ${value.$bindItem}`,
				found: itemField(scope, value.$bindItem),
				binds: true
			}
		];
	if (typeof value.$template === 'string')
		return [...value.$template.matchAll(TEMPLATE_READ)].map(([, raw = '']) => ({
			read: `$template \${${raw}}`,
			...(raw.startsWith('/') ? { pointer: raw } : {}),
			found: templateRead(scope, raw),
			binds: false
		}));
	return [];
};

/** Pointers a button reads when pressed: a field typed into before "Add". */
const pressReads = (layout: WidgetLayout): ReadonlySet<string> =>
	new Set(
		Object.values(layout.elements).flatMap((element) =>
			Object.values(element.on ?? {})
				.flatMap((binding) => (Array.isArray(binding) ? binding : [binding]))
				.flatMap((binding) => [
					...JSON.stringify(binding.params ?? {}).matchAll(/"\$state":"([^"]*)"/g)
				])
				.map(([, pointer = '']) => pointer)
		)
	);

const writePointer = (document: JsonValue, pointer: string, value: JsonValue): JsonValue => {
	const write = (current: JsonValue | undefined, path: readonly string[]): JsonValue => {
		const [head, ...rest] = path;
		if (head === undefined) return value;
		if (Array.isArray(current)) {
			const next = [...current];
			next[Number(head)] = write(current[Number(head)], rest);
			return next;
		}
		const base: JsonObject = isObject(current) ? current : {};
		return { ...base, [head]: write(base[head], rest) };
	};
	return write(document, tokens(pointer));
};

/**
 * What is not known where a widget is inspected: nothing, or its sources' rows and the formulas
 * over them, as when a layout is written.
 */
type Unknown =
	| { readonly kind: 'nothing' }
	| { readonly kind: 'sources'; readonly derived: ReadonlySet<string> };

const KNOWN: Unknown = { kind: 'nothing' };

const unknownOf = (state: WidgetState, sources: WidgetSourcesKnown): Unknown =>
	sources === 'known' ? KNOWN : { kind: 'sources', derived: new Set(state.sourceDerived) };

/** Whether a pointer reads rows that are not known: a source, or a formula over one. */
const isUnknown = (unknown: Unknown, pointer: string): boolean => {
	if (unknown.kind === 'nothing') return false;
	const [root, name] = tokens(pointer);
	return (
		root === 'sources' || (root === 'derived' && name !== undefined && unknown.derived.has(name))
	);
};

const numberCandidates = (
	element: WidgetElement,
	current: JsonValue | undefined
): readonly number[] => {
	const { min, max } = element.props;
	const now = typeof current === 'number' ? current : 0;
	const bounded = (value: number) =>
		(typeof min !== 'number' || value >= min) && (typeof max !== 'number' || value <= max);
	return [
		...(typeof min === 'number' ? [min] : []),
		...(typeof max === 'number' ? [max] : []),
		now + 1,
		now * 2 + 10
	].filter((value) => value !== now && bounded(value));
};

const optionsOf = (element: WidgetElement): readonly JsonObject[] =>
	Array.isArray(element.props.options) ? element.props.options.filter(isObject) : [];

const brief = (text: string, length = 60): string =>
	text.length > length ? `${text.slice(0, length - 1)}…` : text;

const rowText = (row: JsonValue, keys: readonly string[]): string =>
	isObject(row) ? keys.map((key) => shown(row[key]) || '–').join(' | ') : shown(row);

/** One element in brief: its words, its choice, or its rows and the first of them. */
const showsOf = (at: Drawn): string => {
	const prop = (name: string) => resolve(at.element.props[name], at.scope);
	const label = shown(prop('label'));
	const labelled = (value: string) => (label ? `${label}: ${value}` : value);
	switch (at.element.type) {
		case 'Heading':
		case 'Text':
		case 'Badge':
			return brief(shown(prop('text'))) || '(nothing)';
		case 'Callout':
			return (
				brief([shown(prop('title')), shown(prop('text'))].filter(Boolean).join(' — ')) ||
				'(nothing)'
			);
		case 'Steps': {
			const items = prop('items');
			const list = Array.isArray(items) ? items.filter(isObject) : [];
			const first = list[0];
			return `${list.length} step${list.length === 1 ? '' : 's'}${first ? `; first: ${brief(shown(first.title))}` : ''}`;
		}
		case 'Metric':
			return labelled(shown(prop('value')) || '(nothing)');
		case 'Card':
			return [shown(prop('title')), shown(prop('description'))].filter(Boolean).join(' — ');
		case 'Select': {
			const options = optionsOf(at.element);
			const index = options.findIndex((option) => option.value === prop('value'));
			const chosen = options[index];
			return labelled(
				chosen ? `${shown(chosen.label)} (${index + 1} of ${options.length})` : '(no choice)'
			);
		}
		case 'Checkbox':
			return labelled(prop('checked') === true ? 'ticked' : 'not ticked');
		case 'Table':
		case 'DataTable':
		case 'LineChart':
		case 'AreaChart':
		case 'BarChart': {
			const rows = prop('rows');
			const list = Array.isArray(rows) ? rows : [];
			const keys = ROW_TABLES.has(at.element.type)
				? (Array.isArray(at.element.props.columns) ? at.element.props.columns : [])
						.filter(isObject)
						.map((column) => String(column.key))
				: [
						String(at.element.props.x),
						...(Array.isArray(at.element.props.series) ? at.element.props.series : [])
							.filter(isObject)
							.map((series) => String(series.key))
					];
			const first = list[0];
			return `${list.length} row${list.length === 1 ? '' : 's'}${
				first === undefined ? '' : `; first: ${brief(rowText(first, keys), 80)}`
			}`;
		}
		case 'Progress':
			return labelled(`${shown(prop('value'))} of ${shown(prop('max'))}`);
		case 'Button':
			return label || '(no label)';
		default:
			return labelled(brief(shown(prop('value'))) || '(empty)');
	}
};

/** Everything a drawn element puts on screen, for telling two states apart. */
const fingerprint = (layout: WidgetLayout, state: JsonValue, without: string): string =>
	JSON.stringify(
		drawn(layout, state, KNOWN)
			.filter((at) => at.key !== without)
			.map((at) => [
				at.key,
				Object.fromEntries(
					Object.entries(at.element.props).map(([name, value]) => [name, resolve(value, at.scope)])
				)
			])
	);

/** Whether a drawn element puts anything on screen a person can read or use. */
const showsSomething = (all: readonly Drawn[], at: Drawn): boolean => {
	const prop = (name: string) => resolve(at.element.props[name], at.scope);
	switch (at.element.type) {
		case 'Heading':
		case 'Text':
		case 'Badge':
		case 'Callout':
			return shown(prop('text')) !== '';
		case 'Steps': {
			const items = prop('items');
			return Array.isArray(items) && items.length > 0;
		}
		case 'Metric':
			return shown(prop('value')) !== '';
		case 'Divider':
			return false;
		case 'Stack':
		case 'Grid':
		case 'Card':
			return (
				(at.element.type === 'Card' &&
					(shown(prop('title')) !== '' || shown(prop('description')) !== '')) ||
				all.some((child) => child.parent === at && showsSomething(all, child))
			);
		default: {
			// An editable table is a place to type even while it has no rows, and a table with its
			// own empty message says what its emptiness means.
			if (!(ROW_TABLES.has(at.element.type) || CHARTS.has(at.element.type))) return true;
			if (at.element.type === 'DataTable') return true;
			const empty = prop('empty');
			if (typeof empty === 'string' && empty.trim() !== '') return true;
			const rows = prop('rows');
			return Array.isArray(rows) && rows.length > 0;
		}
	}
};

const keyFindings = (at: Drawn, rows: readonly JsonValue[]): readonly WidgetFinding[] => {
	const records = rows.filter(isObject);
	if (records.length === 0) return [];
	const rowKeys = [...new Set(records.flatMap((row) => Object.keys(row)))];
	const missing = (key: string) => records.every((row) => row[key] === undefined);
	const finding = (part: 'column' | 'series' | 'x', key: string, label: string): WidgetFinding => ({
		kind: 'missing-key',
		element: at.key,
		table: at.element.type === 'DataTable' ? 'editable' : 'read-only',
		part,
		key,
		label,
		rowKeys
	});
	if (ROW_TABLES.has(at.element.type))
		return (Array.isArray(at.element.props.columns) ? at.element.props.columns : [])
			.filter(isObject)
			.flatMap((column) =>
				typeof column.key === 'string' && missing(column.key)
					? [finding('column', column.key, typeof column.label === 'string' ? column.label : '')]
					: []
			);
	const x = at.element.props.x;
	return [
		...(typeof x === 'string' && missing(x) ? [finding('x', x, x)] : []),
		...(Array.isArray(at.element.props.series) ? at.element.props.series : [])
			.filter(isObject)
			.flatMap((series) =>
				typeof series.key === 'string' && missing(series.key)
					? [finding('series', series.key, typeof series.label === 'string' ? series.label : '')]
					: []
			)
	];
};

/**
 * The data keys a layout can write: the first key of every `$bindState`, and of every action's
 * `statePath` and `clearStatePath`. A read of a key the data lacks is a value not set yet when
 * something here can set it, and a read that can never show anything when nothing can.
 */
const writtenKeys = (layout: WidgetLayout): ReadonlySet<string> =>
	new Set(
		Object.values(layout.elements)
			.flatMap((element) => [
				...Object.values(element.props).flatMap((value) =>
					isObject(value) && typeof value.$bindState === 'string' ? [value.$bindState] : []
				),
				...Object.values(element.on ?? {})
					.flatMap((binding) => (Array.isArray(binding) ? binding : [binding]))
					.flatMap((binding) =>
						[binding.params?.statePath, binding.params?.clearStatePath].filter(
							(pointer): pointer is string => typeof pointer === 'string'
						)
					)
			])
			.flatMap((pointer) => tokens(pointer).slice(0, 1))
	);

/** The structural fault of a pointer, if it has one: a read the layout can never fill. */
const structuralFault = (
	layout: WidgetLayout,
	data: WidgetData,
	state: JsonValue,
	written: ReadonlySet<string>,
	place: { readonly element: string; readonly at: string },
	pointer: string
): WidgetFinding | undefined => {
	const intended = memberSyntaxIntent(pointer, state);
	if (intended) return { kind: 'member-syntax', ...place, pointer, intended };
	const [head, name] = tokens(pointer);
	if (head === 'derived' || head === 'sources') {
		const declared = Object.keys((head === 'derived' ? layout.derived : layout.sources) ?? {});
		return name !== undefined && !declared.includes(name)
			? { kind: 'undeclared-root', ...place, pointer, root: head, declared }
			: undefined;
	}
	return head !== undefined && !Object.hasOwn(data, head) && !written.has(head)
		? { kind: 'unwritable', ...place, pointer, key: head }
		: undefined;
};

/** What a person sees wrong on `state`, before any control is moved. */
const findingsOn = (
	layout: WidgetLayout,
	state: WidgetState,
	sources: WidgetSourcesKnown
): readonly WidgetFinding[] => {
	const unknown = unknownOf(state, sources);
	const all = drawn(layout, state.state, unknown);
	const written = writtenKeys(layout);
	const data = state.state;
	const found = new Map<string, WidgetFinding>();
	/** One finding per fault: a repeated element is one element, whatever its rows say. */
	const add = (key: string, finding: WidgetFinding) => {
		if (!found.has(key)) found.set(key, finding);
	};
	const addOnce = (finding: WidgetFinding) => add(JSON.stringify(finding), finding);
	/** Elements whose reads show nothing now, or whose rows are not known here. */
	const quiet = new Set<string>();

	/** Formulas with no value on this data: a read of one is explained by the formula's finding. */
	const failed = new Set<string>();
	for (const issue of state.issues) {
		const name = issue.path.match(/^\/layout\/derived\/([^/]+)$/)?.[1];
		if (name && !(sources === 'unknown' && state.sourceDerived.includes(name))) {
			failed.add(name);
			addOnce({ kind: 'formula', name, message: issue.message });
		}
	}

	/** A pointer read on an element: its structural fault, or what it shows now. */
	const readPointer = (
		at: Drawn,
		prop: string,
		label: string,
		pointer: string,
		report: boolean
	) => {
		const value = read(at.scope.state, pointer);
		if (value !== undefined && value !== null) return;
		quiet.add(at.key);
		const fault = structuralFault(
			layout,
			data,
			at.scope.state,
			written,
			{ element: at.key, at: prop },
			pointer
		);
		if (fault) return addOnce(fault);
		if (!report || isUnknown(unknown, pointer) || at.scope.uncertain) return;
		const along = foundAlong(at.scope.state, pointer);
		const formula = along.kind === 'null' ? along.at.match(/^\/derived\/([^/]+)$/)?.[1] : undefined;
		if (formula !== undefined && failed.has(formula)) return;
		addOnce({ kind: 'unresolved', element: at.key, at: prop, read: label, found: along });
	};

	for (const at of all) {
		const { key, element, scope } = at;
		if (element.repeat) {
			const list = read(scope.state, element.repeat.statePath);
			if (list !== undefined && list !== null && !Array.isArray(list))
				addOnce({
					kind: 'unresolved',
					element: key,
					at: 'repeat',
					read: `repeat ${element.repeat.statePath} (not a list)`,
					found: { kind: 'nothing' }
				});
			else
				readPointer(
					at,
					'repeat',
					`repeat ${element.repeat.statePath}`,
					element.repeat.statePath,
					true
				);
		}
		// An unset flag hides what it guards; only a flag nothing can ever set is a fault.
		for (const pointer of visibilityReads(element.visible))
			readPointer(at, 'visible', `visible ${pointer}`, pointer, false);
		for (const [prop, value] of Object.entries(element.props)) {
			if (isObject(value) && typeof value.$template === 'string') {
				const open = value.$template.lastIndexOf('${');
				if (open !== -1 && !value.$template.slice(open).includes('}'))
					addOnce({ kind: 'unclosed-template', element: key, at: prop, text: value.$template });
			}
			for (const reading of readsOf(value, scope)) {
				if (reading.found !== undefined && reading.found !== null) continue;
				// A control may start empty: a field to type in, a number not given yet. A choice is
				// held to its options by the choice rule below.
				if (reading.pointer) readPointer(at, prop, reading.read, reading.pointer, !reading.binds);
				else if (!reading.binds && !scope.uncertain) {
					quiet.add(key);
					addOnce({
						kind: 'unresolved',
						element: key,
						at: prop,
						read: reading.read,
						found: reading.found === null ? { kind: 'null', at: reading.read } : { kind: 'nothing' }
					});
				}
			}
		}
	}

	for (const at of all) {
		const { key, element, scope } = at;
		const prop = (name: string) => resolve(element.props[name], scope);
		const settled = !quiet.has(key) && !scope.uncertain;
		switch (element.type) {
			case 'Heading':
			case 'Text':
			case 'Callout':
				// A literal "" is a spacer written on purpose; a read that comes back empty is not.
				if (settled && isObject(element.props.text) && shown(prop('text')) === '')
					addOnce({ kind: 'blank', element: key, what: 'text' });
				break;
			case 'Metric':
				if (settled && isObject(element.props.value) && shown(prop('value')) === '')
					addOnce({ kind: 'blank', element: key, what: 'metric' });
				break;
			case 'Card':
				// A body whose parts show nothing now is reported through those parts.
				if (
					!all.some((child) => child.parent === at && quiet.has(child.key)) &&
					shown(prop('title')) !== '' &&
					shown(prop('description')) === '' &&
					element.children.length > 0 &&
					!all.some((child) => child.parent === at && showsSomething(all, child))
				)
					addOnce({ kind: 'blank', element: key, what: 'card-body' });
				break;
		}
		if (CHOICES.has(element.type) && !scope.uncertain) {
			const value = prop('value');
			const options = optionsOf(element);
			const first = options[0];
			if (first && !options.some((option) => option.value === value))
				addOnce({
					kind: 'off-options',
					element: key,
					value: value ?? null,
					first: shown(first.value)
				});
		}
		if ((ROW_TABLES.has(element.type) || CHARTS.has(element.type)) && !scope.uncertain) {
			const rows = prop('rows');
			const rowsPointer = isObject(element.props.rows)
				? (element.props.rows.$state ?? element.props.rows.$bindState)
				: undefined;
			if (typeof rowsPointer === 'string' && isUnknown(unknown, rowsPointer)) continue;
			if (Array.isArray(rows)) {
				for (const finding of keyFindings(at, rows)) addOnce(finding);
				const empty = element.props.empty;
				// A table that says what its emptiness means says it to the person already.
				if (
					rows.length === 0 &&
					element.type !== 'DataTable' &&
					!(typeof empty === 'string' && empty.trim() !== '')
				)
					addOnce({ kind: 'no-rows', element: key });
			}
		}
		for (const name of TEXT_PROPS[element.type] ?? []) {
			const text = prop(name);
			if (typeof text === 'string' && MARKDOWN.test(text))
				add(`markdown:${key}:${name}`, { kind: 'markdown', element: key, at: name, text });
		}
	}
	return [...found.values()];
};

/** Parts a person operates: replacing one would take the control away. */
const OPERATED: ReadonlySet<string> = new Set([
	'TextInput',
	'NumberInput',
	'Slider',
	'Select',
	'Checkbox',
	'Button',
	'DataTable'
]);

/** Whether a repeat around `key` draws it once per row. */
const repeatedIn = (layout: WidgetLayout, key: string): boolean => {
	const parents = Object.entries(layout.elements).filter(([, element]) =>
		element.children.includes(key)
	);
	return parents.some(
		([parent, element]) => element.repeat !== undefined || repeatedIn(layout, parent)
	);
};

/** Faults the layout can never show past, whatever its data. */
const STRUCTURAL: ReadonlySet<WidgetFinding['kind']> = new Set([
	'member-syntax',
	'undeclared-root',
	'unwritable',
	'unclosed-template'
]);

/**
 * Findings that refuse a create, and a layout write that introduces them: the structural faults,
 * a choice on none of its options, and a key that no row of a read-only table or chart holds.
 */
const refuses = (finding: WidgetFinding): boolean =>
	STRUCTURAL.has(finding.kind) ||
	finding.kind === 'off-options' ||
	(finding.kind === 'missing-key' && finding.table === 'read-only');

const expression = (at: string): string =>
	at === 'repeat' ? '`repeat.statePath`' : at === 'visible' ? '`visible`' : '`$state`';

const listed = (names: readonly string[]): string => names.map((name) => `\`${name}\``).join(', ');

const describe = (finding: WidgetFinding): string => {
	switch (finding.kind) {
		case 'unresolved':
			return finding.found.kind === 'null'
				? `\`${finding.read}\` shows nothing now: \`${finding.found.at}\` is null on this data, as when a formula matches no record.`
				: `\`${finding.read}\` shows nothing now: the value is not in this data.`;
		case 'member-syntax':
			return `\`${finding.pointer}\` finds nothing; ${expression(finding.at)} takes a JSON pointer: \`${finding.intended}\``;
		case 'undeclared-root': {
			const name = tokens(finding.pointer)[1] ?? '';
			const kind = finding.root === 'derived' ? 'formula' : 'source';
			return `\`${finding.pointer}\` names no ${kind} in this layout; ${
				finding.declared.length > 0
					? `its ${kind}s are ${listed(finding.declared)}`
					: `it has no ${kind}s`
			}. Read one of them, or add \`${name}\` to \`${finding.root}\`.`;
		}
		case 'unwritable':
			return `\`${finding.pointer}\` reads \`${finding.key}\`, which the data does not hold and nothing in this layout writes, so it shows nothing whatever the data holds. Read a key the data holds, or bind an input or an action to it.`;
		case 'formula':
			return `The formula has no value on this data: ${finding.message}.`;
		case 'off-options':
			return `A choice shows no option while its value is none of its options, and ${JSON.stringify(finding.value)} is not one of them. Name an option for that value, or start the choice on one of them, such as "${finding.first}".`;
		case 'missing-key':
			return `${finding.part === 'column' ? 'Column' : finding.part === 'series' ? 'Series' : 'The x axis'} "${finding.key}"${finding.label && finding.label !== finding.key ? ` (${finding.label})` : ''} is in no row; the rows have ${finding.rowKeys.map((key) => `"${key}"`).join(', ') || 'no fields'}.`;
		case 'unclosed-template':
			return `The template has a \`\${\` that never closes, so it prints the read itself: "${brief(finding.text, 80)}". Close each read with \`}\`.`;
		case 'blank':
			return finding.what === 'card-body'
				? `Card ${finding.element} shows a title and no body.`
				: `${finding.element} shows no ${finding.what === 'metric' ? 'value' : 'text'}.`;
		case 'no-rows':
			return `${finding.element} has no rows on this data.`;
		case 'markdown':
			return `${finding.element} prints Markdown as typed, since widget text is plain: "${brief(finding.text)}".`;
		case 'dead-control':
			return `Control "${finding.label}" (${finding.element}) changes nothing else the widget shows when it moves.`;
	}
};

const issuePath = (finding: WidgetFinding): string => {
	switch (finding.kind) {
		case 'formula':
			return `/layout/derived/${finding.name}`;
		case 'unresolved':
		case 'member-syntax':
		case 'undeclared-root':
		case 'unwritable':
		case 'unclosed-template':
			return finding.at === 'repeat' || finding.at === 'visible'
				? `/layout/elements/${finding.element}/${finding.at}`
				: `/layout/elements/${finding.element}/props/${finding.at}`;
		case 'off-options':
			return `/layout/elements/${finding.element}/props/value`;
		case 'missing-key':
			return `/layout/elements/${finding.element}/props/${finding.part === 'column' ? 'columns' : finding.part}`;
		default:
			return `/layout/elements/${'element' in finding ? finding.element : ''}`;
	}
};

const asIssue = (finding: WidgetFinding): WidgetIssue => ({
	path: issuePath(finding),
	message: describe(finding)
});

export class WidgetInspectionService implements IWidgetInspectionService {
	findings(
		layout: WidgetLayout,
		state: WidgetState,
		sources: WidgetSourcesKnown
	): readonly WidgetFinding[] {
		return findingsOn(layout, state, sources);
	}

	rejections(findings: readonly WidgetFinding[]): readonly WidgetIssue[] {
		return findings.filter(refuses).map(asIssue);
	}

	introduced(
		before: readonly WidgetFinding[],
		after: readonly WidgetFinding[]
	): readonly WidgetIssue[] {
		const stored = new Set(before.filter(refuses).map((finding) => JSON.stringify(finding)));
		return after
			.filter((finding) => refuses(finding) && !stored.has(JSON.stringify(finding)))
			.map(asIssue);
	}

	structural(finding: WidgetFinding): boolean {
		return STRUCTURAL.has(finding.kind);
	}

	placement(layout: WidgetLayout, finding: WidgetFinding): 'in-place' | 'listed' | 'none' {
		if (!STRUCTURAL.has(finding.kind) || !('element' in finding)) return 'none';
		const element = layout.elements[finding.element];
		return element &&
			element.children.length === 0 &&
			!element.repeat &&
			!OPERATED.has(element.type) &&
			!repeatedIn(layout, finding.element)
			? 'in-place'
			: 'listed';
	}

	controlProbes(layout: WidgetLayout, data: WidgetData): readonly WidgetControlProbe[] {
		const drafts = pressReads(layout);
		const seen = new Set<string>();
		return drawn(layout, data, KNOWN).flatMap(({ key, element, repeated }) => {
			const binding = element.props.value;
			const pointer =
				isObject(binding) && typeof binding.$bindState === 'string'
					? binding.$bindState
					: undefined;
			if (
				!pointer ||
				repeated ||
				!DRIVERS.has(element.type) ||
				drafts.has(pointer) ||
				seen.has(key)
			)
				return [];
			seen.add(key);
			const current = read(data, pointer);
			const values: readonly JsonValue[] =
				element.type === 'Select'
					? optionsOf(element)
							.map((option) => option.value ?? null)
							.filter((value) => value !== current)
					: numberCandidates(element, current);
			const label = element.props.label;
			return [
				{
					element: key,
					label: typeof label === 'string' ? label : '',
					pointer,
					moved: values.flatMap((value) => {
						const next = writePointer(data, pointer, value);
						return isObject(next) ? [{ ...next }] : [];
					})
				}
			];
		});
	}

	shows(input: {
		readonly layout: WidgetLayout;
		readonly state: WidgetState;
		readonly moved: readonly {
			readonly probe: WidgetControlProbe;
			readonly states: readonly WidgetData[];
		}[];
	}): WidgetShows {
		const { layout, state } = input;
		const all = drawn(layout, state.state, KNOWN);
		const repeatedShown = new Map<string, number>();
		const elements: WidgetShownElement[] = [];
		for (const at of all) {
			if (['Stack', 'Grid', 'Divider'].includes(at.element.type)) continue;
			if (at.repeated) {
				const count = (repeatedShown.get(at.key) ?? 0) + 1;
				repeatedShown.set(at.key, count);
				if (count > 1) continue;
			}
			elements.push({ element: at.key, type: at.element.type, shows: showsOf(at) });
		}
		const repeats = elements.map((entry) => {
			const count = repeatedShown.get(entry.element);
			return count && count > 1 ? { ...entry, shows: `${entry.shows} (first of ${count})` } : entry;
		});
		const dead = input.moved.flatMap(({ probe, states }): WidgetFinding[] => {
			const before = fingerprint(layout, state.state, probe.element);
			return states.some((moved) => fingerprint(layout, moved, probe.element) !== before)
				? []
				: [
						{
							kind: 'dead-control',
							element: probe.element,
							label: probe.label,
							pointer: probe.pointer
						}
					];
		});
		return {
			elements: repeats,
			findings: [...findingsOn(layout, state, 'known'), ...dead].map((finding) => ({
				finding,
				says: describe(finding)
			}))
		};
	}

	describe(finding: WidgetFinding): string {
		return describe(finding);
	}
}
