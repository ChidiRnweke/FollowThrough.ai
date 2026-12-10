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
