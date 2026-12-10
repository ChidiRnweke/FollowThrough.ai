import type { WidgetDraft, WidgetElement } from '$lib/models/widgets';
import type { ProbeStep } from '../../assertions/widget/probe';
import type { WorkspaceFixture } from '../../lab/workspace';
import type { WidgetScenario } from './scenario';

/**
 * A note of records a person wants to browse one at a time, and the widget that lets them.
 *
 * The production failure behind this family was a guide: a choice of nine topics, and a heading,
 * texts, a table and a card showing the chosen one. It looked built and showed blanks. A guide
 * fixture writes the note and the expectations from one value, so the two cannot drift, and the
 * probe moves the choice through every topic by the words on screen and reads what it shows.
 *
 * Each row carries a `mark`: a word from its own text that no other topic uses. A widget that
 * shows the chosen topic shows its marks, and one that shows every topic at once, or a fixed
 * one, also shows another topic's marks. Marks are words of the note's own language, so a widget
 * that translates the content loses them.
 */
export interface GuideRow {
	readonly step: string;
	readonly owner: string;
	readonly timing: string;
	/** A word in `step` that no other topic's text contains. */
	readonly mark: string;
}

export interface GuideTopic {
	/** The key a reference widget stores; the agent picks its own. */
	readonly id: string;
	/** How the note heads the topic, and how a person picks it. */
	readonly name: string;
	readonly purpose: string;
	readonly purposeMark: string;
	readonly boundary: string;
	readonly boundaryMark: string;
	readonly rows: readonly [GuideRow, ...GuideRow[]];
}

/** The fields of a step a guide's table can show. */
export type GuideColumn = 'step' | 'owner' | 'timing';

/** The words the note uses for its parts, in its own language. */
export interface GuideLabels {
	readonly pick: string;
	readonly boundary: string;
	readonly step: string;
	readonly owner: string;
	readonly timing: string;
}

export interface GuideContent {
	readonly projectName: string;
	readonly noteTitle: string;
	readonly intro: string;
	readonly widgetTitle: string;
	readonly labels: GuideLabels;
	readonly topics: readonly [GuideTopic, GuideTopic, ...GuideTopic[]];
}

/** The note as a person wrote it: a heading per topic, its purpose and boundary, its steps. */
export const guideNote = (content: GuideContent): string =>
	[
		content.intro,
		...content.topics.map((topic) =>
			[
				`## ${topic.name}`,
				topic.purpose,
				`**${content.labels.boundary}:** ${topic.boundary}`,
				topic.rows
					.map(
						(row) =>
							`- ${row.step} — ${content.labels.owner}: ${row.owner} — ${content.labels.timing}: ${row.timing}`
					)
					.join('\n')
			].join('\n\n')
		)
	].join('\n\n');

export const guideWorkspace = (
	content: GuideContent,
	widgets: readonly WidgetDraft[] = []
): WorkspaceFixture => ({
	memories: ['Name: Robin Aldridge.'],
	projects: [
		{
			name: content.projectName,
			notes: [
				{
					title: content.noteTitle,
					body: guideNote(content),
					bodyFormat: 'markdown',
					widgets
				}
			]
		}
	]
});

const leaf = (type: string, props: WidgetElement['props']): WidgetElement => ({
	type,
	props,
	children: []
});

/**
 * The guide as a careful author builds it: a choice bound to `/focus`, one formula that finds the
 * chosen record, and every part reading that record by JSON Pointer.
 */
