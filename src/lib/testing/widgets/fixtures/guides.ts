import type { JsonValue, WidgetDraft, WidgetElement } from '$lib/models/widgets';

/**
 * A small topic guide, as an agent builds one over a note: a choice bound to `/focus`, one
 * formula that finds the chosen record, and parts that read that record by JSON Pointer. The
 * variants below each carry one fault that the write path saved before write-time inspection
 * (ADR 0043), modelled on a production guide; the content is invented.
 */
const leaf = (type: string, props: WidgetElement['props']): WidgetElement => ({
	type,
	props,
	children: []
});

const topics = [
	{
		id: 'returns',
		name: 'Returns',
		purpose: 'Take a bike back within 30 days.',
		rows: [
			{ step: 'Check the order date', owner: 'Desk' },
			{ step: 'Send a prepaid label', owner: 'Desk' }
		]
	},
	{
		id: 'repairs',
		name: 'Repairs',
		purpose: 'Fix a bike under warranty.',
		rows: [{ step: 'Book a workshop slot', owner: 'Workshop' }]
	}
];

export const topicGuide: WidgetDraft = {
	title: 'Support guide',
	layout: {
		root: 'guide',
		derived: { topic: 'first(filter(@/topics, item.id == @/focus))' },
		elements: {
			guide: {
				type: 'Card',
				props: { title: 'Support guide' },
				children: ['picker', 'name', 'purpose', 'steps']
			},
			picker: leaf('Select', {
				label: 'Topic',
				value: { $bindState: '/focus' },
				options: topics.map((topic) => ({ value: topic.id, label: topic.name }))
			}),
			name: leaf('Heading', { text: { $state: '/derived/topic/name' } }),
			purpose: leaf('Text', { text: { $state: '/derived/topic/purpose' } }),
			steps: leaf('Table', {
				columns: [
					{ key: 'step', label: 'Step' },
					{ key: 'owner', label: 'Owner' }
				],
				rows: { $state: '/derived/topic/rows' }
			})
		}
	},
	data: { focus: 'returns', topics }
};

const withElement = (draft: WidgetDraft, key: string, element: WidgetElement): WidgetDraft => ({
	...draft,
	layout: { ...draft.layout, elements: { ...draft.layout.elements, [key]: element } }
});

const withProp = (draft: WidgetDraft, key: string, prop: string, value: JsonValue): WidgetDraft => {
	const element = draft.layout.elements[key];
	if (!element) throw new Error(`The guide has no "${key}" element`);
	return withElement(draft, key, { ...element, props: { ...element.props, [prop]: value } });
};

/** The production fault: the formula language's `.field` inside a `$state` pointer. */
export const memberSyntaxGuide: WidgetDraft = withProp(
	withProp(topicGuide, 'purpose', 'text', { $state: '/derived/topic.purpose' }),
	'steps',
	'rows',
	{ $state: '/derived/topic.rows' }
);

/** A read of a field no record has. */
export const missingFieldGuide: WidgetDraft = withProp(topicGuide, 'purpose', 'text', {
	$state: '/derived/topic/summary'
});

/** The choice starts on nothing, so the formula finds no record and the parts read `null`. */
export const unchosenGuide: WidgetDraft = {
	...topicGuide,
	data: { ...topicGuide.data, focus: '' }
};

/** A formula that fails on the saved data: `count` of a field that is not a list. */
export const failingFormulaGuide: WidgetDraft = {
	...topicGuide,
	layout: {
		...topicGuide.layout,
		derived: { ...topicGuide.layout.derived, count: 'count(@/derived/topic.purpose)' },
		elements: {
			...topicGuide.layout.elements,
			guide: {
				type: 'Card',
				props: { title: 'Support guide' },
				children: ['picker', 'name', 'purpose', 'count', 'steps']
			},
			count: leaf('Metric', { label: 'Steps', value: { $state: '/derived/count' } })
		}
	}
};

/** A column whose key no row holds, as after renaming the rows' `owner` field. */
export const renamedKeyGuide: WidgetDraft = {
	...topicGuide,
	data: {
		...topicGuide.data,
		topics: topics.map((topic) => ({
			...topic,
			rows: topic.rows.map((row) => ({ step: row.step, responsible: row.owner }))
		}))
	}
};

/** A template read that lost its closing brace. */
export const unclosedTemplateGuide: WidgetDraft = withProp(topicGuide, 'purpose', 'text', {
	$template: 'What it is for: ${/derived/topic/purpose'
});

/** Markdown in plain text: saved, and reported. */
export const markdownGuide: WidgetDraft = withProp(topicGuide, 'purpose', 'text', {
	$template: '**What it is for:** ${/derived/topic/purpose}'
});

/** A choice nothing reads: the guide always shows the first topic. */
export const fixedTopicGuide: WidgetDraft = {
	...topicGuide,
	layout: { ...topicGuide.layout, derived: { topic: 'first(@/topics)' } }
};

/** The steps as a repeat over a formula's list, which the write path refused before. */
export const repeatedStepsGuide: WidgetDraft = {
	...topicGuide,
	layout: {
		...topicGuide.layout,
		derived: { ...topicGuide.layout.derived, steps: '@/derived/topic.rows' },
		elements: {
			...topicGuide.layout.elements,
			steps: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/derived/steps' },
				children: ['step']
			},
			step: leaf('Text', { text: { $item: 'step' } })
		}
	}
};

/**
 * Topics picked with one button per record, each setting `/focus` to its record's id. In
 * json-render an `$item` in an action's params is the item's path, so as written the button set
 * the path, and nothing was picked.
 */
const { picker: _picker, ...pickerless } = topicGuide.layout.elements;
export const topicButtonsGuide: WidgetDraft = {
	...topicGuide,
	layout: {
		...topicGuide.layout,
		elements: {
			...pickerless,
			guide: {
				type: 'Card',
				props: { title: 'Support guide' },
				children: ['buttons', 'name', 'purpose', 'steps']
			},
			buttons: {
				type: 'Stack',
				props: { direction: 'horizontal' },
				repeat: { statePath: '/topics', key: 'id' },
				children: ['pick']
			},
			pick: {
				type: 'Button',
				props: { label: { $item: 'name' } },
				on: {
					press: {
						action: 'setState',
						params: { statePath: '/focus', value: { $item: 'id' } }
					}
				},
				children: []
			}
		}
	}
};
