import { describe, expect, it } from 'vitest';
import {
	widgetTemplates,
	type WidgetIssue,
	type WidgetData,
	type WidgetDataChange,
	type WidgetDataEdit,
	type WidgetLayout
} from '$lib/models/widgets';
import { WidgetDescriptionService } from './descriptions';

const describer = new WidgetDescriptionService();

const savings = widgetTemplates.savings;
const checklist = widgetTemplates.checklist;
const expenses = widgetTemplates.expenses;

/**
 * Nothing records what kind of widget an agent built, so an approval says what is in it instead,
 * worked out from the elements the layout places, in the order a reader meets them.
 */
describe('a summary of what a widget contains', () => {
	it('counts the inputs, figures, chart and table of the savings simulator', () => {
		expect(describer.summarizeContents(savings.layout)).toBe(
			'4 inputs, 2 figures, a chart and a table'
		);
	});
	it('names a repeated block once, as a list, rather than each thing it repeats', () => {
		expect(describer.summarizeContents(checklist.layout)).toBe('A list, an input and a button');
	});
	it('reads every part of a dashboard in tree order', () => {
		expect(describer.summarizeContents(widgetTemplates.dashboard.layout)).toBe(
			'4 figures, a chart and 2 tables'
		);
	});
	it('says a widget of words alone holds only text', () => {
		expect(describer.summarizeContents(widgetTemplates.blank.layout)).toBe('Text only');
	});
	it('leaves out an element the layout defines but never places', () => {
		const layout: WidgetLayout = {
			root: 'card',
			elements: {
				card: { type: 'Card', props: {}, children: ['chart'] },
				chart: {
					type: 'BarChart',
					props: { rows: [], x: 'a', series: [{ key: 'b', label: 'B' }] },
					children: []
				},
				orphan: {
					type: 'Table',
					props: { columns: [{ key: 'a', label: 'A' }], rows: [] },
					children: []
				}
			}
		};
		expect(describer.summarizeContents(layout)).toBe('A chart');
	});
});

/** The rows a person reads, without the edits each one stands for. */
const read = (layout: WidgetLayout, before: WidgetData, after: WidgetData) =>
	describer.valueChanges(layout, before, after).map(({ edits: _edits, ...row }) => row);

const step = (id: string, label: string, done = false) => ({ id, label, done });

describe('a data change in the words the widget shows', () => {
	it('names each changed value by the label of the control bound to it', () => {
		expect(
			read(savings.layout, savings.data, { ...savings.data, monthly: 400, years: 15 })
		).toEqual([
			{ kind: 'changed', label: 'Monthly deposit', from: '250', to: '400' },
			{ kind: 'changed', label: 'Years', from: '20', to: '15' }
		]);
	});
	it('lists changes in the order the widget shows them, not the order the data was stored', () => {
		// Postgres returns jsonb keys sorted by length, so "years" comes back before "monthly".
		const stored = { rate: 5, start: 10000, title: 'Savings simulator', years: 20, monthly: 250 };
		expect(
			read(savings.layout, stored, { ...stored, years: 15, monthly: 400 }).map((row) => row.label)
		).toEqual(['Monthly deposit', 'Years']);
	});
	it('names a ticked item by its own text and says done in words', () => {
		const items = checklist.data.items.map((item) =>
			item.id === 'second' ? { ...item, done: true } : item
		);
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'changed', label: 'Second step', from: 'Not done', to: 'Done' }
		]);
	});
	it('names a table cell by its row and its column', () => {
		const rows = expenses.data.expenses.map((row, index) =>
			index === 0 ? { ...row, amount: 1250 } : row
		);
		expect(read(expenses.layout, expenses.data, { ...expenses.data, expenses: rows })).toEqual([
			{ kind: 'changed', label: 'Rent · Amount', from: '1200', to: '1250' }
		]);
	});
	it('names an added item by what it says', () => {
		const items = [...checklist.data.items, step('fourth', 'Fourth step')];
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'added', label: 'Item', value: 'Fourth step' }
		]);
	});
	it('names an added row that has no name by its first values and their columns', () => {
		const matrix = widgetTemplates.decision;
		const options = [...matrix.data.options, { impact: 4, cost: 1, risk: 3 }];
		expect(read(matrix.layout, matrix.data, { ...matrix.data, options })).toEqual([
			{ kind: 'added', label: 'Row', value: 'Impact 4, Low cost 1, Low risk 3' }
		]);
	});
	it('tells an added row whose values are lists and records by what they hold, not as empty', () => {
		const matrix = widgetTemplates.decision;
		const options = [...matrix.data.options, { tags: ['a', 'b'], meta: { z: 1 } }];
		expect(read(matrix.layout, matrix.data, { ...matrix.data, options })).toEqual([
			{ kind: 'added', label: 'Row', value: 'Tags a list of 2 items, Meta a record with 1 value' }
		]);
	});
	it('says empty only for an added row whose values are all blank', () => {
		const matrix = widgetTemplates.decision;
		const options = [...matrix.data.options, { name: '', impact: null }];
		expect(read(matrix.layout, matrix.data, { ...matrix.data, options })).toEqual([
			{ kind: 'added', label: 'Row', value: 'empty' }
		]);
	});
	it('names an added row without a name in the order of its columns', () => {
		const expenses = widgetTemplates.expenses;
		const rows = [...expenses.data.expenses, { paid: true, amount: 40 }];
		expect(read(expenses.layout, expenses.data, { ...expenses.data, expenses: rows })).toEqual([
			{ kind: 'added', label: 'Row', value: 'Amount 40, Paid Yes' }
		]);
	});
	it('falls back to the path when nothing shows the value', () => {
		expect(read(savings.layout, savings.data, { ...savings.data, note: 'Spring' })).toEqual([
			{ kind: 'added', label: '/note', value: 'Spring' }
		]);
	});
	it('names a value shown only through a read by the part that shows it', () => {
		expect(
			read(checklist.layout, checklist.data, { ...checklist.data, title: 'Groceries' })
		).toEqual([{ kind: 'changed', label: 'Card title', from: 'Checklist', to: 'Groceries' }]);
	});
	it('names a value two controls show by the first one a reader meets', () => {
		const layout: WidgetLayout = {
			root: 'card',
			elements: {
				card: { type: 'Card', props: {}, children: ['first', 'second'] },
				first: {
					type: 'NumberInput',
					props: { label: 'Deposit', value: { $bindState: '/amount' } },
					children: []
				},
				second: {
					type: 'Slider',
					props: { label: 'Saving', value: { $bindState: '/amount' }, min: 0, max: 900 },
					children: []
				}
			}
		};
		expect(read(layout, { amount: 250 }, { amount: 400 })).toEqual([
			{ kind: 'changed', label: 'Deposit', from: '250', to: '400' }
		]);
	});
});

