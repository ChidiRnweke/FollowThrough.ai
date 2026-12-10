import { describe, expect, it } from 'vitest';
import {
	WIDGET_PROBLEM_TYPE,
	type WidgetDraft,
	type WidgetSourceRows,
	type WidgetSourcesKnown
} from '$lib/models/widgets';
import { createWidgetPresentationController } from '$lib/factories/widgets/presentation';
import { memberSyntaxGuide } from '$lib/testing/widgets/fixtures/guides';
import {
	clearedPlanner,
	dismissibleCallout,
	emptiedMatrix,
	livePicker,
	misnamedSource,
	nestedOwners,
	optionalNotes,
	todoDashboard,
	unsetInputs,
	untitledChecklist
} from '$lib/testing/widgets/fixtures/ordinary-states';
import {
	cyclicCard,
	emptyRepeatMemberSyntax,
	hiddenTypo,
	sourceRowTypo,
	undeclaredFlag,
	unsetableFlag
} from '$lib/testing/widgets/fixtures/hidden-faults';

/**
 * What the renderer is given (ADR 0043). A part is replaced by a problem only when its fault is
 * structural, it is a leaf, it is not repeated and it is not a control a person operates. Any
 * other structural fault renders as before and is listed once. A value that is nothing right now
 * changes nothing in the view.
 */
const presentation = createWidgetPresentationController();

const view = (
	draft: WidgetDraft,
	rows: WidgetSourceRows = {},
	sources: WidgetSourcesKnown = 'known'
) => {
	const state = presentation.render(draft.layout, draft.data, rows);
	return presentation.view(draft.layout, state, sources);
};

/** The elements the view replaced by a problem. */
const boxed = (draft: WidgetDraft, rows: WidgetSourceRows = {}) =>
	Object.entries(view(draft, rows).layout.elements).flatMap(([key, element]) =>
		element.type === WIDGET_PROBLEM_TYPE ? [key] : []
	);

const todo = (id: string, title: string) => ({
	id,
	title,
	status: 'open',
	statusLabel: 'Open',
	open: true,
	done: false,
	overdue: false,
	waiting: false,
	dueDate: null,
	priority: null,
	category: null
});

const ordinary: readonly (readonly [string, WidgetDraft, WidgetSourceRows])[] = [
	[
		'todos whose priority and due date are not set',
		todoDashboard,
		{ todos: [todo('t1', 'Call Ann')] }
	],
	['an item with no note', optionalNotes, {}],
	['a checklist with no title', untitledChecklist, {}],
	['a number and a choice bound to keys not set yet', unsetInputs, {}],
	['a callout hidden by a flag a button sets', dismissibleCallout, {}],
	['a search that finds nobody yet', livePicker, {}],
	['an item read of a nested field', nestedOwners, {}],
	['a decision matrix with no options left', emptiedMatrix, {}],
	['a planner whose hours were cleared', clearedPlanner, {}]
];

describe('the view of a widget in an ordinary state', () => {
	it.each(ordinary)('replaces nothing and lists nothing for %s', (_name, draft, rows) => {
		expect(view(draft, rows)).toEqual({
			layout: expect.objectContaining({ elements: expect.any(Object) }),
			problems: []
		});
		expect(boxed(draft, rows)).toEqual([]);
	});
});

describe('the view of a widget with a structural fault', () => {
	it('replaces the leaf parts that read nothing, and keeps the parts that read', () => {
		expect(boxed(memberSyntaxGuide)).toEqual(['purpose', 'steps']);
		// Each fault is stated where it is, so nothing is listed a second time under the widget.
		expect(view(memberSyntaxGuide).problems).toEqual([]);
	});

	it('lists a fault on a repeat once, and keeps every repetition rendering', () => {
		expect(view(misnamedSource, { todos: [] })).toEqual({
			layout: expect.objectContaining({
				elements: expect.objectContaining({ list: misnamedSource.layout.elements.list })
			}),
			problems: [
				'`/sources/todoz` names no source in this layout; its sources are `todos`. Read one of them, or add `todoz` to `sources`.'
			]
		});
	});
});

// A part that is not drawn cannot show a problem in its place, so its fault is listed.
describe('the view of a stored widget with a fault in a part not drawn', () => {
	it.each([
		[
			'a part guarded by an undeclared formula',
			undeclaredFlag,
			{},
			'`/derived/hasOverdue` names no formula in this layout; its formulas are `overdue`. Read one of them, or add `hasOverdue` to `derived`.'
		],
		[
			'a part guarded by a flag nothing sets',
			unsetableFlag,
			{},
			'`/ready` reads `ready`, which the data does not hold and nothing in this layout writes, so it shows nothing whatever the data holds. Read a key the data holds, or bind an input or an action to it.'
		],
		[
			'a misspelt formula behind a flag not set yet',
			hiddenTypo,
			{},
			'`/derived/totl` names no formula in this layout; its formulas are `total`. Read one of them, or add `totl` to `derived`.'
		],
		[
			'member syntax in a repeat over an empty list',
			emptyRepeatMemberSyntax,
			{},
			'`/derived/topic.name` finds nothing; `$state` takes a JSON pointer: `/derived/topic/name`'
		],
		[
			'a misspelt formula in a repeat over todos, none of them open',
			sourceRowTypo,
			{ todos: [] },
			'`/derived/countt` names no formula in this layout; its formulas are `count`. Read one of them, or add `countt` to `derived`.'
		]
	] satisfies readonly (readonly [string, WidgetDraft, WidgetSourceRows, string])[])(
		'lists %s',
		(_name, draft, rows, said) => {
			expect(view(draft, rows).problems).toEqual([said]);
		}
	);

	it('draws a stored part that holds itself, and names the loop', () => {
		expect(view(cyclicCard).problems).toContain(
			'`card` holds itself: card → card. A part cannot sit inside itself; remove `card` from the children of `card`.'
		);
	});
});
