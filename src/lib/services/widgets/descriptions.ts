import type {
	JsonValue,
	WidgetData,
	WidgetElement,
	WidgetIssue,
	WidgetDataChange,
	WidgetDataEdit,
	WidgetLayout,
	WidgetProposalAction,
	WidgetValueChange
} from '$lib/models/widgets';

interface Noun {
	readonly one: string;
	readonly many: string;
}

const noun = (one: string, many = `${one}s`): Noun => ({ one, many });

const INPUT = noun('input');
const CHART = noun('chart');
const TABLE = noun('table');

/**
 * What a person calls each part a widget can place. Layout scaffolding (groups, grids, the card)
 * holds parts rather than being one, so a summary skips it; text is counted apart, below.
 */
const PARTS: Readonly<Record<string, Noun>> = {
	TextInput: INPUT,
	NumberInput: INPUT,
	Slider: INPUT,
	Select: INPUT,
	Checkbox: noun('checkbox', 'checkboxes'),
	Metric: noun('figure'),
	LineChart: CHART,
	AreaChart: CHART,
	BarChart: CHART,
	Table: TABLE,
	DataTable: TABLE,
	Progress: noun('progress bar'),
	Button: noun('button'),
	Steps: noun('list of steps', 'lists of steps'),
	Callout: noun('callout'),
	Badge: noun('status label')
};

/** The scaffolding and text a layout may place, named only when a change concerns them. */
const SCAFFOLDING: Readonly<Record<string, Noun>> = {
	Stack: noun('group'),
	Grid: noun('grid'),
	Card: noun('card'),
	Heading: noun('heading'),
	Text: noun('text', 'texts'),
	Divider: noun('divider')
};

const TEXT_TYPES = new Set(['Text', 'Heading']);

const LIST = noun('list');

const nounOf = (type: string): Noun => PARTS[type] ?? SCAFFOLDING[type] ?? noun(type);

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const article = (word: string): string => (/^[aeiou]/i.test(word) ? 'an' : 'a');

const counted = (name: Noun, count: number): string =>
	count === 1 ? `${article(name.one)} ${name.one}` : `${count} ${name.many}`;

/** "a, b and c": the last two joined by "and". */
const listed = (phrases: readonly string[]): string =>
	phrases.length <= 1
		? (phrases[0] ?? '')
		: `${phrases.slice(0, -1).join(', ')} and ${phrases[phrases.length - 1]}`;

type Fields = { readonly [key: string]: JsonValue };

const fieldsOf = (value: JsonValue | undefined): Fields | undefined =>
	typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;

/** The pointer or field an expression prop names, such as `/monthly` in `{ "$bindState": … }`. */
const expression = (value: JsonValue | undefined, key: string): string | undefined => {
	const named = fieldsOf(value)?.[key];
	return typeof named === 'string' ? named : undefined;
};

const literal = (value: JsonValue | undefined): string | undefined =>
	typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** A value with nothing in it to read: null, or text that is empty or only spaces. */
const blank = (value: JsonValue): boolean =>
	value === null || (typeof value === 'string' && value.trim() === '');

const listWords = (length: number): string =>
	length === 0 ? 'an empty list' : length === 1 ? 'a list of 1 item' : `a list of ${length} items`;

const recordWords = (size: number): string =>
	size === 0
		? 'an empty record'
		: size === 1
			? 'a record with 1 value'
			: `a record with ${size} values`;

/** Whether text holds spaces (U+0020) and nothing else; a tab or a line break is not a space. */
const onlySpaces = (value: string): boolean => /^ +$/.test(value);

/**
 * Text with nothing to read in it shows as nothing on screen, so it is said in words: "only
 * spaces" when it is all spaces, "only blank characters" when it holds a tab, a line break or
 * another blank character.
 */
const blankText = (value: string): string =>
	onlySpaces(value) ? 'only spaces' : 'only blank characters';

/**
 * Text told apart from the words that stand for blanks, for the two sides of a change that would
 * otherwise read alike: text in quotes, so the word "empty" is not the blank "empty" stands for;
 * an empty text as "no text"; text of spaces alone by how many, since both sides are such text.
 */
const spelled = (value: string): string => {
	if (value === '') return 'no text';
	if (onlySpaces(value)) return value.length === 1 ? '1 space' : `${value.length} spaces`;
	if (value.trim() === '') return blankText(value);
	return `“${value}”`;
};

/** The props that hold what a control shows, as opposed to how it is set up. */
const VALUE_PROPS = ['value', 'checked'] as const;

const stateOf = (value: JsonValue | undefined): string | undefined =>
	expression(value, '$bindState') ?? expression(value, '$state');

const itemOf = (value: JsonValue | undefined): string | undefined =>
	expression(value, '$bindItem') ?? expression(value, '$item');

const escapeToken = (token: string): string => token.replaceAll('~', '~0').replaceAll('/', '~1');

/** The elements the root places, depth first, each once: what a reader meets, in order. */
const placed = (layout: WidgetLayout): readonly [string, WidgetElement][] => {
	const seen = new Set<string>();
	const order: [string, WidgetElement][] = [];
	const visit = (key: string) => {
		const element = layout.elements[key];
		if (!element || seen.has(key)) return;
		seen.add(key);
		order.push([key, element]);
		for (const child of element.children) visit(child);
	};
	visit(layout.root);
	return order;
};

const descendants = (layout: WidgetLayout, key: string): readonly WidgetElement[] => {
	const element = layout.elements[key];
	if (!element) return [];
	return element.children.flatMap((child) => {
		const found = layout.elements[child];
		return found ? [found, ...descendants(layout, child)] : [];
	});
};

/**
 * How the fields of a row are shown: each field's name and control where a part shows it, and the
 * order the part shows them in. A row no part shows has its keys in words, in stored order.
 */
interface RowFields {
	column(field: string): Binding;
	readonly order: readonly string[];
	/**
	 * What one row is called, the field its control takes its label from, and the field that
	 * control ticks when it is a checkbox: for a repeated block whose control is labelled with the
	 * row's own words. A row whose label field is absent or blank is told by that, and by its
	 * own tick: "a ticked item with no label".
	 */
	readonly labelledBy?: { readonly noun: string; readonly field: string; readonly tick?: string };
}

