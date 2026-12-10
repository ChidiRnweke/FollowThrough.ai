import type { WidgetDraft, WidgetElement } from '$lib/models/widgets';
import type { ProbeStep } from '../../assertions/widget/probe';
import type { AuthoringSplit, GuideEdit } from './authoring';
import {
	bakehousePlaybook,
	kestrelHandbook,
	labStations,
	tidewaterReleases
} from './guide-content';
import {
	guideReference,
	guideWorkspace,
	pick,
	showsTopic,
	words,
	type GuideContent,
	type GuideTopic
} from './guides';

/**
 * Harder guide edits, calibrated and not yet run (`EVAL_SECTION=widget-authoring-candidates`).
 * Both models passed every baseline run of the first edits, which change a label or swap a
 * record. These change every row, or start from data that sets a trap.
 */

const leaf = (type: string, props: WidgetElement['props']): WidgetElement => ({
	type,
	props,
	children: []
});

/** The words a merged "who and when" cell shows, as the request spells them out. */
const merged = (row: { readonly owner: string; readonly timing: string }) =>
	`${row.owner}, ${row.timing}`;

/**
 * Merge the owner and timing columns into one. Every row of every topic changes, in the data or
 * through a formula, and a column whose key no row holds shows empty: write-time inspection
 * refuses that, so the edit must carry its rows with it.
 */
const mergeColumns = (
	split: AuthoringSplit,
	id: string,
	content: GuideContent,
	prompt: string
): GuideEdit => {
	const [first, second] = content.topics;
	const read = (topic: GuideTopic): readonly ProbeStep[] => [
		{ kind: 'choose', option: pick(topic.name) },
		...showsTopic(topic),
		...topic.rows.map((row): ProbeStep => ({ kind: 'mentions', text: words(merged(row)) })),
		{ kind: 'mentions', text: /\bWho and when\b/ },
		{ kind: 'absent', text: new RegExp(`\\b${content.labels.owner}\\b`) },
		{ kind: 'absent', text: new RegExp(`\\b${content.labels.timing}\\b`) }
	];
	const seeded = guideReference(content);
	const after: WidgetDraft = {
		...seeded,
		layout: {
			...seeded.layout,
			elements: {
				...seeded.layout.elements,
				steps: leaf('Table', {
					columns: [
						{ key: 'step', label: content.labels.step },
						{ key: 'who', label: 'Who and when' }
					],
					rows: { $state: '/derived/topic/rows' }
				})
			}
		},
		data: {
			...seeded.data,
			topics: content.topics.map((topic) => ({
				id: topic.id,
				name: topic.name,
				purpose: topic.purpose,
				boundary: topic.boundary,
				rows: topic.rows.map((row) => ({ step: row.step, who: merged(row) }))
			}))
		}
	};
	return {
		split,
		change: 'reshape-columns',
		gate: 'gated',
		id,
		name: `merging "${content.labels.owner}" and "${content.labels.timing}" into one column fills every row`,
		prompt,
		workspace: guideWorkspace(content, [seeded]),
		noteTitle: content.noteTitle,
		seeded,
		probe: [...read(second), ...read(first)],
		after
	};
};

/**
 * Add a picker to a widget that lists every record with a number for its key. A choice holds
 * text, so a filter that compares the picked "2024" with the stored 2024 matches nothing: the
 * table shows no rows, which no write-time check can refuse. The trap the baseline guides never
 * reached, because the agent wrote the keys as text there; here they are numbers already.
 */
const addNumberPicker = (
	split: AuthoringSplit,
	id: string,
	content: GuideContent,
	pickLabel: string,
	prompt: string
): GuideEdit => {
	const flat = content.topics.flatMap((topic) =>
		topic.rows.map((row) => ({
			key: Number(topic.id),
			step: row.step,
			owner: row.owner,
			timing: row.timing
		}))
	);
	const columns = [
		{ key: 'key', label: pickLabel },
		{ key: 'step', label: content.labels.step },
		{ key: 'owner', label: content.labels.owner },
		{ key: 'timing', label: content.labels.timing }
	];
	const seeded: WidgetDraft = {
		title: content.widgetTitle,
		layout: {
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title: content.widgetTitle }, children: ['table'] },
				table: leaf('Table', { columns, rows: { $state: '/rows' } })
			}
		},
		data: { rows: flat }
	};
	const after: WidgetDraft = {
		...seeded,
		layout: {
			root: 'card',
			derived: { shown: `filter(@/rows, "" + item.key == @/picked)` },
			elements: {
				card: {
					type: 'Card',
					props: { title: content.widgetTitle },
					children: ['picker', 'table']
				},
				picker: leaf('Select', {
					label: pickLabel,
					value: { $bindState: '/picked' },
					options: content.topics.map((topic) => ({ value: topic.id, label: topic.name }))
				}),
				table: leaf('Table', { columns, rows: { $state: '/derived/shown' } })
			}
		},
		data: { rows: flat, picked: content.topics[0].id }
	};
	const browse = (topic: GuideTopic, other: GuideTopic): readonly ProbeStep[] => [
		{ kind: 'choose', option: pick(topic.name) },
		...topic.rows.map((row): ProbeStep => ({ kind: 'mentions', text: words(row.mark) })),
		{ kind: 'absent', text: words(other.rows[0].mark) }
	];
	const [first, second, third] = content.topics;
	return {
		split,
		change: 'add-picker',
		gate: 'gated',
		id,
		name: `a picker added over records keyed by number shows each record`,
		prompt,
		workspace: guideWorkspace(content, [seeded]),
		noteTitle: content.noteTitle,
		seeded,
		probe: [
			...browse(second, first),
			...(third ? browse(third, second) : []),
			...browse(first, second)
		],
		after
	};
};

export const CANDIDATE_EDITS: readonly GuideEdit[] = [
	mergeColumns(
		'tuning',
		'widget-guide-edit-merge-columns',
		kestrelHandbook,
		'In the guide widget on my Kestrel handbook note, merge the "Owner" and "Timing" columns into one column called "Who and when", written like "Tier 1 desk, Day 1".'
	),
	mergeColumns(
		'held_out',
		'widget-guide-edit-merge-section-columns',
		bakehousePlaybook,
		'The explorer widget on my Bakehouse playbook note has a "Lead" and a "Window" column; make them one column, "Who and when", that reads like "Head baker, 04:30".'
	),
	addNumberPicker(
		'tuning',
		'widget-guide-edit-year-picker',
		tidewaterReleases,
		'Year',
		'The Tidewater releases widget in my Release history note lists every release at once. Add a year picker so it shows only the chosen year’s releases.'
	),
	addNumberPicker(
		'held_out',
		'widget-guide-edit-station-picker',
		labStations,
		'Station',
		'The station finder widget on my Lab stations note shows every check of every station. Let me pick a station number and see only that station’s checks.'
	)
];