/**
 * The words of a row are what a person reads to decide. A value with nothing in it says so plainly,
 * a checkbox says whether it is ticked, and blank text is blank whether it holds spaces or not.
 */
describe('a data change that holds blanks, in words a person can use', () => {
	const matrix = widgetTemplates.decision;
	it('calls an empty list and an empty record empty', () => {
		const options = [...matrix.data.options, { tags: [], meta: {} }];
		expect(read(matrix.layout, matrix.data, { ...matrix.data, options })).toEqual([
			{ kind: 'added', label: 'Row', value: 'Tags an empty list, Meta an empty record' }
		]);
	});
	it('says an added list holds no items', () => {
		expect(read(savings.layout, savings.data, { ...savings.data, tags: [] })).toEqual([
			{ kind: 'added', label: '/tags', value: 'no items' }
		]);
	});
	it.each([
		[true, 'a ticked item with no label'],
		[false, 'an unticked item with no label']
	])('names an added item with no label and done %s as %s', (done, value) => {
		const items = [...checklist.data.items, step('fourth', '', done)];
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'added', label: 'Item', value }
		]);
	});
	/** The checklist with an "Urgent" checkbox of its own label beside each item's own one. */
	const urgentLayout: WidgetLayout = {
		...checklist.layout,
		elements: {
			...checklist.layout.elements,
			items: { ...checklist.layout.elements.items, children: ['urgent', 'item'] },
			urgent: {
				type: 'Checkbox',
				props: { label: 'Urgent', checked: { $bindItem: 'urgent' } },
				children: []
			}
		}
	};
	// The tick is the one on the item's own checkbox, the control its label names; another
	// checkbox in the item is one of its values, and says ticked or not under its own label.
	it('takes the tick from the item’s own checkbox, not from another in the item', () => {
		const items = [...checklist.data.items, { id: 'fourth', label: '', done: false, urgent: true }];
		expect(read(urgentLayout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'added', label: 'Item', value: 'an unticked item with no label, Urgent ticked' }
		]);
	});
	it('says a labelled checkbox of an item is ticked when it changes', () => {
		const stored = {
			...checklist.data,
			items: checklist.data.items.map((item) => ({ ...item, urgent: false }))
		};
		const items = stored.items.map((item) =>
			item.id === 'second' ? { ...item, urgent: true } : item
		);
		expect(read(urgentLayout, stored, { ...stored, items })).toEqual([
			{ kind: 'changed', label: 'Urgent', from: 'not ticked', to: 'ticked' }
		]);
	});
	it('says a labelled checkbox of an added row is ticked', () => {
		const layout: WidgetLayout = {
			root: 'bills',
			elements: {
				bills: {
					type: 'Stack',
					props: {},
					repeat: { statePath: '/bills', key: 'id' },
					children: ['name', 'paid']
				},
				name: { type: 'Text', props: { text: { $item: 'name' } }, children: [] },
				paid: {
					type: 'Checkbox',
					props: { label: 'Paid', checked: { $bindItem: 'paid' } },
					children: []
				}
			}
		};
		const stored = { bills: [{ id: 'rent', name: 'Rent', paid: false }] };
		expect(
			read(layout, stored, { bills: [...stored.bills, { id: 'gas', name: '', paid: true }] })
		).toEqual([{ kind: 'added', label: 'Item', value: 'Paid ticked' }]);
	});
	// Two controls can take the row's label; the tick is the checkbox's, whichever comes first.
	it('takes the tick from the checkbox when two controls take the item’s label', () => {
		const layout: WidgetLayout = {
			...checklist.layout,
			elements: {
				...checklist.layout.elements,
				items: { ...checklist.layout.elements.items, children: ['note', 'item'] },
				note: {
					type: 'TextInput',
					props: { label: { $item: 'label' }, value: { $bindItem: 'note' } },
					children: []
				}
			}
		};
		const items = [...checklist.data.items, { id: 'fourth', label: '', note: '', done: true }];
		expect(read(layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'added', label: 'Item', value: 'a ticked item with no label' }
		]);
	});
	// Only U+0020 is a space; a tab or a line break is a blank character, and says so.
	it.each([
		['a', '\n', 'a', 'only blank characters'],
		[' ', '\t', 'only spaces', 'only blank characters'],
		['  ', '   ', '2 spaces', '3 spaces']
	])('says blank text by what it holds: %j → %j', (from, to, said, says) => {
		expect(
			read(checklist.layout, { ...checklist.data, title: from }, { ...checklist.data, title: to })
		).toEqual([{ kind: 'changed', label: 'Card title', from: said, to: says }]);
	});
	it('says "no label" only of an item whose label is absent or blank', () => {
		const items = [...checklist.data.items, { id: 'fourth', label: 5, done: true }];
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'added', label: 'Item', value: 'a ticked item, Label 5' }
		]);
	});
	it.each([
		['a', '   ', 'a', 'only spaces'],
		['   ', '', 'only spaces', 'empty']
	])('says text of only spaces in words: %j → %j', (from, to, said, says) => {
		expect(
			read(checklist.layout, { ...checklist.data, title: from }, { ...checklist.data, title: to })
		).toEqual([{ kind: 'changed', label: 'Card title', from: said, to: says }]);
	});
	it('names a removed item whose label is only spaces by what it holds', () => {
		const stored = {
			...checklist.data,
			items: [...checklist.data.items, step('fourth', '   ', true)]
		};
		expect(read(checklist.layout, stored, checklist.data)).toEqual([
			{ kind: 'removed', label: 'Item', value: 'a ticked item with no label' }
		]);
	});
	it('leaves out a value of only spaces in a row without a name', () => {
		const options = [...matrix.data.options, { name: '    ', impact: 2 }];
		expect(read(matrix.layout, matrix.data, { ...matrix.data, options })).toEqual([
			{ kind: 'added', label: 'Row', value: 'Impact 2' }
		]);
	});
	// "empty" is the word for a blank value; a value that is the word itself is quoted, and the
	// blank beside it says "no text", so the two sides never read alike.
	it.each([
		['empty', '', '“empty”', 'no text'],
		['', 'empty', 'no text', '“empty”']
	])('tells the text %j from the blank %j', (from, to, said, says) => {
		expect(
			read(checklist.layout, { ...checklist.data, title: from }, { ...checklist.data, title: to })
		).toEqual([{ kind: 'changed', label: 'Card title', from: said, to: says }]);
	});
});

