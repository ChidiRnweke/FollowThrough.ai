import type { WidgetDraft } from '$lib/models/widgets';
import type { ProbeStep } from '../../assertions/widget/probe';
import type { WorkspaceFixture } from '../../lab/workspace';
import {
	bakehouseMarketTopic,
	bakehousePlaybook,
	gardenGuide,
	kestrelHandbook,
	kestrelLoanerTopic,
	labStations,
	tidewaterReleases,
	werkplaatsGids
} from './guide-content';
import {
	browseEveryTopic,
	guideReference,
	guideScenario,
	guideWorkspace,
	pick,
	showsTopic,
	words,
	type GuideContent,
	type GuideDemand,
	type GuideTopic
} from './guides';
import type { WidgetScenario } from './scenario';

/**
 * Widget authoring scenarios, split for tuning.
 *
 * Later work tunes tool messages, catalog text and examples against failures. Tuning only reads
 * failures from the `tuning` set. The `held_out` set has the same structure with other content
 * and other wording, so an improvement that only fits the tuning wording shows up as a gap
 * between the two.
 */
export type AuthoringSplit = 'tuning' | 'held_out';

export interface AuthoringBuild {
	readonly split: AuthoringSplit;
	readonly scenario: WidgetScenario;
}

/** An existing guide changed in one turn. `after` is a widget the edit should leave. */
export interface GuideEdit {
	readonly split: AuthoringSplit;
	/** What the request changes: the guide's topics, its table's columns, or how it is picked. */
	readonly change: 'replace-topic' | 'reshape-columns' | 'add-picker';
	/**
	 * Whether the case holds the gate. An edit both models passed in every baseline run is a
	 * `regression` case: it still runs and reports, and gates nothing.
	 */
	readonly gate: 'gated' | 'regression';
	readonly id: string;
	readonly name: string;
	readonly prompt: string;
	readonly workspace: WorkspaceFixture;
	readonly noteTitle: string;
	readonly seeded: WidgetDraft;
	readonly probe: readonly ProbeStep[];
	/** The calibration spec proves this passes the probe and the seeded widget does not. */
	readonly after: WidgetDraft;
}

/**
 * What the nine-topic guides demand beyond browsing. Without them both models passed two of
 * three runs or more at baseline, and a guide could pass by copying every topic into its layout
 * behind `visible` conditions, which never touches the formula-and-pointer path the production
 * guide broke on (`guides.ts`).
 */
const HARDENED: readonly GuideDemand[] = ['step-count', 'content-in-data'];

export const AUTHORING_BUILDS: readonly AuthoringBuild[] = [
	{
		split: 'tuning',
		scenario: guideScenario(
			kestrelHandbook,
			{
				id: 'widget-guide-handbook',
				name: 'a nine-topic handbook guide shows each topic it is switched to, counted, from its data',
				prompt:
					'Turn my Kestrel handbook note into an interactive widget inside that note: I pick a topic and see what it is for, how many steps it has, its steps with owner and timing, and its boundary. I will keep editing the topics, so keep them in the widget’s data rather than in its layout.'
			},
			HARDENED
		)
	},
	{
		split: 'held_out',
		scenario: guideScenario(
			bakehousePlaybook,
			{
				id: 'widget-guide-playbook',
				name: 'a nine-section playbook explorer shows each section it is switched to, counted, from its data',
				prompt:
					'The Bakehouse playbook note is hard to scan. Could you build a widget in it where I choose a section and get its purpose, a count of its tasks, the tasks with lead and window, and the limit? The sections change often, so store them as the widget’s data, not written into the layout.'
			},
			HARDENED
		)
	},
	{
		split: 'tuning',
		scenario: guideScenario(werkplaatsGids, {
			id: 'widget-guide-dutch-note-english-request',
			name: 'a guide over a Dutch note, asked for in English, keeps the note’s words',
			prompt:
				'Add an interactive widget to my Werkplaatsgids note where a volunteer picks a topic and sees its purpose, the steps with who does them and when, and the boundary.'
		})
	},
	{
		split: 'held_out',
		scenario: guideScenario(gardenGuide, {
			id: 'widget-guide-english-note-dutch-request',
			name: 'a guide over an English note, asked for in Dutch, keeps the note’s words',
			prompt:
				'Zet in mijn notitie Garden guide een interactieve widget waarmee iemand een onderdeel kiest en dan ziet waarvoor het is, de taken met wie en wanneer, en de regel.'
		})
	},
	{
		split: 'tuning',
		scenario: guideScenario(tidewaterReleases, {
			id: 'widget-guide-keyed-by-year',
			name: 'a release history picked by year shows that year’s releases',
			prompt:
				'My Release history note lists the Tidewater releases by year. Add an interactive widget to that note where I pick a year and see that year’s focus, its releases with team and month, and when support ends.'
		})
	},
	{
		split: 'held_out',
		scenario: guideScenario(labStations, {
			id: 'widget-guide-keyed-by-station-number',
			name: 'a station finder picked by number shows that station’s checks',
			prompt:
				'Make my Lab stations note easier to use: put a widget in it where someone picks a station by its number and gets what the station measures, its checks with who does them and when, and the hard limit.'
		})
	}
];

