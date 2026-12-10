import { describe, expect, it } from 'vitest';
import {
	widgetCatalog,
	type JsonPatch,
	type WidgetDraft,
	type WidgetEditResult
} from '$lib/models/widgets';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import {
	markdownGuide,
	memberSyntaxGuide,
	renamedKeyGuide,
	repeatedStepsGuide,
	topicGuide,
	unchosenGuide,
	unclosedTemplateGuide
} from '$lib/testing/widgets/fixtures/guides';
import {
	averageOfNothing,
	dismissibleCallout,
	emptiedMatrix,
	livePicker,
	misnamedSource,
	nestedOwners,
	todoDashboard,
	unfilledColumn,
	unscoredMetric,
	unsetNumber
} from '$lib/testing/widgets/fixtures/ordinary-states';
import {
	cyclicCard,
	emptyRepeatMemberSyntax,
	hiddenTypo,
	sourceRowTypo,
	undeclaredFlag,
	unsetableFlag,
	validatedForm
} from '$lib/testing/widgets/fixtures/hidden-faults';
import { testActor, testNow, testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';

/**
 * Write-time inspection (ADR 0043). A create is refused when the widget has a structural fault,
 * one no data can mend: member syntax in a pointer, a read of a formula or source the layout does
 * not declare, a data key nothing can write, an open template. A create is also refused when a
 * choice starts on none of its options, or a read-only table or chart names a key its rows lack.
 * A layout write to a stored widget is refused only for such faults it introduces. A value that
 * is nothing right now refuses nothing, and a data write is never refused.
 */
const editing = createWidgetEditingController();
const later = '2026-07-11T10:00:00.000Z' as typeof testNow;

const create = (draft: WidgetDraft): WidgetEditResult =>
	editing.createWidget(
		draft,
		{ id: testWidgetId(), userId: testActor().userId, projectId: testProjectId(), now: testNow },
		widgetCatalog
	);

const writeLayout = (draft: WidgetDraft, patch: JsonPatch): WidgetEditResult =>
	editing.applyWidgetChange(
		widgetBuilder({ ...draft }),
		{ kind: 'layout', patch },
		widgetCatalog,
		later
	);

const retitle: JsonPatch = [
	{ op: 'replace', path: '/elements/card/props/title', value: 'Renamed' }
];

const issues = (result: WidgetEditResult) =>
	result.kind === 'invalid' ? result.issues : result.kind;

const MEMBER_SYNTAX = {
	path: '/layout/elements/steps/props/rows',
	message:
		'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`'
};

describe('creating a widget', () => {
	it('refuses a `$state` path written with the formula language’s `.field`', () => {
		expect(issues(create(memberSyntaxGuide))).toEqual([
			{
				path: '/layout/elements/purpose/props/text',
				message:
					'`/derived/topic.purpose` finds nothing; `$state` takes a JSON pointer: `/derived/topic/purpose`'
			},
			MEMBER_SYNTAX
		]);
	});

	it('refuses a repeat over a source the layout does not declare', () => {
		expect(issues(create(misnamedSource))).toEqual([
			{
				path: '/layout/elements/list/repeat',
				message:
					'`/sources/todoz` names no source in this layout; its sources are `todos`. Read one of them, or add `todoz` to `sources`.'
			}
		]);
	});

	it('refuses a choice that starts on none of its options, and nothing else', () => {
		expect(issues(create(unchosenGuide))).toEqual([
			{
				path: '/layout/elements/picker/props/value',
				message:
					'A choice shows no option while its value is none of its options, and "" is not one of them. Name an option for that value, or start the choice on one of them, such as "returns".'
			}
		]);
	});

	it('refuses a read-only table column no row holds', () => {
		expect(issues(create(renamedKeyGuide))).toEqual([
			{
				path: '/layout/elements/steps/props/columns',
				message: 'Column "owner" (Owner) is in no row; the rows have "step", "responsible".'
			}
		]);
	});

	it('refuses a template left open', () => {
		expect(issues(create(unclosedTemplateGuide))).toEqual([
			{
				path: '/layout/elements/purpose/props/text',
				message:
					'The template has a `${` that never closes, so it prints the read itself: "What it is for: ${/derived/topic/purpose". Close each read with `}`.'
			}
		]);
	});

	it.each([
		['Markdown in plain text', markdownGuide],
		['a repeat over a formula’s list', repeatedStepsGuide],
		['todos whose priority and due date are not set', todoDashboard],
		['a number field bound to a key the data does not hold yet', unsetNumber],
		['a callout hidden by a flag a button sets', dismissibleCallout],
		['a search that finds nobody yet', livePicker],
		['a score that is null', unscoredMetric],
		['an editable column still to be filled', unfilledColumn],
		['an item read of a nested field', nestedOwners],
		['an average over no scores, which has no value yet', averageOfNothing],
		['a decision matrix with no options left', emptiedMatrix]
	])('saves %s', (_name, draft) => {
		expect(issues(create(draft))).toBe('applied');
	});
});

describe('writing the layout of a stored widget', () => {
	it.each([
		['a search that finds nobody yet', livePicker],
		['a decision matrix with no options left', emptiedMatrix],
		['the production guide, whose fault the write does not touch', memberSyntaxGuide]
	])('saves a title change on %s', (_name, draft) => {
		const patch: JsonPatch =
			draft === memberSyntaxGuide
				? [{ op: 'replace', path: '/elements/guide/props/title', value: 'Renamed' }]
				: retitle;
		expect(issues(writeLayout(draft, patch))).toBe('applied');
	});

	it('refuses a fault the write introduces', () => {
		expect(
			issues(
				writeLayout(topicGuide, [
					{
						op: 'replace',
						path: '/elements/steps/props/rows',
						value: { $state: '/derived/topic.rows' }
					}
				])
			)
		).toEqual([MEMBER_SYNTAX]);
	});
});

describe('a stored widget with a fault', () => {
	it('takes a data change from a control, as a person ticking or choosing makes it', () => {
		expect(
			editing.applyWidgetChange(
				widgetBuilder({ ...memberSyntaxGuide }),
				{ kind: 'data', patch: [{ op: 'replace', path: '/focus', value: 'repairs' }] },
				widgetCatalog,
				later
			).kind
		).toBe('applied');
	});
});

const TOTL = {
	path: '/layout/elements/total/props/text',
	message:
		'`/derived/totl` names no formula in this layout; its formulas are `total`. Read one of them, or add `totl` to `derived`.'
};

// A structural fault holds whatever the data becomes, so a part a person does not see yet is
// inspected as well: it is the part that shows the fault once a flag is set or a row arrives.
describe('creating a widget with a fault in a part not drawn yet', () => {
	it.each([
		[
			'a part guarded by a formula the layout does not declare',
			undeclaredFlag,
			{
				path: '/layout/elements/warning/visible',
				message:
					'`/derived/hasOverdue` names no formula in this layout; its formulas are `overdue`. Read one of them, or add `hasOverdue` to `derived`.'
			}
		],
		[
			'a part guarded by a flag nothing sets',
			unsetableFlag,
			{
				path: '/layout/elements/note/visible',
				message:
					'`/ready` reads `ready`, which the data does not hold and nothing in this layout writes, so it shows nothing whatever the data holds. Read a key the data holds, or bind an input or an action to it.'
			}
		],
		['a misspelt formula behind a flag not set yet', hiddenTypo, TOTL],
		[
			'member syntax in a repeat over an empty list',
			emptyRepeatMemberSyntax,
			{
				path: '/layout/elements/entry/props/text',
				message:
					'`/derived/topic.name` finds nothing; `$state` takes a JSON pointer: `/derived/topic/name`'
			}
		],
		[
			'a misspelt formula in each row of the project’s todos',
			sourceRowTypo,
			{
				path: '/layout/elements/count/props/text',
				message:
					'`/derived/countt` names no formula in this layout; its formulas are `count`. Read one of them, or add `countt` to `derived`.'
			}
		]
	])('refuses %s', (_name, draft, issue) => {
		expect(issues(create(draft))).toEqual([issue]);
	});

	it('refuses a layout write that adds a misspelt read to a hidden part', () => {
		const fixed: WidgetDraft = {
			...hiddenTypo,
			layout: {
				...hiddenTypo.layout,
				elements: {
					...hiddenTypo.layout.elements,
					total: {
						...hiddenTypo.layout.elements.total!,
						props: { text: { $state: '/derived/total' } }
					}
				}
			}
		};
		expect(
			issues(
				writeLayout(fixed, [
					{
						op: 'replace',
						path: '/elements/total/props/text',
						value: { $state: '/derived/totl' }
					}
				])
			)
		).toEqual([TOTL]);
	});

	it('saves a read of the result json-render’s form check writes by default', () => {
		expect(issues(create(validatedForm))).toBe('applied');
	});

	it('refuses a part that holds itself, naming the loop', () => {
		expect(issues(create(cyclicCard))).toContainEqual({
			path: '/layout/elements/card/children',
			message:
				'`card` holds itself: card → card. A part cannot sit inside itself; remove `card` from the children of `card`.'
		});
	});
});

/** The misspelt total, shown at once: stored before the write path refused it. */
const shownTypo: WidgetDraft = {
	...hiddenTypo,
	layout: {
		...hiddenTypo.layout,
		elements: {
			...hiddenTypo.layout.elements,
			total: { type: 'Text', props: { text: { $state: '/derived/totl' } }, children: [] }
		}
	}
};

// A stored fault stays the same fault while the rest of the layout changes around it.
describe('writing the layout of a stored widget with a fault the write does not touch', () => {
	it.each([
		[
			'adds an unrelated formula',
			shownTypo,
			[{ op: 'add', path: '/derived/items', value: 'count(@/items)' }]
		],
		[
			'renames the label of a column no row holds',
			renamedKeyGuide,
			[{ op: 'replace', path: '/elements/steps/props/columns/1/label', value: 'Who' }]
		],
		[
			'reorders the options of a choice on none of them',
			unchosenGuide,
			[
				{
					op: 'replace',
					path: '/elements/picker/props/options',
					value: [
						{ value: 'repairs', label: 'Repairs' },
						{ value: 'returns', label: 'Returns' }
					]
				}
			]
		],
		[
			'rewords a template that is still open',
			unclosedTemplateGuide,
			[
				{
					op: 'replace',
					path: '/elements/purpose/props/text',
					value: { $template: 'Purpose: ${/derived/topic/purpose' }
				}
			]
		]
	] satisfies readonly (readonly [string, WidgetDraft, JsonPatch])[])(
		'saves a write that %s',
		(_name, draft, patch) => {
			expect(issues(writeLayout(draft, patch))).toBe('applied');
		}
	);

	it('refuses a second part with the same misspelt read', () => {
		expect(
			issues(
				writeLayout(shownTypo, [
					{
						op: 'add',
						path: '/elements/again',
						value: { type: 'Text', props: { text: { $state: '/derived/totl' } }, children: [] }
					},
					{ op: 'add', path: '/elements/card/children/-', value: 'again' }
				])
			)
		).toEqual([
			{
				path: '/layout/elements/again/props/text',
				message: TOTL.message
			}
		]);
	});
});
