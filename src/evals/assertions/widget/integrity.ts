import type {
	JsonValue,
	WidgetData,
	WidgetElement,
	WidgetLayout,
	WidgetVisibility
} from '$lib/models/widgets';

/**
 * Faults a person sees on any widget, whatever it was asked to do.
 *
 * A scenario probe knows what a widget should show. These rules know nothing about the request:
 * a read that finds nothing, a heading with no words, a card with a title and no body, or a
 * control that changes nothing but itself is wrong in every widget. The rules are pure over the
 * layout, the data and the resolved state, so write-time validation can apply the same ones
 * later (`src/lib/services/widgets/`).
 *
 * The production defect that motivated them: a guide whose Heading, Texts, Table and Card read
 * `{ "$state": "/derived/topic.rows" }`. A `$state` path is a JSON Pointer, and `.rows` is the
 * formula language's member syntax, so every read found nothing and the guide showed blanks.
 * The write path accepted it, because it never checks that a read resolves.
 */
export type IntegrityFinding =
	/** A read that finds nothing in the rendered state, so the element shows a blank. */
	| {
			readonly kind: 'unresolved';
			readonly element: string;
			readonly at: string;
			readonly read: string;
			readonly found: ReadFound;
	  }
	/** A pointer written with the formula language's `.field` syntax, which a pointer reads as a key. */
	| {
			readonly kind: 'member-syntax';
			readonly element: string;
			readonly at: string;
			readonly pointer: string;
			readonly intended: string;
	  }
	/** A visible element that shows nothing on the widget's own data. */
	| { readonly kind: 'blank'; readonly element: string; readonly what: BlankPart }
	/**
	 * Text that shows its own markup: an unclosed `${…` from a `$template`, or Markdown such as
	 * `**Boundary:**`, which a widget prints as typed because its text is plain.
	 */
	| {
			readonly kind: 'raw-markup';
			readonly element: string;
			readonly markup: 'template' | 'markdown';
			readonly text: string;
	  }
	/** An input whose every other value leaves the rest of the widget exactly as it was. */
	| {
			readonly kind: 'dead-control';
			readonly element: string;
			readonly label: string;
			readonly pointer: string;
	  };

/**
 * What a read that shows nothing ran into: no value at the path, or a `null` part way along it,
 * such as `/derived/topic` when the formula that picks the topic matched no record.
 */
export type ReadFound =
	{ readonly kind: 'nothing' } | { readonly kind: 'null'; readonly at: string };

export type BlankPart =
	| { readonly kind: 'text' }
	| { readonly kind: 'metric' }
	| { readonly kind: 'card-body'; readonly title: string }
	| { readonly kind: 'column'; readonly label: string }
	| { readonly kind: 'select'; readonly value: string };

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

const read = (document: JsonValue, pointer: string): JsonValue | undefined =>
	tokens(pointer).reduce<JsonValue | undefined>(
		(current, key) =>
			Array.isArray(current) ? current[Number(key)] : isObject(current) ? current[key] : undefined,
		document
	);

/** The shortest part of `pointer` that reads `null`, or that nothing is there at all. */
const foundAlong = (document: JsonValue, pointer: string): ReadFound => {
	const path = tokens(pointer);
	for (let length = 1; length <= path.length; length += 1) {
		const prefix = path.slice(0, length);
		const at = `/${prefix.map((token) => token.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')}`;
		if (read(document, at) === null) return { kind: 'null', at };
	}
	return { kind: 'nothing' };
};

/** Where a prop is read: the rendered state, and the current item inside a repeat. */
interface Scope {
	readonly state: JsonValue;
	readonly item?: { readonly value: JsonValue; readonly index: number };
}

/** One element as it is drawn: once, or once per item of the repeat around it. */
interface Drawn {
	readonly key: string;
	readonly element: WidgetElement;
	readonly scope: Scope;
	/** Whether a repeat sits around it; a control there binds a row, not the widget. */
	readonly repeated: boolean;
}

const itemField = (scope: Scope, field: string): JsonValue | undefined =>
	field === ''
		? scope.item?.value
		: isObject(scope.item?.value)
			? scope.item.value[field]
			: undefined;

const TEMPLATE_READ = /\$\{([^}]*)\}/g;