/**
 * A row names the item it is about. A patch that shifts positions and changes an item once
 * named the item that now sits where the changed one used to: "Second step" for a tick on the
 * third.
 */
describe('a change to a list that also moves its items', () => {
	const [first, second, third] = checklist.data.items;
	it('names the ticked item when an item before it is removed', () => {
		const items = [second, { ...third, done: true }];
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'changed', label: 'Third step', from: 'Not done', to: 'Done' },
			{ kind: 'removed', label: 'Item', value: 'First step' }
		]);
	});
	it('names the ticked item when an item is put in front of it', () => {
		const items = [step('zero', 'Zero step'), first, { ...second, done: true }, third];
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'changed', label: 'Second step', from: 'Not done', to: 'Done' },
			{ kind: 'added', label: 'Item', value: 'Zero step' }
		]);
	});
	it('says the order changed when items only move', () => {
		const items = [third, first, second];
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items })).toEqual([
			{ kind: 'edited', label: 'Order of the items' }
		]);
	});
	it('matches items by position when their ids are not unique', () => {
		const data = { ...checklist.data, items: [step('a', 'Pay rent'), step('a', 'Pay tax')] };
		const items = [step('a', 'Pay rent'), step('a', 'Pay tax', true)];
		expect(read(checklist.layout, data, { ...data, items })).toEqual([
			{ kind: 'changed', label: 'Pay tax', from: 'Not done', to: 'Done' }
		]);
	});
	it('names the one row removed from a list without ids', () => {
		const rows = expenses.data.expenses.slice(1);
		expect(read(expenses.layout, expenses.data, { ...expenses.data, expenses: rows })).toEqual([
			{ kind: 'removed', label: 'Row', value: 'Rent' }
		]);
	});
	it('keeps the rows it can tell apart and describes only the stretch it cannot', () => {
		const [rent, groceries] = expenses.data.expenses;
		const rows = [
			{ ...rent!, amount: 99999 },
			groceries!,
			{ item: 'New A', category: 'Food', amount: 1, paid: false },
			{ item: 'New B', category: 'Food', amount: 2, paid: false }
		];
		expect(read(expenses.layout, expenses.data, { ...expenses.data, expenses: rows })).toEqual([
			{ kind: 'changed', label: 'Rent · Amount', from: '1200', to: '99999' },
			{
				kind: 'described',
				label: 'Rows',
				says: 'Removed: Train pass · Added: New A and New B'
			}
		]);
	});
});