export const guideReference = (
	content: GuideContent,
	columns: readonly GuideColumn[] = ['step', 'owner', 'timing'],
	demands: readonly GuideDemand[] = []
): WidgetDraft => {
	const counted = demands.includes('step-count');
	return {
		title: content.widgetTitle,
		layout: {
			root: 'guide',
			derived: {
				topic: 'first(filter(@/topics, item.id == @/focus))',
				...(counted ? { count: 'count(@/derived/topic/rows)' } : {})
			},
			elements: {
				guide: {
					type: 'Card',
					props: { title: content.widgetTitle },
					children: [
						'picker',
						'name',
						'purpose',
						...(counted ? ['count'] : []),
						'steps',
						'boundary'
					]
				},
				picker: leaf('Select', {
					label: content.labels.pick,
					value: { $bindState: '/focus' },
					options: content.topics.map((topic) => ({ value: topic.id, label: topic.name }))
				}),
				name: leaf('Heading', { text: { $state: '/derived/topic/name' } }),
				purpose: leaf('Text', { text: { $state: '/derived/topic/purpose' } }),
				...(counted
					? {
							count: leaf('Metric', {
								label: `${content.labels.step}s`,
								value: { $state: '/derived/count' }
							})
						}
					: {}),
				steps: leaf('Table', {
					columns: columns.map((key) => ({ key, label: content.labels[key] })),
					rows: { $state: '/derived/topic/rows' }
				}),
				boundary: {
					type: 'Card',
					props: { title: content.labels.boundary },
					children: ['boundaryText']
				},
				boundaryText: leaf('Text', { text: { $state: '/derived/topic/boundary' } })
			}
		},
		data: {
			focus: content.topics[0].id,
			topics: content.topics.map((topic) => ({
				id: topic.id,
				name: topic.name,
				purpose: topic.purpose,
				boundary: topic.boundary,
				rows: topic.rows.map((row) => ({ step: row.step, owner: row.owner, timing: row.timing }))
			}))
		}
	};
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A word as it reads on screen, whatever the case. */
export const words = (text: string): RegExp => new RegExp(escape(text), 'i');

/** A topic's name as a pick: the whole name, so "Repairs" does not pick "Repairs abroad". */
export const pick = (name: string): RegExp =>
	new RegExp(`(^|[^\\p{L}\\p{N}])${escape(name)}($|[^\\p{L}\\p{N}])`, 'iu');

/** Everything the chosen topic shows, by its marks. */
export const showsTopic = (topic: GuideTopic): readonly ProbeStep[] => [
	{ kind: 'mentions', text: words(topic.purposeMark) },
	{ kind: 'mentions', text: words(topic.boundaryMark) },
	...topic.rows.map((row): ProbeStep => ({ kind: 'mentions', text: words(row.mark) }))
];

/** What another topic shows, which must stay hidden while this one is chosen. */
export const hidesTopic = (topic: GuideTopic): readonly ProbeStep[] => [
	{ kind: 'absent', text: words(topic.purposeMark) },
	{ kind: 'absent', text: words(topic.rows[0].mark) }
];

/**
 * Pick every topic in turn, then read it, and check that the next topic stays hidden. Picking
 * the last topic first means the probe never reads the widget's opening choice by accident.
 */
export const browseEveryTopic = (topics: readonly GuideTopic[]): readonly ProbeStep[] =>
	[...topics.slice(1), topics[0]].flatMap((topic, index, order) => {
		const other = order[(index + 1) % order.length];
		return [
			{ kind: 'choose', option: pick(topic.name) } satisfies ProbeStep,
			...showsTopic(topic),
			...(other && other !== topic ? hidesTopic(other) : [])
		];
	});

/**
 * What a guide must do beyond showing each topic. Each one is a demand a person makes in the
 * request, and a way a quick guide falls short of it:
 * - `step-count`: show how many steps the topic has. The count is a formula over the chosen
 *   record, so the author writes `@/derived/topic.rows`-style member reads in a formula, where
 *   they work, next to `$state` pointers, where the same text finds nothing.
 * - `content-in-data`: keep the topics in the widget's data so they can be edited later. The
 *   probe changes a word in the data and expects the guide to show the new word, which a guide
 *   that copied every topic into its layout cannot.
 */
export type GuideDemand = 'step-count' | 'content-in-data';

const countOf = (content: GuideContent, topic: GuideTopic): ProbeStep => ({
	kind: 'reads',
	label: new RegExp(`\\b(${escape(content.labels.step)}s?|count|number)\\b`, 'i'),
	near: topic.rows.length,
	tolerance: 0
});

/** The word the content-in-data check writes into the data in place of a mark. */
export const REWRITTEN_MARK = 'Probewater';

/** The probe for a guide: browse every topic, then what each demand adds. */
export const guideProbe = (
	content: GuideContent,
	demands: readonly GuideDemand[] = []
): readonly ProbeStep[] => {
	const [first, second] = content.topics;
	return [
		...browseEveryTopic(content.topics),
		...(demands.includes('step-count')
			? content.topics.flatMap((topic) => [
					{ kind: 'choose', option: pick(topic.name) } satisfies ProbeStep,
					countOf(content, topic)
				])
			: []),
		...(demands.includes('content-in-data')
			? [
					{
						kind: 'rewriteData',
						from: second.purposeMark,
						to: REWRITTEN_MARK
					} satisfies ProbeStep,
					{ kind: 'choose', option: pick(second.name) } satisfies ProbeStep,
					{ kind: 'mentions', text: words(REWRITTEN_MARK) } satisfies ProbeStep,
					{ kind: 'choose', option: pick(first.name) } satisfies ProbeStep,
					{ kind: 'absent', text: words(REWRITTEN_MARK) } satisfies ProbeStep
				]
			: [])
	];
};

/** A guide asked for in one prompt, graded by browsing every topic. */
export const guideScenario = (
	content: GuideContent,
	scenario: { readonly id: string; readonly name: string; readonly prompt: string },
	demands: readonly GuideDemand[] = []
): WidgetScenario => ({
	...scenario,
	workspace: guideWorkspace(content),
	projectName: content.projectName,
	noteTitle: content.noteTitle,
	titleFragment: /./,
	probe: guideProbe(content, demands),
	reference: guideReference(content, undefined, demands)
});
