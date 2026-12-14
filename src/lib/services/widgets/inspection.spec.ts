import { describe, expect, it } from 'vitest';
import {
	widgetRecordPickerExample,
	widgetTemplates,
	type WidgetDraft,
	type WidgetFinding
} from '$lib/models/widgets';
import {
	failingFormulaGuide,
	fixedTopicGuide,
	markdownGuide,
	memberSyntaxGuide,
	missingFieldGuide,
	renamedKeyGuide,
	repeatedStepsGuide,
	topicGuide,
	unchosenGuide,
	unclosedTemplateGuide
} from '$lib/testing/widgets/fixtures/guides';
import {
	topicGuideData,
	topicGuideLayout,
	topicGuideTitle
} from '$lib/testing/widgets/fixtures/topic-guide';
import {
	averageOfNothing,
	nothingOverdue,
	starredRows
} from '$lib/testing/widgets/fixtures/ordinary-states';
import { WidgetEvaluationService } from './edits';
import { WidgetInspectionService } from './inspection';

/** A list with an "add" form whose fields start empty, as a live eval run built it. */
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

/** A score not known yet, which the input shows empty until it is typed. */
const notYetKnown: WidgetDraft = {
	title: 'Grades',
	layout: {
		root: 'card',
		derived: { needed: 'if(@/final == null, round((70 - @/midterm * 0.5) / 0.5, 1), 0)' },
		elements: {
			card: { type: 'Card', props: { title: 'Grades' }, children: ['midterm', 'final', 'needed'] },
			midterm: {
				type: 'NumberInput',
				props: { label: 'Midterm', value: { $bindState: '/midterm' } },
				children: []
			},
			final: {
				type: 'NumberInput',
				props: { label: 'Final exam', value: { $bindState: '/final' } },
				children: []
			},
			needed: {
				type: 'Metric',
				props: { label: 'Needed on the final', value: { $state: '/derived/needed' } },
				children: []
			}
		}
	},
	data: { midterm: 65, final: null }
};

/** A grid whose header row opens with an empty corner cell, as a live eval run built it. */
const spacerGrid: WidgetDraft = {
	title: 'Habits',
	layout: {
		root: 'grid',
		elements: {
			grid: {
				type: 'Grid',
				props: { columns: 2 },
				children: ['corner', 'monday', 'habit', 'tick']
			},
			corner: { type: 'Text', props: { text: '' }, children: [] },
			monday: { type: 'Text', props: { text: 'Mon' }, children: [] },
			habit: { type: 'Text', props: { text: 'Write 30 minutes' }, children: [] },
			tick: {
				type: 'Checkbox',
				props: { label: '', checked: { $bindState: '/write/mon' } },
				children: []
			}
		}
	},
	data: { write: { mon: false } }
};

const evaluation = new WidgetEvaluationService();
const inspection = new WidgetInspectionService();

/** As a layout write sees a widget: its sources' rows are not known there. */
const atWrite = (draft: WidgetDraft): readonly WidgetFinding[] =>
	inspection.findings(
		draft.layout,
		evaluation.resolve(
			draft.layout,
			draft.data,
			Object.fromEntries(Object.keys(draft.layout.sources ?? {}).map((name) => [name, []]))
		),
		'unknown'
	);

/** What the widget shows, every control moved to its other values. */
const shows = (draft: WidgetDraft) => {
	const state = evaluation.resolve(draft.layout, draft.data, {});
	return inspection.shows({
		layout: draft.layout,
		state,
		moved: inspection.controlProbes(draft.layout, draft.data).map((probe) => ({
			probe,
			states: probe.moved.map((data) => evaluation.resolve(draft.layout, data, {}).state)
		}))
	});
};