const resolve = (value: JsonValue | undefined, scope: Scope): JsonValue | undefined => {
	if (!isObject(value)) return value;
	if (typeof value.$state === 'string') return read(scope.state, value.$state);
	if (typeof value.$bindState === 'string') return read(scope.state, value.$bindState);
	if (typeof value.$item === 'string') return itemField(scope, value.$item);
	if (typeof value.$bindItem === 'string') return itemField(scope, value.$bindItem);
	if (value.$index === true) return scope.item?.index;
	if (typeof value.$template === 'string')
		return value.$template.replace(TEMPLATE_READ, (_match, pointer: string) => {
			const found = read(scope.state, pointer);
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

/** Every element a person sees on `state`, in order, with the scope it is drawn in. */
const drawn = (layout: WidgetLayout, state: JsonValue): readonly Drawn[] => {
	const visit = (
		key: string,
		scope: Scope,
		repeated: boolean,
		path: readonly string[]
	): Drawn[] => {
		const element = layout.elements[key];
		if (!element || path.includes(key) || !visible(element.visible, scope)) return [];
		const self: Drawn = { key, element, scope, repeated };
		const inside = (inner: Scope, innerRepeated: boolean) =>
			element.children.flatMap((child) => visit(child, inner, innerRepeated, [...path, key]));
		if (!element.repeat) return [self, ...inside(scope, repeated)];
		const list = read(scope.state, element.repeat.statePath);
		return [
			self,
			...(Array.isArray(list)
				? list.flatMap((value, index) => inside({ ...scope, item: { value, index } }, true))
				: [])
		];
	};
	return visit(layout.root, { state }, false, []);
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

/** Text a person would read, or '' when the value shows nothing. */
const shown = (value: JsonValue | undefined): string =>
	typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';

/** Inputs and switches whose empty start is a normal state: a field waiting to be typed in. */
const EMPTY_START_ALLOWED: ReadonlySet<string> = new Set(['TextInput', 'Checkbox', 'Button']);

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

/** The reads a prop makes: `$state`, `$bindState`, `$item`, and each `${…}` in a `$template`. */
const readsOf = (
	value: JsonValue,
	scope: Scope
): readonly {
	readonly read: string;
	readonly pointer?: string;
	readonly found: JsonValue | undefined;
}[] => {
	if (!isObject(value)) return [];
	if (typeof value.$state === 'string')
		return [
			{
				read: `$state ${value.$state}`,
				pointer: value.$state,
				found: read(scope.state, value.$state)
			}
		];
	if (typeof value.$bindState === 'string')
		return [
			{
				read: `$bindState ${value.$bindState}`,
				pointer: value.$bindState,
				found: read(scope.state, value.$bindState)
			}
		];
	if (typeof value.$item === 'string')
		return [{ read: `$item ${value.$item}`, found: itemField(scope, value.$item) }];
	if (typeof value.$bindItem === 'string')
		return [{ read: `$bindItem ${value.$bindItem}`, found: itemField(scope, value.$bindItem) }];
	if (typeof value.$template === 'string')
		return [...value.$template.matchAll(TEMPLATE_READ)].map(([, pointer = '']) => ({
			read: `$template \${${pointer}}`,
			pointer,
			found: read(scope.state, pointer)
		}));
	return [];
};

/**
 * Reads that find nothing, on what a person sees. An input bound to a value the data holds as
 * `null` is a value not known yet, such as the score of an exam not taken. Bindings of a text
 * field or a checkbox may start empty, and so may any field a button reads when pressed: the
 * amount of an expense not yet typed. Every other read shows its value, so finding nothing is a
 * blank. A read under a
 * `visible` condition is not checked here: an unset flag hides what it guards, which is its job.
 */
export const unresolvedReads = (
	layout: WidgetLayout,
	state: WidgetData
): readonly IntegrityFinding[] => {
	const findings = new Map<string, IntegrityFinding>();
	const add = (finding: IntegrityFinding) => findings.set(JSON.stringify(finding), finding);
	const drafts = pressReads(layout);
	for (const { key, element, scope } of drawn(layout, state)) {
		if (element.repeat) {
			const list = read(scope.state, element.repeat.statePath);
			const intended = memberSyntaxIntent(element.repeat.statePath, scope.state);
			if (intended)
				add({
					kind: 'member-syntax',
					element: key,
					at: 'repeat',
					pointer: element.repeat.statePath,
					intended
				});
			else if (!Array.isArray(list))
				add({
					kind: 'unresolved',
					element: key,
					at: 'repeat',
					read: `repeat ${element.repeat.statePath}`,
					found: foundAlong(scope.state, element.repeat.statePath)
				});
		}
		for (const [prop, value] of Object.entries(element.props))
			for (const found of readsOf(value, scope)) {
				const intended = found.pointer && memberSyntaxIntent(found.pointer, scope.state);
				if (intended && found.pointer) {
					add({ kind: 'member-syntax', element: key, at: prop, pointer: found.pointer, intended });
					continue;
				}
				if (found.found !== undefined && found.found !== null) continue;
				if (
					found.read.startsWith('$bind') &&
					(found.found === null ||
						EMPTY_START_ALLOWED.has(element.type) ||
						(found.pointer !== undefined && drafts.has(found.pointer)))
				)
					continue;
				add({
					kind: 'unresolved',
					element: key,
					at: prop,
					read: found.read,
					found:
						found.pointer === undefined
							? found.found === null
								? { kind: 'null', at: found.read }
								: { kind: 'nothing' }
							: foundAlong(scope.state, found.pointer)
				});
			}
	}
	return [...findings.values()];
};

const ROW_LISTS: ReadonlySet<string> = new Set([
	'Table',
	'DataTable',
	'LineChart',
	'AreaChart',
	'BarChart'
]);

/** Whether a drawn element puts anything on screen a person can read or use. */
const showsSomething = (all: readonly Drawn[], at: Drawn): boolean => {
	const prop = (name: string) => resolve(at.element.props[name], at.scope);
	switch (at.element.type) {
		case 'Heading':
		case 'Text':
		case 'Badge':
			return shown(prop('text')) !== '';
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
				childrenOf(all, at).some((child) => showsSomething(all, child))
			);
		default: {
			// An editable table is a place to type even while it has no rows.
			if (!ROW_LISTS.has(at.element.type) || at.element.type === 'DataTable') return true;
			const rows = prop('rows');
			return Array.isArray(rows) && rows.length > 0;
		}
	}
};

/** The drawn children of `parent`: those listed under it, in the same item of any repeat. */
const childrenOf = (all: readonly Drawn[], parent: Drawn): readonly Drawn[] =>
	all.filter(
		(candidate) =>
			parent.element.children.includes(candidate.key) &&
			(parent.element.repeat
				? candidate.scope.item !== undefined
				: candidate.scope.item === parent.scope.item)
	);

/**
 * What shows nothing on the widget's own data: a heading or text with no words, a metric with no
 * value, a card with a title and no body, a table column no row fills, a choice showing none of
 * its options. An empty table is left out on purpose: "no overdue todos" is a true answer, and
 * whether rows were supplied is the scenario's to say.
 */
export const blankOnFirstPaint = (
	layout: WidgetLayout,
	state: WidgetData
): readonly IntegrityFinding[] => {
	const all = drawn(layout, state);
	const findings = new Map<string, IntegrityFinding>();
	for (const at of all) {
		const prop = (name: string) => resolve(at.element.props[name], at.scope);
		const blank = (what: BlankPart) =>
			findings.set(`${at.key}:${what.kind}:${JSON.stringify(what)}`, {
				kind: 'blank',
				element: at.key,
				what
			});
		switch (at.element.type) {
			// A literal "" is a spacer someone wrote on purpose, such as a grid's empty corner; a
			// read that comes back empty is the blank a person was not meant to see.
			case 'Heading':
			case 'Text':
				if (isObject(at.element.props.text) && shown(prop('text')) === '') blank({ kind: 'text' });
				break;
			case 'Metric':
				if (isObject(at.element.props.value) && shown(prop('value')) === '')
					blank({ kind: 'metric' });
				break;
			case 'Card': {
				const title = shown(prop('title'));
				const body = childrenOf(all, at);
				if (
					title !== '' &&
					shown(prop('description')) === '' &&
					at.element.children.length > 0 &&
					!body.some((child) => showsSomething(all, child))
				)
					blank({ kind: 'card-body', title });
				break;
			}
			case 'Select': {
				const value = prop('value');
				const options = at.element.props.options;
				if (
					typeof value === 'string' &&
					Array.isArray(options) &&
					!options.some((option) => isObject(option) && option.value === value)
				)
					blank({ kind: 'select', value });
				break;
			}
			case 'Table':
			case 'DataTable': {
				const rows = prop('rows');
				const columns = at.element.props.columns;
				if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(columns)) break;
				for (const column of columns.filter(isObject))
					if (
						typeof column.key === 'string' &&
						rows.every((row) => !isObject(row) || row[column.key as string] === undefined)
					)
						blank({
							kind: 'column',
							label: typeof column.label === 'string' ? column.label : column.key
						});
				break;
			}
		}
	}
	return [...findings.values()];
};

/** Props whose text a person reads as it is written. */
const TEXT_PROPS: Readonly<Record<string, readonly string[]>> = {
	Heading: ['text'],
	Text: ['text'],
	Badge: ['text'],
	Card: ['title', 'description'],
	Metric: ['label', 'value', 'detail']
};

const UNRESOLVED_TEMPLATE = /\$\{/;
const MARKDOWN = /\*\*[^*\n]+\*\*|__[^_\n]+__|^#{1,6}\s/m;

/**
 * Text that shows markup a person was never meant to read. A `$template` read that lost its
 * closing brace prints `${/derived/purpose` itself, and Markdown prints its asterisks: widget
 * text is plain (`widget-text.svelte`).
 */
export const rawMarkup = (layout: WidgetLayout, state: WidgetData): readonly IntegrityFinding[] => {
	const findings = new Map<string, IntegrityFinding>();
	for (const { key, element, scope } of drawn(layout, state))
		for (const prop of TEXT_PROPS[element.type] ?? []) {
			const text = resolve(element.props[prop], scope);
			if (typeof text !== 'string') continue;
			const markup = UNRESOLVED_TEMPLATE.test(text)
				? 'template'
				: MARKDOWN.test(text)
					? 'markdown'
					: undefined;
			if (markup)
				findings.set(`${key}:${markup}`, { kind: 'raw-markup', element: key, markup, text });
		}
	return [...findings.values()];
};

/** What a person sees for some data: the rendered lines, in order. */
export type WidgetRender = (layout: WidgetLayout, data: WidgetData) => string;

/** Controls that steer the widget: a choice, a slider or a number the rest should follow. */
const DRIVERS: ReadonlySet<string> = new Set(['Select', 'Slider', 'NumberInput']);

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
 * Controls that change nothing but themselves. Each choice, slider and number bound to the
 * widget's data is moved to every other option or to its bounds, with the probe's own writer;
 * the widget is drawn without the control, so its own line cannot count as the change. A
 * control in a repeated row records that row, and a field a button reads drafts an entry, so
 * neither has to move anything else.
 */
export const deadControls = (
	layout: WidgetLayout,
	data: WidgetData,
	render: WidgetRender
): readonly IntegrityFinding[] => {
	const drafts = pressReads(layout);
	const seen = new Set<string>();
	return drawn(layout, data).flatMap(({ key, element, repeated }) => {
		const binding = element.props.value;
		const pointer =
			isObject(binding) && typeof binding.$bindState === 'string' ? binding.$bindState : undefined;
		if (!pointer || repeated || !DRIVERS.has(element.type) || drafts.has(pointer) || seen.has(key))
			return [];
		seen.add(key);
		const current = read(data, pointer);
		const options = element.props.options;
		const candidates: readonly JsonValue[] =
			element.type === 'Select'
				? (Array.isArray(options) ? options : [])
						.filter(isObject)
						.map((option) => option.value ?? null)
						.filter((value) => value !== current)
				: numberCandidates(element, current);
		const masked: WidgetLayout = {
			...layout,
			elements: {
				...layout.elements,
				[key]: { type: 'Divider', props: {}, children: [] }
			}
		};
		const before = render(masked, data);
		const moves = candidates.some((value) => {
			const next = writePointer(data, pointer, value);
			return isObject(next) && render(masked, { ...next }) !== before;
		});
		const label = element.props.label;
		return moves
			? []
			: [
					{
						kind: 'dead-control' as const,
						element: key,
						label: typeof label === 'string' ? label : '',
						pointer
					}
				];
	});
};

/** A finding as one line a person can act on. */
export const describeFinding = (finding: IntegrityFinding): string => {
	switch (finding.kind) {
		case 'unresolved':
			return `${finding.element}.${finding.at} reads ${finding.read}, which finds ${
				finding.found.kind === 'null' ? `null at ${finding.found.at}` : 'nothing'
			}`;
		case 'member-syntax':
			return `${finding.element}.${finding.at} reads ${finding.pointer}: a JSON Pointer takes "/", not the formula ".field" syntax; ${finding.intended} holds the value`;
		case 'blank':
			switch (finding.what.kind) {
				case 'text':
					return `${finding.element} shows no text`;
				case 'metric':
					return `${finding.element} shows no value`;
				case 'card-body':
					return `card "${finding.what.title}" (${finding.element}) shows a title and no body`;
				case 'column':
					return `column "${finding.what.label}" in ${finding.element} is empty in every row`;
				case 'select':
					return `${finding.element} shows no choice: "${finding.what.value}" is not one of its options`;
			}
			break;
		case 'raw-markup':
			return `${finding.element} shows its ${finding.markup === 'template' ? 'unfinished template' : 'Markdown'} as text: "${finding.text.slice(0, 80)}"`;
		case 'dead-control':
			return `control "${finding.label}" (${finding.element}, ${finding.pointer}) changes nothing else in the widget`;
	}
};