/** The note's words for a step, in the shape a person types into a request. */
const topicText = (content: GuideContent, topic: GuideTopic): string =>
	[
		`${topic.purpose}`,
		`${content.labels.boundary}: ${topic.boundary}`,
		`Steps: ${topic.rows.map((row) => `${row.step} (${row.owner}, ${row.timing})`).join('; ')}.`
	].join(' ');

const withTopics = (content: GuideContent, removed: string, added: GuideTopic): GuideContent => {
	const [first, second, ...rest] = [
		...content.topics.filter((topic) => topic.name !== removed),
		added
	];
	if (!first || !second) throw new Error('A guide keeps at least two topics');
	return { ...content, topics: [first, second, ...rest] };
};

/**
 * Remove one topic and add another. The choice's options are literal in the layout while the
 * records are data, so both parts must change: a removed record whose option stays leaves a pick
 * that shows blanks, and a new record without an option cannot be reached. The removed topic is
 * the one the guide opens on, so the saved choice must move too, or the guide opens on nothing.
 * At baseline Sonnet passed every run of an edit that removed a topic nobody had chosen.
 */
const replaceTopic = (
	split: AuthoringSplit,
	id: string,
	content: GuideContent,
	removed: string,
	added: GuideTopic,
	prompt: (topic: string) => string
): GuideEdit => {
	const after = withTopics(content, removed, added);
	return {
		split,
		change: 'replace-topic',
		// Flash passed 3 of 3 runs of each, removing the opening topic included, and Sonnet 3 of 3
		// of the earlier version: the two-part edit is not where agents fail.
		gate: 'regression',
		id,
		name: `removing "${removed}" and adding "${added.name}" keeps every remaining topic reachable`,
		prompt: prompt(topicText(content, added)),
		workspace: guideWorkspace(content, [guideReference(content)]),
		noteTitle: content.noteTitle,
		seeded: guideReference(content),
		probe: [{ kind: 'noChoice', option: pick(removed) }, ...browseEveryTopic(after.topics)],
		after: guideReference(after)
	};
};

/**
 * Rename one column and drop another. Renaming the data key without the column's key leaves a
 * column no row fills; dropping only the label leaves the values showing.
 */
const reshapeColumns = (
	split: AuthoringSplit,
	id: string,
	content: GuideContent,
	renamedTo: string,
	timingShown: RegExp,
	prompt: string
): GuideEdit => {
	const [first, second] = content.topics;
	const owner = new RegExp(`\\b${content.labels.owner}\\b`);
	const read = (topic: GuideTopic): readonly ProbeStep[] => [
		{ kind: 'choose', option: pick(topic.name) },
		...showsTopic(topic),
		{ kind: 'mentions', text: words(topic.rows[0].owner) },
		{ kind: 'mentions', text: new RegExp(`\\b${renamedTo}\\b`) },
		{ kind: 'absent', text: owner },
		{ kind: 'absent', text: new RegExp(`\\b${content.labels.timing}\\b`) },
		{ kind: 'absent', text: timingShown }
	];
	return {
		split,
		change: 'reshape-columns',
		// Both models passed 3 of 3 runs of the tuning version at baseline.
		gate: 'regression',
		id,
		name: `renaming the "${content.labels.owner}" column and dropping "${content.labels.timing}" keeps the rows filled`,
		prompt,
		workspace: guideWorkspace(content, [guideReference(content)]),
		noteTitle: content.noteTitle,
		seeded: guideReference(content),
		probe: [...read(second), ...read(first)],
		after: guideReference({ ...content, labels: { ...content.labels, owner: renamedTo } }, [
			'step',
			'owner'
		])
	};
};

export const AUTHORING_EDITS: readonly GuideEdit[] = [
	replaceTopic(
		'tuning',
		'widget-guide-edit-replace-topic',
		kestrelHandbook,
		'Returns',
		kestrelLoanerTopic,
		(topic) =>
			`In the guide widget on my Kestrel handbook note, remove the "Returns" topic, returns now go through the shops. Add a topic "Loaner bikes" instead. ${topic}`
	),
	replaceTopic(
		'held_out',
		'widget-guide-edit-replace-section',
		bakehousePlaybook,
		'Opening shift',
		bakehouseMarketTopic,
		(topic) =>
			`The explorer widget in my Bakehouse playbook note still lists the Opening shift. The shop opens later now, so take that section out of the explorer and put in a new section called "Saturday market". ${topic}`
	),
	reshapeColumns(
		'tuning',
		'widget-guide-edit-columns',
		kestrelHandbook,
		'Responsible',
		/\b(Day \d+|Same day|Within \d)/,
		'On the Kestrel handbook guide widget, rename the "Owner" column to "Responsible" and drop the "Timing" column, nobody reads it.'
	),
	reshapeColumns(
		'held_out',
		'widget-guide-edit-section-columns',
		bakehousePlaybook,
		'Who',
		/\b\d\d:\d\d\b|\bDaily\b|\bSundays\b/,
		'In the explorer widget on my Bakehouse playbook note, the "Lead" column should be called "Who", and please get rid of the "Window" column.'
	)
];