const UNSHOWN_ROW: RowFields = { column: (field) => ({ label: propWords(field) }), order: [] };

/**
 * How a value reads to a person, given the control that shows it when there is one. A row is
 * named by its first words; a row with none, by its first values under the names `fields` gives.
 */
const formatted = (
	value: JsonValue | undefined,
	control?: WidgetElement,
	fields: RowFields = UNSHOWN_ROW
): string => {
	if (value === undefined || value === null || value === '') return 'empty';
	if (typeof value === 'boolean') {
		// A checkbox with a label of its own says whether it is ticked ("Urgent ticked"); the one
		// a row's own words label is that row's tick, and says whether the row is done.
		if (control?.type === 'Checkbox')
			return control.props.role === 'option'
				? value
					? 'On'
					: 'Off'
				: literal(control.props.label) !== undefined
					? value
						? 'ticked'
						: 'not ticked'
					: value
						? 'Done'
						: 'Not done';
		return value ? 'Yes' : 'No';
	}
	if (typeof value === 'number') return String(value);
	if (typeof value === 'string') {
		if (value.trim() === '') return blankText(value);
		const options = control?.props.options;
		const option = Array.isArray(options)
			? options.map(fieldsOf).find((entry) => entry?.value === value)
			: undefined;
		return literal(option?.label) ?? value;
	}
	if (Array.isArray(value))
		return value.length === 0
			? 'no items'
			: value.length === 1
				? '1 item'
				: `${value.length} items`;
	return rowName(value) ?? recordValues(value, fields);
};

/** A value inside a row, in words: a list or a record by its size, anything else as it reads. */
const heldValue = (value: JsonValue, control: WidgetElement | undefined): string => {
	if (Array.isArray(value)) return listWords(value.length);
	const record = fieldsOf(value);
	if (record) return rowName(record) ?? recordWords(Object.keys(record).length);
	return formatted(value, control);
};

/** Whether a checkbox shows the value as a tick, rather than as an option switched on or off. */
const ticks = (control: WidgetElement | undefined): boolean =>
	control?.type === 'Checkbox' && control.props.role !== 'option';

/**
 * A row without a name, told by its first ROW_VALUES values under their names, in the order its
 * part shows them: "Impact 4, Low cost 1, Low risk 3". The values are what a person entered, so
 * they are what tells it apart. Three, as a stretch names three rows (`STRETCH_NAMES`): enough to
 * tell one row from its neighbours on one line of an approval. Only a row whose every value is
 * blank, as `literal` counts blank, is "empty"; a list or a record in it is something.
 *
 * A row of a block that labels its control with the row's own words, and whose label is absent or
 * blank, is told as an item with no label. Its tick, when that control is a checkbox, says
 * whether it is ticked; a row with a label that is not text still says its tick that way.
 */
const ROW_VALUES = 3;
const recordValues = (row: Fields, fields: RowFields): string => {
	const rank = (key: string) => {
		const at = fields.order.indexOf(key);
		return at === -1 ? fields.order.length : at;
	};
	const values = Object.entries(row)
		.filter(([key, value]) => key !== 'id' && !blank(value))
		.map((entry, index) => ({ entry, index }))
		.sort((left, right) => rank(left.entry[0]) - rank(right.entry[0]) || left.index - right.index)
		.map(({ entry: [key, value] }) => ({ key, value, column: fields.column(key) }));
	if (values.length === 0) return 'empty';
	const said = (shown: typeof values) =>
		shown.map(
			({ value, column }) => `${capitalized(column.label)} ${heldValue(value, column.control)}`
		);
	const plain = () => said(values.slice(0, ROW_VALUES)).join(', ');
	const labelled = fields.labelledBy;
	if (labelled === undefined) return plain();
	const label = row[labelled.field];
	const unlabelled = label === undefined || blank(label);
	const tick = labelled.tick === undefined ? undefined : row[labelled.tick];
	const ticked = typeof tick === 'boolean' ? tick : undefined;
	if (!unlabelled && ticked === undefined) return plain();
	const state = ticked === undefined ? '' : ticked ? 'ticked ' : 'unticked ';
	const item = `${state}${labelled.noun}${unlabelled ? ` with no ${propWords(labelled.field)}` : ''}`;
	const rest = values
		.filter((entry) => ticked === undefined || entry.key !== labelled.tick)
		.slice(0, ROW_VALUES - 1);
	return [`${article(item)} ${item}`, ...said(rest)].join(', ');
};

/** What a row is called: its first words that are not an identifier. */
const rowName = (row: Fields | undefined): string | undefined =>
	row
		? Object.entries(row)
				.find(([key, value]) => key !== 'id' && literal(value))?.[1]
				?.toString()
		: undefined;

/** A label that names a value at a pointer, and the control that shows it. */
interface Binding {
	readonly label: string;
	readonly control?: WidgetElement;
}

/** A state array a table or a repeated block shows, one row per item. */
interface RowList {
	readonly noun: string;
	/** How the fields of one of its rows are shown, for a row without a name. */
	readonly fields: RowFields;
	/** The label of the field `field` in row `row`, and the control that shows it. */
	readonly field: (field: string, row: Fields | undefined, index: number) => Binding;
}

/**
 * Where each piece of data appears on screen. A value is named by the label of the control bound
 * to it; a row field by its row and column; a repeated control by the item it repeats.
 */
interface DataLabels {
	/** The control bound straight to `pointer`. */
	scalar(pointer: string): Binding | undefined;
	/**
	 * The list holding `pointer`: its row, and the row field the pointer reaches into. A pointer
	 * at the row itself (a row added or removed) has no field.
	 */
	list(pointer: string): RowMatch | undefined;
	/**
	 * Where the value at `pointer` is shown, as the position of its control in reading order.
	 * Stored data has no order of its own (a database may hand its keys back sorted), so a diff
	 * reads in the order the widget shows its values; a value nothing shows comes last.
	 */
	order(pointer: string): number;
	/** What one entry of the list at `pointer` is called ("Row", "Item"), when a part shows it. */
	listNoun(pointer: string): string | undefined;
}