describe('inspecting a widget as a layout write sees it', () => {
	// A rule that fires on a working widget would refuse it.
	it.each(Object.entries(widgetTemplates))(
		'finds nothing wrong with the %s template',
		(_name, draft) => {
			expect(atWrite({ ...draft })).toEqual([]);
		}
	);

	// The catalog prompt shows this example to every author; a fault in it would be copied.
	it('finds nothing wrong with the record picker the catalog prompt shows', () => {
		expect(atWrite(widgetRecordPickerExample)).toEqual([]);
	});

	// Each was a false fault the evals' first version of these rules reported on a live run.
	it.each([
		['a field a button reads, which may start empty', draftForm],
		['an input on a value not known yet', notYetKnown],
		['a literal empty text as a spacer', spacerGrid]
	])('finds nothing wrong with %s', (_name, draft) => {
		expect(shows(draft).findings).toEqual([]);
	});

	// The production guide's structure with every binding resolving.
	it('finds nothing wrong with the framed topic guide as it opens', () => {
		expect(
			shows({ title: topicGuideTitle, layout: topicGuideLayout, data: topicGuideData('explore') })
				.findings
		).toEqual([]);
	});

	// Its request mode is a form: two choices a person records and nothing else reads. The
	// report says so; it refuses nothing, since a form is a right answer.
	it('reports the request form’s choices as controls nothing else reads', () => {
		expect(
			shows({
				title: topicGuideTitle,
				layout: topicGuideLayout,
				data: topicGuideData('request')
			}).findings.map(({ finding }) => finding)
		).toEqual([
			{
				kind: 'dead-control',
				element: 'arrival',
				label: 'How does the request arrive?',
				pointer: '/arrival'
			},
			{ kind: 'dead-control', element: 'plan', label: 'The team’s plan', pointer: '/plan' }
		]);
	});

	it('finds nothing wrong with a guide that reads its record by pointer', () => {
		expect(atWrite(topicGuide)).toEqual([]);
	});

	it('names the pointer a dotted `$state` path meant', () => {
		expect(atWrite(memberSyntaxGuide)).toEqual([
			{
				kind: 'member-syntax',
				element: 'purpose',
				at: 'text',
				pointer: '/derived/topic.purpose',
				intended: '/derived/topic/purpose'
			},
			{
				kind: 'member-syntax',
				element: 'steps',
				at: 'rows',
				pointer: '/derived/topic.rows',
				intended: '/derived/topic/rows'
			}
		]);
	});

	it('finds a read of a field no record has', () => {
		expect(atWrite(missingFieldGuide)).toEqual([
			{
				kind: 'unresolved',
				element: 'purpose',
				at: 'text',
				read: '$state /derived/topic/summary',
				found: { kind: 'nothing' }
			}
		]);
	});

	it('traces the reads of a choice on nothing to the null record and the choice itself', () => {
		expect(atWrite(unchosenGuide)).toEqual([
			{
				kind: 'unresolved',
				element: 'name',
				at: 'text',
				read: '$state /derived/topic/name',
				found: { kind: 'null', at: '/derived/topic' }
			},
			{
				kind: 'unresolved',
				element: 'purpose',
				at: 'text',
				read: '$state /derived/topic/purpose',
				found: { kind: 'null', at: '/derived/topic' }
			},
			{
				kind: 'unresolved',
				element: 'steps',
				at: 'rows',
				read: '$state /derived/topic/rows',
				found: { kind: 'null', at: '/derived/topic' }
			},
			{ kind: 'off-options', element: 'picker', value: '', first: 'returns' }
		]);
	});

	// The metric that reads the formula shows nothing because of it; the formula says why.
	it('finds a formula that has no value on the data being saved', () => {
		expect(atWrite(failingFormulaGuide)).toEqual([
			{ kind: 'formula', name: 'count', message: 'count needs a list, not a string' }
		]);
	});

	it('finds a column whose key no row holds', () => {
		expect(atWrite(renamedKeyGuide)).toEqual([
			{
				kind: 'missing-key',
				element: 'steps',
				table: 'read-only',
				part: 'column',
				key: 'owner',
				label: 'Owner',
				rowKeys: ['step', 'responsible']
			}
		]);
	});

	it('finds a template that prints its own unfinished read', () => {
		expect(atWrite(unclosedTemplateGuide)).toEqual([
			{
				kind: 'unclosed-template',
				element: 'purpose',
				at: 'text',
				text: 'What it is for: ${/derived/topic/purpose'
			}
		]);
	});

	it('reports Markdown in plain text', () => {
		expect(atWrite(markdownGuide)).toEqual([
			{
				kind: 'markdown',
				element: 'purpose',
				at: 'text',
				text: '**What it is for:** Take a bike back within 30 days.'
			}
		]);
	});

	it('reads a repeat over a formula’s list from the worked-out state', () => {
		expect(atWrite(repeatedStepsGuide)).toEqual([]);
	});

	it('leaves out what reads sources whose rows are not known', () => {
		const dashboard = {
			...widgetTemplates.dashboard,
			layout: {
				...widgetTemplates.dashboard.layout,
				derived: {
					...widgetTemplates.dashboard.layout.derived,
					firstTodo: 'first(@/sources/todos)'
				},
				elements: {
					...widgetTemplates.dashboard.layout.elements,
					card: {
						...widgetTemplates.dashboard.layout.elements.card,
						children: [...widgetTemplates.dashboard.layout.elements.card.children, 'next']
					},
					next: {
						type: 'Text',
						props: { text: { $state: '/derived/firstTodo/title' } },
						children: []
					}
				}
			}
		};
		expect(atWrite(dashboard)).toEqual([]);
	});
});