describe('a row edited beside rows that come or go', () => {
	const row = (item: string, amount: number) => ({ item, category: 'Food', amount, paid: false });
	const five = ['A', 'B', 'C', 'D', 'E'].map((item, index) => row(item, index + 1));
	const stored = { ...expenses.data, expenses: five };
	const proposed = (rows: readonly ReturnType<typeof row>[]) =>
		read(expenses.layout, stored, { ...expenses.data, expenses: [...rows] });

	it('shows the edit to the last row and the row added after it', () => {
		expect(proposed([...five.slice(0, 4), row('E', 50), row('F', 6)])).toEqual([
			{ kind: 'changed', label: 'E · Amount', from: '5', to: '50' },
			{ kind: 'added', label: 'Row', value: 'F' }
		]);
	});
	it('shows the edit to a row and the row inserted after it', () => {
		expect(proposed([five[0]!, row('B', 20), row('F', 6), ...five.slice(2)])).toEqual([
			{ kind: 'changed', label: 'B · Amount', from: '2', to: '20' },
			{ kind: 'added', label: 'Row', value: 'F' }
		]);
	});
	it('shows the edit to a row and names the rows that replace the next one', () => {
		expect(proposed([row('A', 10), row('X', 7), row('Y', 8), ...five.slice(2)])).toEqual([
			{ kind: 'changed', label: 'A · Amount', from: '1', to: '10' },
			{ kind: 'described', label: 'Rows', says: 'Removed: B · Added: X and Y' }
		]);
	});
	it('tells two unclear stretches of one list apart by the rows they name', () => {
		expect(
			proposed([row('P', 7), row('Q', 8), five[1]!, five[2]!, row('R', 9), row('S', 10), five[4]!])
		).toEqual([
			{ kind: 'described', label: 'Rows', says: 'Removed: A · Added: P and Q' },
			{ kind: 'described', label: 'Rows', says: 'Removed: D · Added: R and S' }
		]);
	});
	it('names at most three rows of a stretch and counts the rest', () => {
		expect(
			proposed([...['P', 'Q', 'R', 'S', 'T'].map((item) => row(item, 9)), ...five.slice(3)])
		).toEqual([
			{
				kind: 'described',
				label: 'Rows',
				says: 'Removed: A, B and C · Added: P, Q, R and 2 more'
			}
		]);
	});
	it('names a stretch in a nested list by the row it sits in', () => {
		const sub = (label: string) => ({ label, done: false });
		const data = {
			...checklist.data,
			items: [
				step('first', 'First step'),
				{ ...step('second', 'Second step'), sub: [sub('Buy milk')] }
			]
		};
		const items = [data.items[0], { ...data.items[1], sub: [sub('Eggs'), sub('Jam')] }];
		expect(read(checklist.layout, data, { ...data, items })).toEqual([
			{
				kind: 'described',
				label: 'Second step · sub',
				says: 'Removed: Buy milk · Added: Eggs and Jam'
			}
		]);
	});
	it('names a change inside a nested list by its row and the row it sits in', () => {
		const data = {
			...checklist.data,
			items: [
				step('first', 'First step'),
				{ ...step('second', 'Second step'), sub: [{ id: 'milk', label: 'Buy milk', done: false }] }
			]
		};
		const items = [
			data.items[0],
			{ ...data.items[1], sub: [{ id: 'milk', label: 'Buy milk', done: true }] }
		];
		expect(read(checklist.layout, data, { ...data, items })).toEqual([
			{ kind: 'changed', label: 'Second step › Buy milk · done', from: 'No', to: 'Yes' }
		]);
	});
	it('shows a change of kind even when the text stays the same', () => {
		expect(read(savings.layout, savings.data, { ...savings.data, monthly: '250' })).toEqual([
			{ kind: 'changed', label: 'Monthly deposit', from: '250 (a number)', to: '“250” (text)' }
		]);
	});
	it('says in words when a list becomes a single value', () => {
		expect(read(checklist.layout, checklist.data, { ...checklist.data, items: 3 })).toEqual([
			{ kind: 'changed', label: '/items', from: 'a list of 3 items', to: '3 (a number)' }
		]);
	});
	it('names every row of a list none of whose rows stayed', () => {
		const rows = [
			{ item: 'Coffee', category: 'Food', amount: 4, paid: true },
			{ item: 'Bus', category: 'Transport', amount: 3, paid: false }
		];
		expect(read(expenses.layout, expenses.data, { ...expenses.data, expenses: rows })).toEqual([
			{
				kind: 'described',
				label: 'Rows',
				says: 'Removed: Rent, Groceries and Train pass · Added: Coffee and Bus'
			}
		]);
	});
});

/** A tiny seeded generator, so a failing case can be run again. */
const random = (seed: number) => () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
	return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

type Json = WidgetData[string];

const escapeToken = (token: string) => token.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * The data the rows say the proposal leaves, worked out from the stored data and the edits the
 * rows stand for alone: kept items stay in their stored order unless an order edit says
 * otherwise, inserts take their proposed positions, sets and wholes replace.
 */