const dataLabels = (layout: WidgetLayout): DataLabels => {
	const scalars = new Map<string, Binding>();
	const lists = new Map<string, RowList>();
	const positions = new Map<string, number>();
	for (const [position, [key, element]] of placed(layout).entries()) {
		for (const prop of VALUE_PROPS) {
			const pointer = expression(element.props[prop], '$bindState');
			const label = literal(element.props.label);
			// The first control a reader meets names the value; a second one on it changes nothing.
			if (pointer && label && !scalars.has(pointer)) {
				scalars.set(pointer, { label, control: element });
				if (!positions.has(pointer)) positions.set(pointer, position);
			}
		}
		const rows = stateOf(element.props.rows);
		const columns = element.props.columns;
		if (rows && Array.isArray(columns) && !lists.has(rows)) positions.set(rows, position);
		if (rows && Array.isArray(columns) && !lists.has(rows))
			lists.set(rows, {
				noun: 'Row',
				fields: {
					column: (field) => {
						const column = columns.map(fieldsOf).find((entry) => entry?.key === field);
						return {
							label: literal(column?.label) ?? propWords(field),
							...(column?.options && column.kind !== 'checkbox'
								? {
										control: { type: 'Select', props: { options: column.options }, children: [] }
									}
								: {})
						};
					},
					order: columns.flatMap((entry) => {
						const key = fieldsOf(entry)?.key;
						return typeof key === 'string' ? [key] : [];
					})
				},
				field: (field, row, index) => {
					const column = columns.map(fieldsOf).find((entry) => entry?.key === field);
					const name = rowName(row) ?? `Row ${index + 1}`;
					const columnLabel = literal(column?.label) ?? field;
					return {
						label: `${name} · ${columnLabel}`,
						...(column?.kind === 'checkbox'
							? {}
							: column?.options
								? {
										control: { type: 'Select', props: { options: column.options }, children: [] }
									}
								: {})
					};
				}
			});
		const repeated = element.repeat?.statePath;
		if (repeated && !lists.has(repeated)) {
			positions.set(repeated, position);
			const inside = descendants(layout, key);
			// The control the row's words label, and the field it ticks when it is a checkbox. When
			// two controls take the row's label, the checkbox is the one that says the row's tick.
			const labelled = inside.filter((child) => itemOf(child.props.label) !== undefined);
			const labelling = labelled.find(ticks) ?? labelled[0];
			const labelField = itemOf(labelling?.props.label);
			const tick = ticks(labelling)
				? VALUE_PROPS.map((prop) => itemOf(labelling?.props[prop])).find(Boolean)
				: undefined;
			lists.set(repeated, {
				noun: 'Item',
				fields: {
					...(labelField
						? { labelledBy: { noun: 'item', field: labelField, ...(tick ? { tick } : {}) } }
						: {}),
					column: (field) => {
						const control = inside.find((child) =>
							VALUE_PROPS.some((prop) => itemOf(child.props[prop]) === field)
						);
						const label = literal(control?.props.label) ?? propWords(field);
						return control ? { label, control } : { label };
					},
					order: inside.flatMap((child) =>
						VALUE_PROPS.flatMap((prop) => itemOf(child.props[prop]) ?? [])
					)
				},
				field: (field, row, index) => {
					const control = inside.find((child) =>
						VALUE_PROPS.some((prop) => itemOf(child.props[prop]) === field)
					);
					const labelField = itemOf(control?.props.label);
					const label =
						literal(control?.props.label) ??
						(labelField ? literal(row?.[labelField]) : undefined) ??
						`Item ${index + 1} · ${field}`;
					return control ? { label, control } : { label };
				}
			});
		}
	}
	// A value nothing binds may still be shown by a read: a card's title, a metric. It is named
	// by that part rather than by its pointer; a bound control above always wins.
	for (const [position, [, element]] of placed(layout).entries())
		for (const [prop, value] of Object.entries(element.props)) {
			const pointer = expression(value, '$state');
			if (!pointer || scalars.has(pointer) || lists.has(pointer)) continue;
			if (pointer.startsWith('/derived/') || pointer.startsWith('/sources/')) continue;
			const label = literal(element.props.label);
			scalars.set(pointer, {
				label:
					prop !== 'label' && label
						? label
						: `${capitalized(nounOf(element.type).one)} ${propWords(prop)}`
			});
			if (!positions.has(pointer)) positions.set(pointer, position);
		}
	return {
		scalar: (pointer) => scalars.get(pointer),
		listNoun: (pointer) => lists.get(pointer)?.noun,
		order: (pointer) =>
			positions.get(pointer) ??
			[...positions].find(([path]) => pointer.startsWith(`${path}/`))?.[1] ??
			Number.POSITIVE_INFINITY,
		list: (pointer) => {
			for (const [path, list] of lists) {
				if (!pointer.startsWith(`${path}/`)) continue;
				const [index = '', field, ...rest] = pointer.slice(path.length + 1).split('/');
				const position = Number(index);
				if (!Number.isInteger(position)) continue;
				const row = `${path}/${index}`;
				return field === undefined
					? { kind: 'row', list, row, index: position }
					: { kind: 'field', list, row, index: position, field, deeper: rest.length > 0 };
			}
			return undefined;
		}
	};
};

type RowMatch =
	| { readonly kind: 'row'; readonly list: RowList; readonly row: string; readonly index: number }
	| {
			readonly kind: 'field';
			readonly list: RowList;
			readonly row: string;
			readonly index: number;
			readonly field: string;
			/** Tokens past the field, when the pointer reaches into something the row holds. */
			readonly deeper: boolean;
	  };

const sameJson = (left: JsonValue | undefined, right: JsonValue | undefined): boolean =>
	JSON.stringify(left) === JSON.stringify(right);

/**
 * Item ids, when every item has one and no two share it. Only then can an id say which item is
 * which: two items with one id would each claim the other's change.
 */
const uniqueIds = (items: readonly JsonValue[]): readonly string[] | undefined => {
	const ids = items.map((item) => fieldsOf(item)?.id);
	if (!ids.every((id): id is string => typeof id === 'string')) return undefined;
	return new Set(ids).size === ids.length ? ids : undefined;
};

/**
 * The largest list pair aligned item by item, as cells of the alignment table. The 140-row
 * expense list the evidence workspace holds takes 19,600; past this a list is told as a whole,
 * which stays true, rather than spending the browser on a table nobody reads row by row.
 */
const ALIGNMENT_LIMIT = 250_000;

