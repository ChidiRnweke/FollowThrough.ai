import { describe, expect, it } from 'vitest';
import { widgetCatalog, widgetTemplates, type WidgetDraft } from '$lib/models/widgets';
import type { LocalDate } from '$lib/models/workspace';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { testActor, testNow, testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';
import { WidgetSourceService } from '$lib/services/widgets/sources';
import { WIDGET_SCENARIOS } from '../../fixtures/widgets';
import { AUTHORING_BUILDS, AUTHORING_EDITS } from '../../fixtures/widgets/authoring';
import {
	fixedTopicGuide,
	memberSyntaxGuide,
	numericKeyGuide,
	renamedKeyGuide,
	unchosenGuide
} from '../../fixtures/widgets/defects';
import { scenarioRecords } from '../../fixtures/widgets/scenario';
import { describeFinding } from './integrity';
import { widgetIntegrity } from './readout';

const sourceRows = new WidgetSourceService();
const editing = createWidgetEditingController();
const today = '2026-10-05' as LocalDate;

/** A list with an "add" form whose fields start empty, as a live flash run built it. */
const draftForm: WidgetDraft = {
	title: 'Expenses',
	layout: {
		root: 'card',
		elements: {
			card: {
				type: 'Card',
				props: { title: 'Expenses' },
				children: ['list', 'name', 'amount', 'add']
			},
			list: {
				type: 'Table',
				props: {
					columns: [
						{ key: 'name', label: 'Name' },
						{ key: 'amount', label: 'Amount' }
					],
					rows: { $state: '/items' }
				},
				children: []
			},
			name: {
				type: 'TextInput',
				props: { label: 'Name', value: { $bindState: '/newName' } },
				children: []
			},
			amount: {
				type: 'NumberInput',
				props: { label: 'Amount', value: { $bindState: '/newAmount' } },
				children: []
			},
			add: {
				type: 'Button',
				props: { label: 'Add' },
				on: {
					press: {
						action: 'pushState',
						params: {
							statePath: '/items',
							value: { id: '$id', name: { $state: '/newName' }, amount: { $state: '/newAmount' } },
							clearStatePath: '/newName'
						}
					}
				},
				children: []
			}
		}
	},
	data: { items: [{ id: 'rent', name: 'Rent', amount: 1200 }], newName: '', newAmount: null }
};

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

	// Seen live: an expense form's amount starts as null until someone types it, and "Add" reads it.
	it('lets a field that a button reads start empty', () => {
		expect(integrityOf(draftForm).map(describeFinding)).toEqual([]);
	});

	it.each([
		...AUTHORING_BUILDS.map(({ scenario }) => [scenario.id, scenario.reference] as const),
		...AUTHORING_EDITS.flatMap((edit) => [
			[`${edit.id} (before)`, edit.seeded] as const,
			[`${edit.id} (after)`, edit.after] as const
		])
	])('finds nothing wrong with the %s guide', (_id, draft) => {
		expect(integrityOf(draft).map(describeFinding)).toEqual([]);
	});
});

/**
 * Each defect is a layout the write path saves today, so a live run can produce it; each must
 * fail for its own reason and no other. Elements are named as the guide reference names them.
 */
describe('widget integrity on guides the write path accepts and a person sees broken', () => {
	const kinds = (draft: WidgetDraft) =>
		integrityOf(draft).map((finding) => [finding.kind, finding.element]);

	it.each([
		['member syntax in a pointer', memberSyntaxGuide],
		['years kept as numbers', numericKeyGuide],
		['a choice that drives nothing', fixedTopicGuide],
		['no topic chosen', unchosenGuide],
		['a renamed row key', renamedKeyGuide]
	])('saves the guide with %s', (_name, draft) => {
		expect(saved(draft)).toBe('applied');
	});

	it('reads the production defect, `/derived/topic.rows`, as member syntax and the blanks it leaves', () => {
		expect(kinds(memberSyntaxGuide)).toEqual([
			['member-syntax', 'name'],
			['member-syntax', 'purpose'],
			['member-syntax', 'steps'],
			['member-syntax', 'boundaryText'],
			['blank', 'name'],
			['blank', 'purpose'],
			['blank', 'boundary'],
			['blank', 'boundaryText'],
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
			['blank', 'picker'],
			['blank', 'name'],
			['blank', 'purpose'],
			['blank', 'boundary'],
			['blank', 'boundaryText']
		]);
	});

	it('finds a column whose key no row has any more', () => {
		expect(integrityOf(renamedKeyGuide)).toEqual([
			{ kind: 'blank', element: 'steps', what: { kind: 'column', label: 'Owner' } }
		]);
	});
});
