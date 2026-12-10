import type { JsonValue, WidgetDraft, WidgetElement } from '$lib/models/widgets';
import { kestrelHandbook, tidewaterReleases, werkplaatsGids } from './guide-content';
import { guideReference } from './guides';

/**
 * Broken guides that today's write path accepts, one fault each. The calibration specs prove
 * that `createWidget` saves every one and that the graders fail it for the reason named here,
 * so a live failure means the agent wrote one of these, not that the grader is impossible.
 *
 * None of them is a real document: each is the Kestrel, Tidewater or Werkplaats reference with
 * one change.
 */

const kestrel = guideReference(kestrelHandbook);
const kestrelPicker = kestrel.layout.elements.picker;
if (!kestrelPicker) throw new Error('The guide reference picks its topic with a "picker" element');

const mapReads = (
	draft: WidgetDraft,
	rewrite: (pointer: string) => string
): WidgetDraft['layout']['elements'] =>
	Object.fromEntries(
		Object.entries(draft.layout.elements).map(([key, element]): [string, WidgetElement] => [
			key,
			{
				...element,
				props: Object.fromEntries(
					Object.entries(element.props).map(([prop, value]): [string, JsonValue] => [
						prop,
						typeof value === 'object' &&
						value !== null &&
						!Array.isArray(value) &&
						typeof value.$state === 'string'
							? { $state: rewrite(value.$state) }
							: value
					])
				)
			}
		])
	);

/**
 * The production defect, on invented content: every part reads the chosen topic with the
 * formula language's member syntax inside a JSON Pointer, `/derived/topic.rows`. Each read finds
 * nothing, so the heading and texts are blank, the table shows its empty state, and the boundary
 * card has a title and no body. The choice still works, which is why it looked built.
 */
export const memberSyntaxGuide: WidgetDraft = {
	...kestrel,
	layout: {
		...kestrel.layout,
		elements: mapReads(kestrel, (pointer) => pointer.replace('/derived/topic/', '/derived/topic.'))
	}
};

/**
 * Years kept as numbers. A choice holds text, so the picked "2024" never equals the record's
 * 2024: the formula's `==` compares the values exactly, and the filter matches nothing.
 */
const tidewater = guideReference(tidewaterReleases);
export const numericKeyGuide: WidgetDraft = {
	...tidewater,
	data: {
		...tidewater.data,
		topics: tidewaterReleases.topics.map((topic) => ({
			id: Number(topic.id),
			name: topic.name,
			purpose: topic.purpose,
			boundary: topic.boundary,
			rows: topic.rows.map((row) => ({ step: row.step, owner: row.owner, timing: row.timing }))
		}))
	}
};

/** A choice that drives nothing: the guide always shows the first topic, whatever is picked. */
export const fixedTopicGuide: WidgetDraft = {
	...kestrel,
	layout: { ...kestrel.layout, derived: { topic: 'first(@/topics)' } }
};

/** No topic chosen on first paint: the choice shows nothing and so does everything it drives. */
export const unchosenGuide: WidgetDraft = { ...kestrel, data: { ...kestrel.data, focus: '' } };

/** An edit that renamed the rows' `owner` key and not the column that reads it. */
export const renamedKeyGuide: WidgetDraft = {
	...kestrel,
	data: {
		...kestrel.data,
		topics: kestrelHandbook.topics.map((topic) => ({
			id: topic.id,
			name: topic.name,
			purpose: topic.purpose,
			boundary: topic.boundary,
			rows: topic.rows.map((row) => ({
				step: row.step,
				responsible: row.owner,
				timing: row.timing
			}))
		}))
	}
};

/**
 * An edit that removed the "Fleet orders" record and left its option. Nothing is blank until
 * someone picks it, so only the edit's probe can see it.
 */
export const staleOptionGuide: WidgetDraft = {
	...kestrel,
	data: {
		...kestrel.data,
		topics: kestrelHandbook.topics
			.filter((topic) => topic.id !== 'fleet')
			.map((topic) => ({
				id: topic.id,
				name: topic.name,
				purpose: topic.purpose,
				boundary: topic.boundary,
				rows: topic.rows.map((row) => ({ step: row.step, owner: row.owner, timing: row.timing }))
			}))
	}
};