describe('refusing a layout write', () => {
	it('refuses structural faults and the choice rule, never a value that is nothing now', () => {
		expect(
			inspection.rejections([
				...atWrite(memberSyntaxGuide),
				...atWrite(markdownGuide),
				...atWrite(unchosenGuide),
				...atWrite(failingFormulaGuide),
				...atWrite(unclosedTemplateGuide)
			])
		).toEqual([
			{
				path: '/layout/elements/purpose/props/text',
				message:
					'`/derived/topic.purpose` finds nothing; `$state` takes a JSON pointer: `/derived/topic/purpose`'
			},
			{
				path: '/layout/elements/steps/props/rows',
				message:
					'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`'
			},
			{
				path: '/layout/elements/picker/props/value',
				message:
					'A choice shows no option while its value is none of its options, and "" is not one of them. Name an option for that value, or start the choice on one of them, such as "returns".'
			},
			{
				path: '/layout/elements/purpose/props/text',
				message:
					'The template has a `${` that never closes, so it prints the read itself: "What it is for: ${/derived/topic/purpose". Close each read with `}`.'
			}
		]);
	});
});

describe('what a widget shows', () => {
	it('lists each element in brief, with the choice and the first row', () => {
		expect(shows(topicGuide)).toEqual({
			elements: [
				{ element: 'guide', type: 'Card', shows: 'Support guide' },
				{ element: 'picker', type: 'Select', shows: 'Topic: Returns (1 of 2)' },
				{ element: 'name', type: 'Heading', shows: 'Returns' },
				{ element: 'purpose', type: 'Text', shows: 'Take a bike back within 30 days.' },
				{
					element: 'steps',
					type: 'Table',
					shows: '2 rows; first: Check the order date | Desk'
				}
			],
			findings: []
		});
	});

	it('reports a choice that changes nothing else', () => {
		expect(shows(fixedTopicGuide).findings).toEqual([
			{
				finding: { kind: 'dead-control', element: 'picker', label: 'Topic', pointer: '/focus' },
				says: 'Control "Topic" (picker) changes nothing else the widget shows when it moves.'
			}
		]);
	});
});

describe('what a widget in an ordinary state reports', () => {
	// One element repeated over many rows is one fault, not one per row.
	it('reports Markdown in a repeated text once', () => {
		expect(
			shows(starredRows).findings.filter(({ finding }) => finding.kind === 'markdown')
		).toHaveLength(1);
	});

	it('says nothing of a table that has its own empty message', () => {
		expect(shows(nothingOverdue).findings).toEqual([]);
	});

	it('reports an average that has no value on this data, and refuses nothing for it', () => {
		const state = evaluation.resolve(averageOfNothing.layout, averageOfNothing.data, {});
		const findings = inspection.findings(averageOfNothing.layout, state, 'unknown');
		expect({
			reported: shows(averageOfNothing).findings.map(({ finding }) => finding.kind),
			refused: inspection.rejections(findings)
		}).toEqual({ reported: ['formula'], refused: [] });
	});
});