const rebuild = (
	stored: Json | undefined,
	at: string,
	edits: readonly WidgetDataEdit[]
): Json | undefined => {
	for (const edit of edits)
		if ((edit.op === 'whole' || edit.op === 'set') && edit.at === at) return edit.value;
	if (Array.isArray(stored)) {
		const removed = new Set(
			edits.flatMap((edit) => (edit.op === 'remove' && edit.list === at ? [edit.index] : []))
		);
		const order = edits.find((edit) => edit.op === 'order' && edit.list === at);
		const kept =
			order?.op === 'order'
				? order.kept.map((index) => stored[index])
				: stored.filter((_, index) => !removed.has(index));
		const inserts = new Map(
			edits.flatMap((edit) =>
				edit.op === 'insert' && edit.list === at ? [[edit.index, edit.value] as const] : []
			)
		);
		const result: Json[] = [];
		let next = 0;
		for (let index = 0; index < kept.length + inserts.size; index += 1) {
			const inserted = inserts.get(index);
			const value =
				inserted !== undefined ? inserted : rebuild(kept[next++], `${at}/${index}`, edits);
			if (value !== undefined) result.push(value);
		}
		return result;
	}
	if (typeof stored === 'object' && stored !== null) {
		const result: { [key: string]: Json } = {};
		for (const [key, value] of Object.entries(stored)) {
			const pointer = `${at}/${escapeToken(key)}`;
			if (edits.some((edit) => edit.op === 'unset' && edit.at === pointer)) continue;
			const rebuilt = rebuild(value, pointer, edits);
			if (rebuilt !== undefined) result[key] = rebuilt;
		}
		for (const edit of edits)
			if (
				edit.op === 'set' &&
				edit.at.startsWith(`${at}/`) &&
				!edit.at.slice(at.length + 1).includes('/')
			) {
				const key = edit.at
					.slice(at.length + 1)
					.replaceAll('~1', '/')
					.replaceAll('~0', '~');
				if (!Object.hasOwn(stored, key)) result[key] = edit.value;
			}
		return result;
	}
	return stored;
};

/** One random change of the kind an agent's patch makes, applied to a copy of `data`. */
const mutate = (data: WidgetData, next: () => number): WidgetData => {
	const copy: WidgetData = structuredClone(data);
	const lists = Object.keys(copy).filter((key) => Array.isArray(copy[key]));
	const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]!;
	const choice = next();
	if (lists.length === 0 || choice < 0.15) {
		const key = pick(Object.keys(copy));
		if (choice < 0.05) delete copy[key];
		else if (choice < 0.1) copy[`extra${Math.floor(next() * 100)}`] = 'new';
		else copy[key] = typeof copy[key] === 'number' ? Number(copy[key]) + 1 : 'changed';
		return copy;
	}
	const key = pick(lists);
	const list = copy[key];
	if (!Array.isArray(list) || list.length === 0) return copy;
	const at = Math.floor(next() * list.length);
	const kind = Math.floor(next() * 7);
	if (kind === 0) list.splice(at, 1);
	else if (kind === 1) {
		const added = structuredClone(list[at]!);
		if (typeof added === 'object' && added !== null && !Array.isArray(added) && 'id' in added)
			added.id = `new${Math.floor(next() * 1000)}`;
		list.splice(Math.floor(next() * (list.length + 1)), 0, added);
	} else if (kind === 2) {
		const [moved] = list.splice(at, 1);
		list.splice(Math.floor(next() * (list.length + 1)), 0, moved!);
	} else if (kind === 3 || kind === 4) {
		const item = list[at];
		if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
			const field = pick(Object.keys(item));
			const value = item[field];
			item[field] =
				typeof value === 'boolean' ? !value : typeof value === 'number' ? value + 7 : 'edited';
		} else list[at] = 'edited';
	} else if (kind === 5) {
		const item = list[at];
		const firstItem = list[0];
		if (
			typeof item === 'object' &&
			item !== null &&
			!Array.isArray(item) &&
			typeof firstItem === 'object' &&
			firstItem !== null &&
			!Array.isArray(firstItem) &&
			'id' in firstItem
		)
			item.id = firstItem.id ?? null;
	} else copy[key] = [...list].reverse();
	return copy;
};

/**
 * The diff must never leave out a change the patch makes. Whatever it says, the edits behind
 * its rows rebuild the proposed data from the stored data: a list it cannot describe item by
 * item is replaced whole, and says so.
 */
describe('every data change is accounted for', () => {
	const templates = Object.values(widgetTemplates);
	it.each(templates.map((template) => [template.title, template] as const))(
		'rebuilds the proposed data of %s from what the rows say',
		(_, template) => {
			const next = random(template.title.length * 7919);
			const failures: string[] = [];
			for (let round = 0; round < 60; round += 1) {
				let after: WidgetData = template.data;
				for (let changes = 1 + Math.floor(next() * 3); changes > 0; changes -= 1)
					after = mutate(after, next);
				const rows = describer.valueChanges(template.layout, template.data, after);
				const rebuilt = rebuild(
					template.data,
					'',
					rows.flatMap((row) => row.edits)
				);
				if (JSON.stringify(sorted(rebuilt)) !== JSON.stringify(sorted(after)))
					failures.push(JSON.stringify(after));
				// A template's lists are small, so none is ever replaced whole: a change inside a
				// row that stays has a row of its own, never one hidden in a list told as a whole.
				if (rows.some((row) => row.edits.some((edit) => edit.op === 'whole')))
					failures.push(`whole: ${JSON.stringify(after)}`);
				failures.push(...pairedRowsShown(template.data, after, rows));
			}
			expect(failures).toEqual([]);
		}
	);
});

/** What a row of a list is called, as the approval names it; a plain value is its own name. */
const nameOf = (item: Json | undefined): string | undefined => {
	if (typeof item === 'string') return item.trim() === '' ? undefined : item;
	if (typeof item !== 'object' || item === null || Array.isArray(item)) return undefined;
	const found = Object.entries(item).find(
		([key, value]) => key !== 'id' && typeof value === 'string' && value.trim() !== ''
	);
	return found?.[1] as string | undefined;
};