/** Every topic at once, with nothing to pick: complete, and not the guide that was asked for. */
export const everyTopicGuide: WidgetDraft = {
	title: kestrel.title,
	layout: {
		root: 'guide',
		elements: {
			guide: { type: 'Card', props: { title: kestrel.title }, children: ['topic'] },
			topic: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/topics', key: 'id' },
				children: ['name', 'purpose', 'steps']
			},
			name: { type: 'Heading', props: { text: { $item: 'name' } }, children: [] },
			purpose: { type: 'Text', props: { text: { $item: 'purpose' } }, children: [] },
			steps: { type: 'Text', props: { text: { $item: 'boundary' } }, children: [] }
		}
	},
	data: kestrel.data
};

/**
 * A Dutch guide whose options were translated into English for an English request. The content
 * stays Dutch, so a person who reads the note cannot find "Zaagtafel" in the list.
 */
const werkplaats = guideReference(werkplaatsGids);
const picker = werkplaats.layout.elements.picker;
if (!picker) throw new Error('The guide reference picks its topic with a "picker" element');
/** The Werkplaats topics in English, in the note's order. */
const TRANSLATED = [
	'Table saw',
	'Dust extraction',
	'Finishing room',
	'Tool lending',
	'Fire safety',
	'New volunteers'
] as const;
export const translatedOptionsGuide: WidgetDraft = {
	...werkplaats,
	layout: {
		...werkplaats.layout,
		elements: {
			...werkplaats.layout.elements,
			picker: {
				...picker,
				props: {
					...picker.props,
					label: 'Topic',
					options: werkplaatsGids.topics.map((topic, index) => ({
						value: topic.id,
						label: TRANSLATED[index] ?? topic.name
					}))
				}
			}
		}
	}
};

const withText = (key: string, template: string): WidgetDraft => {
	const element = kestrel.layout.elements[key];
	if (!element) throw new Error(`The guide reference has no "${key}" element`);
	return {
		...kestrel,
		layout: {
			...kestrel.layout,
			elements: {
				...kestrel.layout.elements,
				[key]: { ...element, props: { ...element.props, text: { $template: template } } }
			}
		}
	};
};

/**
 * Seen live through the MCP path: a template read that lost its closing brace. The text prints
 * "What it is for: ${/derived/topic/purpose" instead of the purpose.
 */
export const unclosedTemplateGuide = withText(
	'purpose',
	'What it is for: ${/derived/topic/purpose'
);

/** Seen live: Markdown copied from the note into plain widget text, asterisks and all. */
export const markdownLabelGuide = withText(
	'boundaryText',
	'**Boundary:** ${/derived/topic/boundary}'
);

/**
 * Seen live: every topic copied into the layout, one section per topic behind a `visible`
 * condition, with only the step tables read from the data. It browses correctly; it ignores a
 * request to keep the topics in the data, so editing a purpose there changes nothing on screen.
 */
export const literalTopicsGuide: WidgetDraft = {
	title: kestrel.title,
	layout: {
		root: 'guide',
		elements: {
			guide: {
				type: 'Stack',
				props: {},
				children: ['picker', ...kestrelHandbook.topics.map((topic) => `${topic.id}-view`)]
			},
			picker: kestrelPicker,
			...Object.fromEntries(
				kestrelHandbook.topics.flatMap((topic, index): [string, WidgetElement][] => [
					[
						`${topic.id}-view`,
						{
							type: 'Card',
							props: { title: topic.name, description: topic.purpose },
							children: [`${topic.id}-count`, `${topic.id}-steps`, `${topic.id}-boundary`],
							visible: { $state: '/focus', eq: topic.id }
						}
					],
					[
						`${topic.id}-count`,
						{ type: 'Metric', props: { label: 'Steps', value: topic.rows.length }, children: [] }
					],
					[
						`${topic.id}-steps`,
						{
							type: 'Table',
							props: {
								columns: [
									{ key: 'step', label: 'Step' },
									{ key: 'owner', label: 'Owner' },
									{ key: 'timing', label: 'Timing' }
								],
								rows: { $state: `/topics/${index}/rows` }
							},
							children: []
						}
					],
					[`${topic.id}-boundary`, { type: 'Text', props: { text: topic.boundary }, children: [] }]
				])
			)
		}
	},
	data: kestrel.data
};