/** A difference found, with where to name it from and the edit it stands for. */
type Found =
	/** `at` addresses the proposed data, which the label and the new value are read from. */
	| {
			readonly kind: 'changed';
			readonly at: string;
			readonly from: JsonValue;
			readonly to: JsonValue;
	  }
	| {
			readonly kind: 'added';
			readonly at: string;
			readonly value: JsonValue;
			readonly edit: WidgetDataEdit;
	  }
	/** `at` addresses the stored data: a removed value exists only there. */
	| {
			readonly kind: 'removed';
			readonly at: string;
			readonly value: JsonValue;
			readonly edit: WidgetDataEdit;
	  }
	| { readonly kind: 'order'; readonly list: string; readonly edit: WidgetDataEdit }
	| {
			readonly kind: 'whole';
			readonly list: string;
			readonly removed: number;
			readonly added: number;
			readonly value: JsonValue;
	  }
	/**
	 * A stretch of a list between two items that stayed, where some items went and a different
	 * number came, and no name ties one that went to one that came. It is told as one row that
	 * names what went and what came, and stands for removing each and inserting each.
	 */
	| {
			readonly kind: 'stretch';
			readonly list: string;
			readonly removed: readonly JsonValue[];
			readonly added: readonly JsonValue[];
			readonly edits: readonly WidgetDataEdit[];
	  };

/** Matched positions of the longest common run of equal items, in order. */
const aligned = (
	before: readonly string[],
	after: readonly string[]
): readonly (readonly [number, number])[] => {
	const width = after.length + 1;
	const table = new Uint32Array((before.length + 1) * width);
	for (let i = before.length - 1; i >= 0; i -= 1)
		for (let j = after.length - 1; j >= 0; j -= 1)
			table[i * width + j] =
				before[i] === after[j]
					? table[(i + 1) * width + j + 1]! + 1
					: Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
	const pairs: (readonly [number, number])[] = [];
	for (let i = 0, j = 0; i < before.length && j < after.length;)
		if (before[i] === after[j]) pairs.push([i++, j++]);
		else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i += 1;
		else j += 1;
	return pairs;
};

const range = (from: number, to: number): readonly number[] =>
	Array.from({ length: Math.max(0, to - from) }, (_, index) => from + index);

const listDifferences = (
	before: readonly JsonValue[],
	after: readonly JsonValue[],
	at: string,
	storedAt: string
): readonly Found[] => {
	const removedAt = (index: number): Found => ({
		kind: 'removed',
		at: `${storedAt}/${index}`,
		value: before[index]!,
		edit: { op: 'remove', list: at, index }
	});
	const addedAt = (index: number): Found => ({
		kind: 'added',
		at: `${at}/${index}`,
		value: after[index]!,
		edit: { op: 'insert', list: at, index, value: after[index]! }
	});
	const beforeIds = uniqueIds(before);
	const afterIds = uniqueIds(after);
	if (beforeIds && afterIds) {
		const stored = new Map(beforeIds.map((id, index) => [id, index]));
		const proposed = new Set(afterIds);
		const keptInStoredOrder = beforeIds.filter((id) => proposed.has(id));
		const keptInProposedOrder = afterIds.filter((id) => stored.has(id));
		const moved = keptInStoredOrder.some((id, index) => keptInProposedOrder[index] !== id);
		return [
			...afterIds.flatMap((id, index) => {
				const was = stored.get(id);
				return was === undefined
					? []
					: differences(before[was], after[index], `${at}/${index}`, `${storedAt}/${was}`);
			}),
			...beforeIds.flatMap((id, index) => (proposed.has(id) ? [] : [removedAt(index)])),
			...afterIds.flatMap((id, index) => (stored.has(id) ? [] : [addedAt(index)])),
			...(moved
				? [
						{
							kind: 'order' as const,
							list: at,
							edit: {
								op: 'order' as const,
								list: at,
								kept: keptInProposedOrder.map((id) => stored.get(id)!)
							}
						}
					]
				: [])
		];
	}
	const whole = (removed: number, added: number): readonly Found[] => [
		{ kind: 'whole', list: at, removed, added, value: [...after] }
	];
	if (before.length * after.length > ALIGNMENT_LIMIT) return whole(0, 0);
	// Without ids, items are told apart by what they hold: the equal ones line up. Of the rest, an
	// item that went and one that came under the same name are one row, edited (an edited row no
	// longer equals its old self) or moved. Between two lined-up items, what is left was removed,
	// added or, as many of each, changed in place; more of one than the other is a stretch.
	const anchors = aligned(
		before.map((item) => JSON.stringify(item)),
		after.map((item) => JSON.stringify(item))
	);
	const found: Found[] = [];
	const paired: (readonly [number, number])[] = [...anchors];
	const pair = (stored: number, proposed: number) => {
		paired.push([stored, proposed]);
		found.push(
			...differences(before[stored], after[proposed], `${at}/${proposed}`, `${storedAt}/${stored}`)
		);
	};
	const storedAnchors = new Set(anchors.map(([stored]) => stored));
	const proposedAnchors = new Set(anchors.map(([, proposed]) => proposed));
	const named = namedPairs(
		range(0, before.length).flatMap((index) =>
			storedAnchors.has(index) ? [] : [[index, before[index]] as const]
		),
		range(0, after.length).flatMap((index) =>
			proposedAnchors.has(index) ? [] : [[index, after[index]] as const]
		)
	);
	for (const [stored, proposed] of named) pair(stored, proposed);
	const namedStored = new Set(named.map(([stored]) => stored));
	const namedProposed = new Set(named.map(([, proposed]) => proposed));
	let previous: readonly [number, number] = [-1, -1];
	for (const anchor of [...anchors, [before.length, after.length] as const]) {
		const gone = range(previous[0] + 1, anchor[0]).filter((index) => !namedStored.has(index));
		const come = range(previous[1] + 1, anchor[1]).filter((index) => !namedProposed.has(index));
		if (gone.length === come.length) gone.forEach((index, offset) => pair(index, come[offset]!));
		else if (come.length === 0) found.push(...gone.map(removedAt));
		else if (gone.length === 0) found.push(...come.map(addedAt));
		else
			found.push({
				kind: 'stretch',
				list: at,
				removed: gone.map((index) => before[index]!),
				added: come.map((index) => after[index]!),
				edits: [
					...gone.map((index): WidgetDataEdit => ({ op: 'remove', list: at, index })),
					...come.map((index): WidgetDataEdit => ({
						op: 'insert',
						list: at,
						index,
						value: after[index]!
					}))
				]
			});
		previous = anchor;
	}
	// A pair by name may cross another pair: the rows kept their names but changed places.
	const kept = [...paired].sort((left, right) => left[1] - right[1]).map(([stored]) => stored);
	if (kept.some((stored, index) => index > 0 && stored < kept[index - 1]!))
		found.push({ kind: 'order', list: at, edit: { op: 'order', list: at, kept } });
	return found;
};