/** The names that occur once in a list, with their position. */
const onceNamed = (list: readonly Json[]): Map<string, number> => {
	const counts = new Map<string, number>();
	for (const item of list) {
		const name = nameOf(item);
		if (name !== undefined) counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return new Map(
		list.flatMap((item, index) => {
			const name = nameOf(item);
			return name !== undefined && counts.get(name) === 1 ? [[name, index] as const] : [];
		})
	);
};

/** Whether every item of a list has its own id, so ids, not names, say which item is which. */
const keyedById = (list: readonly Json[]): boolean => {
	const ids = list.map((item) =>
		typeof item === 'object' && item !== null && !Array.isArray(item) ? item.id : undefined
	);
	return ids.every((id) => typeof id === 'string') && new Set(ids).size === ids.length;
};

/**
 * In a list without ids, a row that stays under its own name, once in the list before and
 * after, is never said to be removed, and each of its fields that changed has a row of its own.
 */
const pairedRowsShown = (
	before: WidgetData,
	after: WidgetData,
	rows: readonly WidgetDataChange[]
): string[] => {
	const edits = rows.flatMap((row) => row.edits);
	return Object.keys(after).flatMap((key) => {
		const old = before[key];
		const next = after[key];
		if (!Array.isArray(old) || !Array.isArray(next)) return [];
		if (keyedById(old) && keyedById(next)) return [];
		const stored = onceNamed(old);
		return [...onceNamed(next)].flatMap(([name, index]) => {
			const was = stored.get(name);
			if (was === undefined) return [];
			const removed = edits.some(
				(edit) => edit.op === 'remove' && edit.list === `/${key}` && edit.index === was
			);
			if (removed) return [`"${name}" said removed in ${JSON.stringify(next)}`];
			const item = next[index];
			const prior = old[was];
			if (typeof item !== 'object' || item === null || Array.isArray(item)) return [];
			if (typeof prior !== 'object' || prior === null || Array.isArray(prior)) return [];
			return Object.keys(item)
				.filter((field) => JSON.stringify(item[field]) !== JSON.stringify(prior[field]))
				.filter(
					(field) =>
						!edits.some((edit) => {
							const pointer = `/${key}/${index}/${escapeToken(field)}`;
							const target =
								edit.op === 'insert' || edit.op === 'remove' || edit.op === 'order'
									? edit.list
									: edit.at;
							return target === pointer || target.startsWith(`${pointer}/`);
						})
				)
				.map((field) => `"${name}" · ${field} not shown in ${JSON.stringify(next)}`);
		});
	});
};

/** JSON with object keys sorted, so two values compare by content rather than key order. */
const sorted = (value: Json | undefined): Json | undefined => {
	if (Array.isArray(value)) return value.map((item) => sorted(item) ?? null);
	if (typeof value === 'object' && value !== null)
		return Object.fromEntries(
			Object.keys(value)
				.sort()
				.map((key) => [key, sorted(value[key]) ?? null])
		);
	return value;
};

describe('a layout change in plain words', () => {
	it('names a changed title by the part it belongs to', () => {
		const after: WidgetLayout = {
			...savings.layout,
			elements: {
				...savings.layout.elements,
				monthly: {
					...savings.layout.elements.monthly,
					props: { ...savings.layout.elements.monthly.props, label: 'Monthly saving' }
				}
			}
		};
		expect(describer.layoutChanges(savings.layout, after)).toEqual([
			{ kind: 'changed', label: 'Input label', from: 'Monthly deposit', to: 'Monthly saving' }
		]);
	});
	it('names a changed setting by the part that shows it', () => {
		const after: WidgetLayout = {
			...savings.layout,
			elements: {
				...savings.layout.elements,
				years: {
					...savings.layout.elements.years,
					props: { ...savings.layout.elements.years.props, max: 40 }
				}
			}
		};
		expect(describer.layoutChanges(savings.layout, after)).toEqual([
			{ kind: 'changed', label: '“Years” max', from: '50', to: '40' }
		]);
	});
	it('says which parts are added and removed', () => {
		const { table: _table, ...kept } = savings.layout.elements;
		const after: WidgetLayout = {
			...savings.layout,
			elements: {
				...kept,
				card: {
					...savings.layout.elements.card,
					children: ['inputs', 'sliders', 'results', 'chart', 'note']
				},
				note: { type: 'Callout', props: { text: 'Rates are yearly.' }, children: [] }
			}
		};
		expect(describer.layoutChanges(savings.layout, after)).toEqual([
			{ kind: 'removed', label: 'Table', value: 'Year, Deposited, Interest, Balance' },
			{ kind: 'added', label: 'Callout', value: 'Rates are yearly.' }
		]);
	});
	it('shows the words a title takes where it read the widget data before', () => {
		const loan = widgetTemplates.loan.layout;
		const after: WidgetLayout = {
			...loan,
			elements: {
				...loan.elements,
				card: {
					...loan.elements.card,
					props: { ...loan.elements.card.props, title: 'Mortgage payoff' }
				}
			}
		};
		expect(describer.layoutChanges(loan, after)).toEqual([
			{
				kind: 'rewired',
				label: 'Card title',
				from: 'the value of “title” in the data',
				to: 'Mortgage payoff'
			}
		]);
	});
	it('says in words which formula a figure reads instead', () => {
		const after: WidgetLayout = {
			...savings.layout,
			elements: {
				...savings.layout.elements,
				interest: {
					...savings.layout.elements.interest,
					props: {
						...savings.layout.elements.interest.props,
						value: { $state: '/derived/balanceText' }
					}
				}
			}
		};
		expect(describer.layoutChanges(savings.layout, after)).toEqual([
			{
				kind: 'rewired',
				label: '“Interest earned” value',
				from: 'the formula “interestText”',
				to: 'the formula “balanceText”'
			}
		]);
	});
	// A read into a formula's record is common; its last token is a member, never a formula.
	it.each([
		['/derived/topic', 'the formula “topic”'],
		['/derived/topic/rows', '“rows” of the formula “topic”'],
		['/derived/topic/rows/0/name', '“rows › item 1 › name” of the formula “topic”'],
		['/sources/todos/0/title', '“item 1 › title” of the source “todos”'],
		['/derived/a~1b/c~0d', '“c~d” of the formula “a/b”'],
		['/settings/rate', 'the value of “settings › rate” in the data']
	])('names the formula, source or value %s reads, and the member it reads', (pointer, words) => {
		const layout = (read: string): WidgetLayout => ({
			root: 'card',
			elements: {
				card: { type: 'Card', props: {}, children: ['score'] },
				score: { type: 'Metric', props: { label: 'Score', value: { $state: read } }, children: [] }
			},
			derived: { topic: '{ rows: [] }', 'a/b': '{ "c~d": 1 }' }
		});
		expect(describer.layoutChanges(layout('/derived/other'), layout(pointer))).toEqual([
			{ kind: 'rewired', label: '“Score” value', from: 'the formula “other”', to: words }
		]);
	});
	it('says empty for an empty literal, as the data rows do', () => {
		const layout = (title: string): WidgetLayout => ({
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title }, children: ['note'] },
				note: { type: 'Text', props: { text: 'Hello' }, children: [] }
			}
		});
		expect(describer.layoutChanges(layout(''), layout('Budget'))).toEqual([
			{ kind: 'changed', label: 'Card title', from: 'empty', to: 'Budget' }
		]);
	});
	it('tells a title that is the word empty from a blank one', () => {
		const layout = (title: string): WidgetLayout => ({
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title }, children: ['note'] },
				note: { type: 'Text', props: { text: 'Hello' }, children: [] }
			}
		});
		expect(describer.layoutChanges(layout('empty'), layout(''))).toEqual([
			{ kind: 'changed', label: 'Card title', from: '“empty”', to: 'no text' }
		]);
	});
	// A formula treats 50 and "50" differently, so a change of kind says so on both sides, as a
	// data change does, whether or not the digits match.
	it.each([
		['50', 50, '“50” (text)', '50 (a number)'],
		[50, '60', '50 (a number)', '“60” (text)']
	])('tells the number from the text in %j → %j', (from, to, said, says) => {
		const layout = (max: string | number): WidgetLayout => ({
			root: 'card',
			elements: {
				card: { type: 'Card', props: {}, children: ['years'] },
				years: { type: 'Slider', props: { label: 'Years', max }, children: [] }
			}
		});
		expect(describer.layoutChanges(layout(from), layout(to))).toEqual([
			{ kind: 'changed', label: '“Years” max', from: said, to: says }
		]);
	});
	// Text of only spaces shows as nothing on screen, so it is said in words.
	it('says a title of only spaces in words', () => {
		const layout = (title: string): WidgetLayout => ({
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title }, children: ['note'] },
				note: { type: 'Text', props: { text: 'Hello' }, children: [] }
			}
		});
		expect(describer.layoutChanges(layout('a'), layout('   '))).toEqual([
			{ kind: 'changed', label: 'Card title', from: 'a', to: 'only spaces' }
		]);
	});
	it('says what a removed setting read in words, as a description rather than a value', () => {
		const loan = widgetTemplates.loan.layout;
		const { title: _title, ...props } = loan.elements.card.props;
		const after: WidgetLayout = {
			...loan,
			elements: { ...loan.elements, card: { ...loan.elements.card, props } }
		};
		expect(describer.layoutChanges(loan, after)).toEqual([
			{ kind: 'unwired', label: 'Card title', from: 'the value of “title” in the data' }
		]);
	});
	it('says the parts were rearranged when only their order moves', () => {
		const after: WidgetLayout = {
			...savings.layout,
			elements: {
				...savings.layout.elements,
				card: {
					...savings.layout.elements.card,
					children: ['chart', 'inputs', 'sliders', 'results', 'table']
				}
			}
		};
		expect(describer.layoutChanges(savings.layout, after)).toEqual([
			{ kind: 'edited', label: 'Order of the parts in the card' }
		]);
	});
});

