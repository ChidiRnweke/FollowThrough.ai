import { describe, expect, it } from 'vitest';
import { widgetCatalog, type WidgetDraft, type WidgetEditResult } from '$lib/models/widgets';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import {
	failingFormulaGuide,
	markdownGuide,
	memberSyntaxGuide,
	renamedKeyGuide,
	repeatedStepsGuide,
	topicGuide,
	unchosenGuide,
	unclosedTemplateGuide
} from '$lib/testing/widgets/fixtures/guides';
import { testActor, testNow, testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';

/**
 * Write-time inspection (ADR 0043): a layout write is refused when the widget it leaves reads
 * nothing, fails a formula, starts a choice on none of its options, names a column no row holds
 * or leaves a template open. A data write is never refused for these, so a person can always tick
 * a box in a stored widget that has one of them; only writing the layout again is refused.
 */
const editing = createWidgetEditingController();
const later = '2026-07-11T10:00:00.000Z' as typeof testNow;

const create = (draft: WidgetDraft): WidgetEditResult =>
	editing.createWidget(
		draft,
		{ id: testWidgetId(), userId: testActor().userId, projectId: testProjectId(), now: testNow },
		widgetCatalog
	);

const issues = (result: WidgetEditResult) =>
	result.kind === 'invalid' ? result.issues : result.kind;

/** A widget already stored with a fault, as the production guide was before these checks. */
const stored = widgetBuilder({ ...memberSyntaxGuide });

describe('creating a widget', () => {
	it('refuses a `$state` path written with the formula language’s `.field`', () => {
		expect(issues(create(memberSyntaxGuide))).toEqual([
			{
				path: '/layout/elements/purpose/props/text',
				message:
					'`/derived/topic.purpose` finds nothing; `$state` takes a JSON pointer: `/derived/topic/purpose`'
			},
			{
				path: '/layout/elements/steps/props/rows',
				message:
					'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`'
			}
		]);
	});

	it('refuses a choice that starts on none of its options, and the blanks it leaves', () => {
		expect(issues(create(unchosenGuide))).toEqual([
			{
				path: '/layout/elements/name/props/text',
				message:
					'`$state /derived/topic/name` finds nothing: `/derived/topic` is null on this data, as when a formula matches no record. Make it find a value on the data you save, or start the data on a value it finds.'
			},
			{
				path: '/layout/elements/purpose/props/text',
				message:
					'`$state /derived/topic/purpose` finds nothing: `/derived/topic` is null on this data, as when a formula matches no record. Make it find a value on the data you save, or start the data on a value it finds.'
			},
			{
				path: '/layout/elements/steps/props/rows',
				message:
					'`$state /derived/topic/rows` finds nothing: `/derived/topic` is null on this data, as when a formula matches no record. Make it find a value on the data you save, or start the data on a value it finds.'
			},
			{
				path: '/layout/elements/picker/props/value',
				message:
					'A choice starts on one of its options, and "" is not one of them. Start it on the first option, "returns".'
			}
		]);
	});

	it('refuses a formula that fails on the data being saved', () => {
		expect(issues(create(failingFormulaGuide))).toContainEqual({
			path: '/layout/derived/count',
			message:
				'The formula fails on this data: count needs a list, not a string. Change the formula, or the data, so it works on the data you save.'
		});
	});

	it('refuses a column no row holds', () => {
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

	it('saves Markdown in plain text, which may hold asterisks on purpose', () => {
		expect(create(markdownGuide).kind).toBe('applied');
	});

	it('saves a repeat over a formula’s list, read from the worked-out state', () => {
		expect(create(repeatedStepsGuide).kind).toBe('applied');
	});
});

describe('a stored widget with a fault', () => {
	it('takes a data change from a control, as a person ticking or choosing makes it', () => {
		expect(
			editing.applyWidgetChange(
				stored,
				{ kind: 'data', patch: [{ op: 'replace', path: '/focus', value: 'repairs' }] },
				widgetCatalog,
				later
			).kind
		).toBe('applied');
	});

	it('is refused when its layout is written again with the fault', () => {
		expect(
			issues(
				editing.applyWidgetChange(
					stored,
					{
						kind: 'layout',
						patch: [{ op: 'replace', path: '/elements/guide/props/title', value: 'Guide' }]
					},
					widgetCatalog,
					later
				)
			)
		).toContainEqual({
			path: '/layout/elements/steps/props/rows',
			message:
				'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`'
		});
	});

	it('is saved once the layout write mends the reads', () => {
		expect(
			editing.applyWidgetChange(
				stored,
				{
					kind: 'layout',
					patch: [
						{
							op: 'replace',
							path: '/elements/purpose/props/text',
							value: { $state: '/derived/topic/purpose' }
						},
						{
							op: 'replace',
							path: '/elements/steps/props/rows',
							value: { $state: '/derived/topic/rows' }
						}
					]
				},
				widgetCatalog,
				later
			).kind
		).toBe('applied');
	});
});

describe('a working guide', () => {
	it('is saved', () => {
		expect(create(topicGuide).kind).toBe('applied');
	});
});