/** What an item of a list is called: a plain value is its own name, a row its first words. */
const itemName = (item: JsonValue | undefined): string | undefined =>
	literal(item) ?? rowName(fieldsOf(item));

/**
 * Items that went and items that came, tied by a name that occurs once on each side. An item
 * whose name repeats, or that has none, is tied to nothing: which one it was cannot be told.
 */
const namedPairs = (
	gone: readonly (readonly [number, JsonValue | undefined])[],
	come: readonly (readonly [number, JsonValue | undefined])[]
): readonly (readonly [number, number])[] => {
	const once = (items: typeof gone): Map<string, number> => {
		const counts = new Map<string, number>();
		for (const [, item] of items) {
			const name = itemName(item);
			if (name !== undefined) counts.set(name, (counts.get(name) ?? 0) + 1);
		}
		return new Map(
			items.flatMap(([index, item]) => {
				const name = itemName(item);
				return name !== undefined && counts.get(name) === 1 ? [[name, index] as const] : [];
			})
		);
	};
	const stored = once(gone);
	return [...once(come)].flatMap(([name, proposed]) => {
		const was = stored.get(name);
		return was === undefined ? [] : [[was, proposed] as const];
	});
};

/** The STRETCH_NAMES first names of a stretch's items, then how many more there are. */
const STRETCH_NAMES = 3;
const namesOf = (items: readonly JsonValue[]): string => {
	const names = items.map((item) => itemName(item));
	const shown = names.slice(0, STRETCH_NAMES).filter((name): name is string => name !== undefined);
	const more = items.length - shown.length;
	if (shown.length === 0) return items.length === 1 ? '1 item' : `${items.length} items`;
	return more === 0 ? listed(shown) : `${shown.join(', ')} and ${more} more`;
};

/**
 * Every difference between two pieces of data. Proposed-side pointers name what is changed or
 * added and stored-side pointers what is removed, so each is named from the side it exists on.
 */
const differences = (
	before: JsonValue | undefined,
	after: JsonValue | undefined,
	at: string,
	storedAt: string
): readonly Found[] => {
	if (sameJson(before, after) || before === undefined || after === undefined) return [];
	if (Array.isArray(before) && Array.isArray(after))
		return listDifferences(before, after, at, storedAt);
	const beforeFields = fieldsOf(before);
	const afterFields = fieldsOf(after);
	if (beforeFields && afterFields)
		return [...new Set([...Object.keys(beforeFields), ...Object.keys(afterFields)])].flatMap(
			(key): readonly Found[] => {
				const next = `${at}/${escapeToken(key)}`;
				const was = `${storedAt}/${escapeToken(key)}`;
				const value = afterFields[key];
				const old = beforeFields[key];
				if (old === undefined)
					return value === undefined
						? []
						: [{ kind: 'added', at: next, value, edit: { op: 'set', at: next, value } }];
				if (value === undefined)
					return [{ kind: 'removed', at: was, value: old, edit: { op: 'unset', at: next } }];
				return differences(old, value, next, was);
			}
		);
	return [{ kind: 'changed', at, from: before, to: after }];
};

const valueAt = (data: WidgetData, pointer: string): JsonValue | undefined =>
	pointer
		.split('/')
		.slice(1)
		.reduce<JsonValue | undefined>((value, token) => {
			const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
			if (Array.isArray(value)) return value[Number(key)];
			return fieldsOf(value)?.[key];
		}, data);

/**
 * What names a value at `pointer` in `data`: the control bound to it, else the row and column
 * (or the repeated control) that shows it, else the pointer itself, so nothing is left unnamed.
 * `data` is the side the pointer addresses, so a row is named by what it says on that side.
 */
const bindingOf = (labels: DataLabels, pointer: string, data: WidgetData): Binding => {
	const scalar = labels.scalar(pointer);
	if (scalar) return scalar;
	const match = labels.list(pointer);
	if (match?.kind === 'row') return { label: match.list.noun };
	if (match?.kind === 'field' && !match.deeper)
		return match.list.field(match.field, fieldsOf(valueAt(data, match.row)), match.index);
	return { label: nestedLabel(pointer, data) ?? pointer };
};

/**
 * A name for a value inside rows of rows, such as a sub-item's tick: each row it passes through
 * named by what it says ("Second step › Buy milk"), then the field. Undefined when the pointer
 * passes through no list, where the pointer is all there is to go by.
 */
const nestedLabel = (pointer: string, data: WidgetData): string | undefined => {
	const tokens = pointer
		.split('/')
		.slice(1)
		.map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
	const rows: string[] = [];
	let value: JsonValue | undefined = data;
	tokens.forEach((token, index) => {
		if (Array.isArray(value)) {
			const item: JsonValue | undefined = value[Number(token)];
			rows.push(rowName(fieldsOf(item)) ?? `Item ${Number(token) + 1}`);
			value = item;
		} else if (index < tokens.length - 1) value = fieldsOf(value)?.[token];
	});
	const last = tokens.at(-1);
	if (rows.length === 0 || last === undefined) return undefined;
	return Array.isArray(valueAt(data, pointer.slice(0, pointer.lastIndexOf('/'))))
		? rows.join(' › ')
		: `${rows.join(' › ')} · ${propWords(last)}`;
};

/** What kind of value something is, in words, for a change that turns one kind into another. */
const kindOf = (value: JsonValue): string =>
	value === null
		? 'empty'
		: Array.isArray(value)
			? 'list'
			: typeof value === 'object'
				? 'record'
				: typeof value;

/**
 * A value told with its kind, so 2000 and "2000" do not read as the same: a formula treats them
 * differently. Used only when a change turns one kind into another.
 */