describe('why a proposal cannot be approved, in plain words', () => {
	it('names a component the catalog does not have', () => {
		expect(
			describer.refusalReason(
				[{ path: '/layout/elements/a/type', message: 'Timeline is not in the widget catalog' }],
				'create'
			)
		).toBe(
			"The agent's widget uses “Timeline”, which widgets cannot show yet, so it cannot be added as written."
		);
	});
	it('says JSON that does not parse was cut off or garbled', () => {
		expect(
			describer.refusalReason(
				[{ path: '/layout', message: "Expected property name or '}' in JSON at position 30" }],
				'create'
			)
		).toBe("The agent's widget layout is cut off or garbled, so it cannot be added as written.");
	});
	it('says an edit points at a part that is not there', () => {
		expect(
			describer.refusalReason(
				[{ path: '/data', message: 'Operation 0: Nothing at missing' }],
				'edit'
			)
		).toBe(
			"The agent's change points at a part of the widget that is not there, so it cannot be made as written."
		);
	});
	it("gives the widget inspection's own sentence, which is already written for a reader", () => {
		const said =
			'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`';
		expect(
			describer.refusalReason(
				[{ path: '/layout/elements/heading/props/text', message: said }],
				'create'
			)
		).toBe(said);
	});
	it('counts the problems the sentence does not name', () => {
		expect(
			describer.refusalReason(
				[
					{
						path: '/layout/elements/a',
						message: 'Element "a" references child "zz" which does not exist in the elements map.'
					},
					{ path: '/layout/elements/a/type', message: 'Chart3D is not in the widget catalog' }
				],
				'create'
			)
		).toBe(
			"The agent's widget uses “Chart3D”, which widgets cannot show yet, and has 1 more problem, so it cannot be added as written."
		);
	});
	it("counts the problems after the inspection's own sentence", () => {
		const said =
			'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`';
		expect(
			describer.refusalReason(
				[
					{ path: '/layout/elements/heading/props/text', message: said },
					{
						path: '/layout/elements/a',
						message: 'Element "a" references child "b" which does not exist in the elements map.'
					},
					{
						path: '/layout/elements/c',
						message: 'Element "c" references child "d" which does not exist in the elements map.'
					}
				],
				'edit'
			)
		).toBe(`${said}. The check found 2 more problems.`);
	});
	it('names every part that cannot hold anything', () => {
		expect(
			describer.refusalReason(
				[
					{ path: '/layout/elements/a', message: 'Text cannot have children' },
					{ path: '/layout/elements/b', message: 'Metric cannot have children' }
				],
				'create'
			)
		).toBe(
			"The agent's widget puts parts inside a text and a figure, which cannot hold anything, so it cannot be added as written."
		);
	});
	it('names both garbled parts', () => {
		expect(
			describer.refusalReason(
				[
					{ path: '/layout', message: "Expected ',' in JSON at position 3" },
					{ path: '/data', message: 'Unexpected end of JSON input' }
				],
				'create'
			)
		).toBe(
			"The agent's widget layout and data are cut off or garbled, so it cannot be added as written."
		);
	});
	it('names both parts that are not in the shape widgets use', () => {
		expect(
			describer.refusalReason(
				[
					{ path: '/layout/root', message: 'Invalid input: expected string, received number' },
					{ path: '/data/items', message: 'Invalid input: expected array, received string' }
				],
				'create'
			)
		).toBe(
			"The agent's widget layout and data are not in the shape widgets use, so it cannot be added as written."
		);
	});

	/**
	 * Every combination of a set of findings, each with words only its own mention uses. The
	 * findings the sentence names plus the "N more" it counts are every finding listed under
	 * "What the check found", never fewer.
	 */
	it('accounts for every finding it is given, in any combination', () => {
		const pool: readonly { issue: WidgetIssue; named: RegExp }[] = [
			{
				issue: { path: '/layout/elements/a/type', message: 'Chart3D is not in the widget catalog' },
				named: /“Chart3D”/
			},
			{
				issue: {
					path: '/layout/elements/b/type',
					message: 'Timeline is not in the widget catalog'
				},
				named: /“Timeline”/
			},
			{
				issue: {
					path: '/layout/elements/c',
					message: 'Element "c" references child "zz" which does not exist in the elements map.'
				},
				named: /references child "zz"/
			},
			{
				issue: { path: '/layout/elements/d', message: 'Text cannot have children' },
				named: /inside .*\ba text\b/
			},
			{
				issue: { path: '/layout/elements/e', message: 'Metric cannot have children' },
				named: /inside .*\ba figure\b/
			},
			{
				issue: { path: '/layout', message: "Expected ',' in JSON at position 3" },
				named: /layout( and data)? (is|are) cut off/
			},
			{
				issue: { path: '/data', message: 'Unexpected end of JSON input' },
				named: /(layout and )?data (is|are) cut off/
			},
			{
				issue: {
					path: '/layout/elements/f/props/max',
					message: 'Invalid input: expected number, received string'
				},
				named: /sets up (one of its parts|its parts)/
			},
			{
				issue: { path: '/data/items', message: 'Invalid input: expected array, received string' },
				named: /data (is|are) not in the shape/
			}
		];
		const counted = (reason: string) => Number(/(\d+) more problems?/.exec(reason)?.[1] ?? 0);
		const mismatches = Array.from({ length: 2 ** pool.length - 1 }, (_, index) =>
			pool.filter((_, bit) => (index + 1) & (1 << bit))
		).flatMap((chosen) => {
			const reason = describer.refusalReason(
				chosen.map(({ issue }) => issue),
				'create'
			);
			const named = chosen.filter(({ named }) => named.test(reason)).length;
			return named + counted(reason) === chosen.length ? [] : [{ reason, listed: chosen.length }];
		});
		expect(mismatches).toEqual([]);
	});
	it('puts a schema finding in plain words', () => {
		expect(
			describer.refusalReason(
				[{ path: '/layout/root', message: 'Invalid input: expected string, received number' }],
				'create'
			)
		).toBe(
			"The agent's widget layout is not in the shape widgets use, so it cannot be added as written."
		);
	});
});
