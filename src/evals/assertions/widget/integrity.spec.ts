import { describe, expect, it } from 'vitest';
import { widgetCatalog, widgetTemplates, type WidgetDraft } from '$lib/models/widgets';
import type { LocalDate } from '$lib/models/workspace';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { testActor, testNow, testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';
import { WidgetSourceService } from '$lib/services/widgets/sources';
import { WIDGET_SCENARIOS } from '../../fixtures/widgets';
import { AUTHORING_BUILDS, AUTHORING_EDITS } from '../../fixtures/widgets/authoring';
import { CANDIDATE_EDITS } from '../../fixtures/widgets/candidate-edits';
import {
	fixedTopicGuide,
	markdownLabelGuide,
	memberSyntaxGuide,
	numericKeyGuide,
	renamedKeyGuide,
	unchosenGuide,
	unclosedTemplateGuide
} from '../../fixtures/widgets/defects';
import { scenarioRecords } from '../../fixtures/widgets/scenario';
import { describeFinding, widgetIntegrity } from './readout';

const sourceRows = new WidgetSourceService();
const editing = createWidgetEditingController();
const today = '2026-10-05' as LocalDate;

const integrityOf = (draft: WidgetDraft) => {
	const widget = widgetBuilder({ ...draft });
	return widgetIntegrity(widget, widget.data, {});
};

/** What the write path does with a draft today: the guard these graders sit behind. */
const saved = (draft: WidgetDraft) =>
	editing.createWidget(
		draft,
		{ id: testWidgetId(), userId: testActor().userId, projectId: testProjectId(), now: testNow },
		widgetCatalog
	).kind;

describe('widget integrity on widgets that work', () => {
	// A rule that fires on a correct widget would fail every live run that built one.
	it.each(Object.entries(widgetTemplates))(
		'finds nothing wrong with the %s template',
		(_name, draft) => {
			const widget = widgetBuilder({ ...draft });
			const rows = sourceRows.rows(widget.layout.sources ?? {}, {
				projectId: testProjectId(),
				today,
				todos: [],
				notes: []
			});
			expect(widgetIntegrity(widget, widget.data, rows).map(describeFinding)).toEqual([]);
		}
	);

	it.each(WIDGET_SCENARIOS.map((scenario) => [scenario.id, scenario] as const))(
		'finds nothing wrong with the %s reference',
		(_id, scenario) => {
			const widget = widgetBuilder({ ...scenario.reference });
			const rows = sourceRows.rows(
				scenario.reference.layout.sources ?? {},
				scenarioRecords(scenario, testProjectId(), today)
			);
			expect(widgetIntegrity(widget, widget.data, rows).map(describeFinding)).toEqual([]);
		}
	);

	it.each([
		...AUTHORING_BUILDS.map(({ scenario }) => [scenario.id, scenario.reference] as const),
		...[...AUTHORING_EDITS, ...CANDIDATE_EDITS].flatMap((edit) => [
			[`${edit.id} (before)`, edit.seeded] as const,
			[`${edit.id} (after)`, edit.after] as const
		])
	])('finds nothing wrong with the %s guide', (_id, draft) => {
		expect(integrityOf(draft).map(describeFinding)).toEqual([]);
	});
});

/**
 * Each defect is a guide a person can open: one the write path saved before write-time
 * inspection (ADR 0043), or one it still saves. Those it now refuses are kept, because widgets
 * stored before the rule still carry them and the graders must still see them. Elements are named
 * as the guide reference names them.
 */
describe('widget integrity on guides a person sees broken', () => {
	const kinds = (draft: WidgetDraft) =>
		integrityOf(draft).map((finding) => [
			finding.kind,
			'element' in finding ? finding.element : ''
		]);

	it.each([
		['member syntax in a pointer', memberSyntaxGuide],
		['years kept as numbers', numericKeyGuide],
		['no topic chosen', unchosenGuide],
		['a renamed row key', renamedKeyGuide],
		['an unclosed template', unclosedTemplateGuide]
	])('is refused at write time with %s', (_name, draft) => {
		expect(saved(draft)).toBe('invalid');
	});

	it.each([
		['a choice that drives nothing', fixedTopicGuide],
		['Markdown in plain text', markdownLabelGuide]
	])('is saved with %s, which is reported and not refused', (_name, draft) => {
		expect(saved(draft)).toBe('applied');
	});

	it('reads the production defect, `/derived/topic.rows`, as member syntax and a dead choice', () => {
		expect(kinds(memberSyntaxGuide)).toEqual([
			['member-syntax', 'name'],
			['member-syntax', 'purpose'],
			['member-syntax', 'steps'],
			['member-syntax', 'boundaryText'],
			['blank', 'boundary'],
			['dead-control', 'picker']
		]);
	});

	it('traces the blanks of a filter on number keys to the null record it picked', () => {
		expect(
			integrityOf(numericKeyGuide).flatMap((finding) =>
				finding.kind === 'unresolved' ? [finding.found] : []
			)
		).toEqual(Array(4).fill({ kind: 'null', at: '/derived/topic' }));
	});

	it('finds a choice that changes nothing but itself', () => {
		expect(kinds(fixedTopicGuide)).toEqual([['dead-control', 'picker']]);
	});

	it('finds a first paint with nothing chosen', () => {
		expect(kinds(unchosenGuide)).toEqual([
			['unresolved', 'name'],
			['unresolved', 'purpose'],
			['unresolved', 'steps'],
			['unresolved', 'boundaryText'],
			['off-options', 'picker'],
			['blank', 'boundary']
		]);
	});

	it('finds a template that prints its own unfinished read', () => {
		expect(kinds(unclosedTemplateGuide)).toEqual([['unclosed-template', 'purpose']]);
	});

	it('finds Markdown that plain widget text prints as typed', () => {
		expect(kinds(markdownLabelGuide)).toEqual([['markdown', 'boundaryText']]);
	});

	it('finds a column whose key no row has any more', () => {
		expect(kinds(renamedKeyGuide)).toEqual([['missing-key', 'steps']]);
	});
});