const typed = (value: JsonValue, control: WidgetElement | undefined): string => {
	if (Array.isArray(value)) return listWords(value.length);
	if (typeof value === 'string') return `“${value}” (text)`;
	if (typeof value === 'number') return `${value} (a number)`;
	if (typeof value === 'boolean') return `${formatted(value, control)} (yes or no)`;
	return formatted(value, control);
};

/** How a person would name a prop: `label` → "label", `addLabel` → "add label". */
const propWords = (prop: string): string =>
	prop.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

/** The words an element shows as its own name, for saying which one was added or removed. */
const NAME_PROPS: readonly string[] = ['title', 'label', 'text'];

const UNTITLED = 'Untitled';

const elementName = (element: WidgetElement): string => {
	const own = NAME_PROPS.map((prop) => literal(element.props[prop])).find(
		(text) => text !== undefined
	);
	if (own) return own;
	for (const prop of ['columns', 'series']) {
		const entries = element.props[prop];
		if (Array.isArray(entries)) {
			const labels = entries.flatMap((entry) => {
				const label = literal(fieldsOf(entry)?.label);
				return label ? [label] : [];
			});
			if (labels.length > 0) return labels.join(', ');
		}
	}
	return UNTITLED;
};

/** A pointer's tokens, unescaped: `/derived/a~1b` → `derived`, `a/b`. */
const tokensOf = (pointer: string): readonly string[] =>
	pointer
		.split('/')
		.slice(1)
		.map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));

/** A path inside a value, in words: `rows/0/name` → "rows › item 1 › name". */
const memberWords = (tokens: readonly string[]): string =>
	tokens.map((token) => (/^\d+$/.test(token) ? `item ${Number(token) + 1}` : token)).join(' › ');

/**
 * The formula, source or data value a pointer reads, named by its own segment, and the member it
 * reads inside it: `/derived/topic/rows` → "“rows” of the formula “topic”". The last token of a
 * read into a formula's record is a member, never the formula.
 */
const readWords = (pointer: string): string => {
	const [root = '', name = '', ...member] = tokensOf(pointer);
	const owner =
		root === 'derived'
			? `the formula “${name}”`
			: root === 'sources'
				? `the source “${name}”`
				: undefined;
	if (owner === undefined) return `the value of “${memberWords(tokensOf(pointer))}” in the data`;
	return member.length === 0 ? owner : `“${memberWords(member)}” of ${owner}`;
};

/**
 * What an expression prop shows, in words: the data value, formula or source it reads, a row's
 * field, or a text or value worked out from the data. A person approving a layout change cannot
 * read `{ "$state": "/title" }`, but can read that the title came from the data.
 */
const expressionWords = (value: Fields): string | undefined => {
	const pointer = stateOf(value);
	if (pointer !== undefined) return readWords(pointer);
	const field = itemOf(value);
	if (field !== undefined) return `each row's “${field}”`;
	if (typeof value.$template === 'string') return 'a text built from the data';
	return Object.keys(value).some((key) => key.startsWith('$'))
		? 'a value worked out from the data'
		: undefined;
};

/**
 * A prop's value as a person reads it: a literal as it stands ("empty" for a blank one, as the
 * data rows say), an expression in words. Anything else (a list of columns, a set of options) is
 * not stated as a value.
 */
type PropSide =
	| { readonly kind: 'literal'; readonly text: string; readonly value: string | number | boolean }
	| { readonly kind: 'words'; readonly text: string };
const scalarProp = (value: JsonValue | undefined): PropSide | undefined => {
	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
		return {
			kind: 'literal',
			text:
				value === ''
					? 'empty'
					: typeof value === 'string' && value.trim() === ''
						? blankText(value)
						: String(value),
			value
		};
	const fields = fieldsOf(value);
	const words = fields ? expressionWords(fields) : undefined;
	return words === undefined ? undefined : { kind: 'words', text: words };
};

const elementChanges = (
	key: string,
	before: WidgetElement,
	after: WidgetElement,
	added: ReadonlySet<string>,
	removed: ReadonlySet<string>
): readonly WidgetValueChange[] => {
	const name = capitalized(nounOf(after.type).one);
	if (before.type !== after.type)
		return [
			{
				kind: 'changed',
				label: `Part “${key}”`,
				from: capitalized(nounOf(before.type).one),
				to: name
			}
		];
	const props = [...new Set([...Object.keys(before.props), ...Object.keys(after.props)])].flatMap(
		(prop): WidgetValueChange[] => {
			if (sameJson(before.props[prop], after.props[prop])) return [];
			// A part is named by its own words, unless those words are what changed.
			const own = elementName(before);
			const label =
				NAME_PROPS.includes(prop) || own === UNTITLED
					? `${name} ${propWords(prop)}`
					: `“${own}” ${propWords(prop)}`;
			const from = scalarProp(before.props[prop]);
			const to = scalarProp(after.props[prop]);
			// Two expressions can differ where their words do not (two templates); that is a change
			// no value states. A literal that changes kind says its kind on both sides, as a data
			// change does; two texts that read alike ("empty" and a blank) are spelled out.
			// A worded old side is a description of what the part read, not a value replaced.
			if (from?.kind === 'literal' && to?.kind === 'literal') {
				if (typeof from.value !== typeof to.value)
					return [
						{
							kind: 'changed',
							label,
							from: typed(from.value, undefined),
							to: typed(to.value, undefined)
						}
					];
				if (from.text === to.text && typeof from.value === 'string' && typeof to.value === 'string')
					return [{ kind: 'changed', label, from: spelled(from.value), to: spelled(to.value) }];
			}
			if (from !== undefined && to !== undefined)
				return from.text === to.text
					? [{ kind: 'edited', label }]
					: [
							{
								kind: from.kind === 'words' ? 'rewired' : 'changed',
								label,
								from: from.text,
								to: to.text
							}
						];
			if (from === undefined && to !== undefined && before.props[prop] === undefined)
				return [{ kind: 'added', label, value: to.text }];
			if (to === undefined && from !== undefined && after.props[prop] === undefined)
				return from.kind === 'words'
					? [{ kind: 'unwired', label, from: from.text }]
					: [{ kind: 'removed', label, value: from.text }];
			return [{ kind: 'edited', label }];
		}
	);
	const keptBefore = before.children.filter((child) => !removed.has(child));
	const keptAfter = after.children.filter((child) => !added.has(child));
	const reordered = !sameJson(keptBefore, keptAfter);
	const rest = (['visible', 'repeat', 'on'] as const).some(
		(field) => !sameJson(before[field], after[field])
	);
	return [
		...props,
		...(reordered
			? [{ kind: 'edited' as const, label: `Order of the parts in the ${nounOf(after.type).one}` }]
			: []),
		...(rest
			? [{ kind: 'edited' as const, label: `When and how the ${nounOf(after.type).one} shows` }]
			: [])
	];
};

const namedEntries = (
	label: string,
	before: Readonly<Record<string, string | { readonly kind: string }>> | undefined,
	after: Readonly<Record<string, string | { readonly kind: string }>> | undefined
): readonly WidgetValueChange[] =>
	[...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].flatMap(
		(name): WidgetValueChange[] => {
			const from = before?.[name];
			const to = after?.[name];
			const text = (value: string | { readonly kind: string }) =>
				typeof value === 'string' ? value : value.kind;
			const named = `${label} “${name}”`;
			if (from === undefined)
				return to === undefined ? [] : [{ kind: 'added', label: named, value: text(to) }];
			if (to === undefined) return [{ kind: 'removed', label: named, value: text(from) }];
			return text(from) === text(to)
				? []
				: [{ kind: 'changed', label: named, from: text(from), to: text(to) }];
		}
	);

/**
 * A finding of the widget check matched to the plain sentence that explains it: the issues the
 * rule `matches`, and what it `says` about them. A rule's sentence names every issue it matched,
 * so the problems it does not match are the only ones left to count.
 */
const refusals: readonly {
	readonly matches: (issue: WidgetIssue) => boolean;
	readonly says: (matched: readonly [WidgetIssue, ...WidgetIssue[]]) => string;
}[] = [
	{
		matches: (issue) => CATALOG_MISSING.test(issue.message),
		says: (matched) => {
			const missing = distinct(
				matched.map((issue) => CATALOG_MISSING.exec(issue.message)?.[1] ?? issue.message)
			);
			return `The agent's widget uses ${listed(missing.map((name) => `“${name}”`))}, which widgets cannot show yet`;
		}
	},
	{
		matches: (issue) =>
			/^\/(layout|data|patch)$/.test(issue.path) && issue.message.includes('JSON'),
		says: (matched) => {
			const parts = distinct(matched.map((issue) => issue.path.slice(1)));
			if (parts.includes('patch')) return "The agent's change is cut off or garbled";
			return `The agent's widget ${listed(parts)} ${parts.length === 1 ? 'is' : 'are'} cut off or garbled`;
		}
	},
	{
		matches: (issue) => /^Operation \d+: (Nothing at|Index .* is out of range)/.test(issue.message),
		says: (matched) =>
			matched.length === 1
				? "The agent's change points at a part of the widget that is not there"
				: `The agent's change points at ${matched.length} parts of the widget that are not there`
	},
	{
		matches: (issue) => LEAF_WITH_CHILDREN.test(issue.message),
		says: (matched) => {
			const leaves = new Map<string, number>();
			for (const issue of matched) {
				const type = LEAF_WITH_CHILDREN.exec(issue.message)?.[1] ?? issue.message;
				leaves.set(type, (leaves.get(type) ?? 0) + 1);
			}
			const parts = [...leaves].map(([type, count]) => counted(nounOf(type), count));
			return `The agent's widget puts parts inside ${listed(parts)}, which cannot hold anything`;
		}
	},
	{
		matches: (issue) =>
			/^\/layout\/elements\/[^/]+\/props/.test(issue.path) && SCHEMA_MESSAGE.test(issue.message),
		says: (matched) =>
			matched.length === 1
				? "The agent's widget sets up one of its parts in a way widgets do not support"
				: `The agent's widget sets up its parts in ${matched.length} ways widgets do not support`
	},
	{
		matches: (issue) =>
			/^\/(layout|data)(\/|$)/.test(issue.path) && SCHEMA_MESSAGE.test(issue.message),
		says: (matched) => {
			const parts = distinct(
				matched.map((issue) => (issue.path.startsWith('/data') ? 'data' : 'layout'))
			);
			const places = matched.length > parts.length ? ` in ${matched.length} places` : '';
			return `The agent's widget ${listed(parts)} ${parts.length === 1 ? 'is' : 'are'} not in the shape widgets use${places}`;
		}
	}
];

const distinct = (values: readonly string[]): readonly string[] => [...new Set(values)];

const CATALOG_MISSING = /^(.+) is not in the widget catalog$/;
const LEAF_WITH_CHILDREN = /^(.+) cannot have children$/;

const moreProblems = (count: number): string =>
	count === 1 ? '1 more problem' : `${count} more problems`;

/**
 * The schema's own wording, as Zod writes it. These findings name a type, not a fault a person
 * recognises, so they are put in plain words; the widget inspection's findings already are.
 */
const SCHEMA_MESSAGE = /^(Invalid|Too (small|big)|Unrecognized key)/;

/**
 * Describes a widget to the person deciding about it, in the words the widget shows rather than
 * in pointers: what it contains, what a proposed change moves, and why the check refused one.
 * Pure: every answer is worked out from the layout and data it is given (ADR 0041).
 */
export interface IWidgetDescriptionService {
	/** What a layout places, such as "4 inputs, 2 figures, a chart and a table". */
	summarizeContents(layout: WidgetLayout): string;
	/**
	 * Each value a data change moves, named by the control or column that shows it, with the
	 * edits each row stands for. The rows never leave out a change: a list whose items cannot be
	 * told apart is described as a whole.
	 */
	valueChanges(
		layout: WidgetLayout,
		before: WidgetData,
		after: WidgetData
	): readonly WidgetDataChange[];
	/** What a layout change adds, removes or changes, part by part. */
	layoutChanges(before: WidgetLayout, after: WidgetLayout): readonly WidgetValueChange[];
	/** One sentence saying why the widget check refused a proposal. */
	refusalReason(issues: readonly WidgetIssue[], action: WidgetProposalAction): string;
}

export class WidgetDescriptionService implements IWidgetDescriptionService {
	summarizeContents(layout: WidgetLayout): string {
		const counts = new Map<Noun, number>();
		let text = false;
		const visit = (key: string, seen: ReadonlySet<string>) => {
			const element = layout.elements[key];
			if (!element || seen.has(key)) return;
			// A repeated block is one list however many items it shows, so its insides are not
			// counted: "a list" is true for three items and for thirty.
			const part = element.repeat ? LIST : PARTS[element.type];
			if (part) counts.set(part, (counts.get(part) ?? 0) + 1);
			if (TEXT_TYPES.has(element.type)) text = true;
			if (element.repeat) return;
			for (const child of element.children) visit(child, new Set([...seen, key]));
		};
		visit(layout.root, new Set());
		if (counts.size === 0) return text ? 'Text only' : 'Nothing yet';
		return capitalized(listed([...counts].map(([name, count]) => counted(name, count))));
	}

	valueChanges(
		layout: WidgetLayout,
		before: WidgetData,
		after: WidgetData
	): readonly WidgetDataChange[] {
		const labels = dataLabels(layout);
		const listName = (list: string) => labels.listNoun(list);
		/** How a row's fields are shown in the list that holds it, for a row without a name. */
		const fieldsAt = (pointer: string): RowFields =>
			labels.list(pointer)?.list.fields ?? UNSHOWN_ROW;
		/** A list's rows as a whole: "Rows", or in a nested list the rows it sits in. */
		const listLabel = (list: string) => {
			const noun = listName(list);
			return noun ? `${noun}s` : (nestedLabel(list, after) ?? list);
		};
		const position = (found: Found) =>
			labels.order(
				found.kind === 'order' || found.kind === 'whole' || found.kind === 'stretch'
					? found.list
					: found.at
			);
		return differences(before, after, '', '')
			.map((found, index) => ({ found, index, order: position(found) }))
			.sort((left, right) => left.order - right.order || left.index - right.index)
			.map(({ found }): WidgetDataChange => {
				switch (found.kind) {
					case 'changed': {
						const binding = bindingOf(labels, found.at, after);
						const show = kindOf(found.from) === kindOf(found.to) ? formatted : typed;
						const from = show(found.from, binding.control);
						const to = show(found.to, binding.control);
						// Two texts that read alike, such as the word "empty" and a blank, are spelled out.
						const alike =
							from === to && typeof found.from === 'string' && typeof found.to === 'string';
						return {
							kind: 'changed',
							label: binding.label,
							from: alike ? spelled(found.from) : from,
							to: alike ? spelled(found.to) : to,
							edits: [{ op: 'set', at: found.at, value: found.to }]
						};
					}
					case 'added': {
						const binding = bindingOf(labels, found.at, after);
						return {
							kind: 'added',
							label: binding.label,
							value: formatted(found.value, binding.control, fieldsAt(found.at)),
							edits: [found.edit]
						};
					}
					case 'removed': {
						const binding = bindingOf(labels, found.at, before);
						return {
							kind: 'removed',
							label: binding.label,
							value: formatted(found.value, binding.control, fieldsAt(found.at)),
							edits: [found.edit]
						};
					}
					case 'order': {
						const noun = listName(found.list);
						return {
							kind: 'edited',
							label: noun ? `Order of the ${noun.toLowerCase()}s` : `Order of ${found.list}`,
							edits: [found.edit]
						};
					}
					case 'stretch':
						return {
							kind: 'described',
							label: listLabel(found.list),
							says: `Removed: ${namesOf(found.removed)} · Added: ${namesOf(found.added)}`,
							edits: found.edits
						};
					case 'whole': {
						const parts = [
							...(found.removed > 0 ? [`${found.removed} removed`] : []),
							...(found.added > 0 ? [`${found.added} added`] : [])
						];
						return {
							kind: 'described',
							label: listLabel(found.list),
							says: parts.length > 0 ? parts.join(', ') : 'changed throughout',
							edits: [{ op: 'whole', at: found.list, value: found.value }]
						};
					}
				}
			});
	}

	layoutChanges(before: WidgetLayout, after: WidgetLayout): readonly WidgetValueChange[] {
		const removed = new Set(
			Object.keys(before.elements).filter((key) => !Object.hasOwn(after.elements, key))
		);
		const added = new Set(
			Object.keys(after.elements).filter((key) => !Object.hasOwn(before.elements, key))
		);
		const changed = placed(after).flatMap(([key, element]) => {
			const previous = before.elements[key];
			return previous ? elementChanges(key, previous, element, added, removed) : [];
		});
		const describe = (kind: 'added' | 'removed', element: WidgetElement): WidgetValueChange => ({
			kind,
			label: capitalized(nounOf(element.type).one),
			value: elementName(element)
		});
		return [
			...(before.root === after.root
				? []
				: [{ kind: 'edited' as const, label: 'The part the widget starts from' }]),
			...changed,
			...[...removed].map((key) => describe('removed', before.elements[key]!)),
			...[...added].map((key) => describe('added', after.elements[key]!)),
			...namedEntries('Formula', before.derived, after.derived),
			...namedEntries('Source', before.sources, after.sources)
		];
	}

	refusalReason(issues: readonly WidgetIssue[], action: WidgetProposalAction): string {
		const ending =
			action === 'create'
				? 'so it cannot be added as written.'
				: 'so it cannot be made as written.';
		// The sentence names the first kind of problem, every finding of that kind, and counts the
		// rest, so it accounts for every finding "What the check found" lists.
		for (const rule of refusals) {
			const [first, ...others] = issues.filter(rule.matches);
			if (!first) continue;
			const said = rule.says([first, ...others]);
			const rest = issues.length - 1 - others.length;
			return rest === 0
				? `${said}, ${ending}`
				: `${said}, and has ${moreProblems(rest)}, ${ending}`;
		}
		// The widget inspection words each finding for a reader already (a read that finds
		// nothing, a choice on none of its options), so its sentence is the reason as it stands.
		const [first, ...rest] = issues;
		if (first) {
			if (rest.length === 0) return first.message;
			const sentence = /[.!?]$/.test(first.message) ? first.message : `${first.message}.`;
			return `${sentence} The check found ${moreProblems(rest.length)}.`;
		}
		return action === 'create'
			? `The widget check found a problem in the agent's widget, ${ending}`
			: `The widget check found a problem in the agent's change, ${ending}`;
	}
}
