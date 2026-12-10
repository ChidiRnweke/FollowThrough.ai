import { widgetTemplates, type WidgetDraft, type WidgetElement } from '$lib/models/widgets';

/**
 * Widgets in states that are ordinary and correct: a value that is nothing right now, an
 * optional field missing on some records, an empty list, a field still to be typed, a flag not
 * set yet. Write-time inspection must save them and the view must draw them as they are (ADR
 * 0043). Each mirrors a shape seen in a review or in stored widgets; the content is invented.
 */
const leaf = (type: string, props: WidgetElement['props']): WidgetElement => ({
	type,
	props,
	children: []
});

const card = (title: string, children: readonly string[]): WidgetElement => ({
	type: 'Card',
	props: { title },
	children: [...children]
});

/** Todos whose priority and due date are not set, read through the workspace source. */
export const todoDashboard: WidgetDraft = {
	title: 'Todos',
	layout: {
		root: 'card',
		sources: { todos: { kind: 'todos' } },
		elements: {
			card: card('Todos', ['list']),
			list: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/sources/todos', key: 'id' },
				children: ['title', 'priority', 'due']
			},
			title: leaf('Text', { text: { $item: 'title' } }),
			priority: leaf('Badge', { text: { $item: 'priority' } }),
			due: leaf('Text', { text: { $template: 'Due ${dueDate}' } })
		}
	},
	data: {}
};

/** A list whose second item has no note: an optional field. */
export const optionalNotes: WidgetDraft = {
	title: 'Notes',
	layout: {
		root: 'card',
		elements: {
			card: card('Notes', ['items']),
			items: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/items', key: 'id' },
				children: ['note']
			},
			note: leaf('Text', { text: { $item: 'note' } })
		}
	},
	data: {
		items: [{ id: 'a', note: 'hello' }, { id: 'b' }]
	}
};

/** The checklist template whose title was cleared. */
export const untitledChecklist: WidgetDraft = {
	...widgetTemplates.checklist,
	data: { ...widgetTemplates.checklist.data, title: null }
};

/** A number and a choice bound to keys the data does not hold yet. */
export const unsetInputs: WidgetDraft = {
	title: 'Order',
	layout: {
		root: 'card',
		elements: {
			card: card('Order', ['quantity', 'size']),
			quantity: leaf('NumberInput', { label: 'Quantity', value: { $bindState: '/quantity' } }),
			size: leaf('Select', {
				label: 'Size',
				value: { $bindState: '/size' },
				options: [
					{ value: 's', label: 'Small' },
					{ value: 'l', label: 'Large' }
				]
			})
		}
	},
	data: {}
};

/** The number field alone: a create that must be saved. */
export const unsetNumber: WidgetDraft = {
	title: 'Quantity',
	layout: {
		root: 'card',
		elements: {
			card: card('Quantity', ['quantity']),
			quantity: leaf('NumberInput', { label: 'Quantity', value: { $bindState: '/quantity' } })
		}
	},
	data: {}
};

/** A callout shown until a button sets a flag the data does not hold yet. */
export const dismissibleCallout: WidgetDraft = {
	title: 'Notice',
	layout: {
		root: 'card',
		elements: {
			card: card('Notice', ['notice', 'dismiss']),
			notice: {
				...leaf('Callout', { text: 'The office is closed on Friday.' }),
				visible: { $state: '/dismissed', not: true }
			},
			dismiss: {
				...leaf('Button', { label: 'Got it' }),
				on: { press: { action: 'setState', params: { statePath: '/dismissed', value: true } } }
			}
		}
	},
	data: {}
};

/** A search that finds nobody while a name is still being typed. */
export const livePicker: WidgetDraft = {
	title: 'People',
	layout: {
		root: 'card',
		derived: { match: 'first(filter(@/people, item.name == @/query))' },
		elements: {
			card: card('People', ['query', 'email']),
			query: leaf('TextInput', { label: 'Name', value: { $bindState: '/query' } }),
			email: leaf('Text', { text: { $state: '/derived/match/email' } })
		}
	},
	data: {
		query: 'An',
		people: [{ name: 'Ann', email: 'ann@example.test' }]
	}
};

/** A score not given yet. */
export const unscoredMetric: WidgetDraft = {
	title: 'Score',
	layout: {
		root: 'card',
		elements: {
			card: card('Score', ['score']),
			score: leaf('Metric', { label: 'Score', value: { $state: '/score' } })
		}
	},
	data: { score: null }
};

/** An editable table whose score column is still to be filled. */
export const unfilledColumn: WidgetDraft = {
	title: 'Scores',
	layout: {
		root: 'card',
		elements: {
			card: card('Scores', ['table']),
			table: leaf('DataTable', {
				rows: { $bindState: '/rows' },
				columns: [
					{ key: 'name', label: 'Name', kind: 'text' },
					{ key: 'score', label: 'Score', kind: 'number' }
				],
				addLabel: 'Add a person'
			})
		}
	},
	data: { rows: [{ name: 'Ann' }, { name: 'Bob' }] }
};

/** Items whose owner is a record: the item read names a nested field. */
export const nestedOwners: WidgetDraft = {
	title: 'Owners',
	layout: {
		root: 'card',
		elements: {
			card: card('Owners', ['items']),
			items: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/items', key: 'id' },
				children: ['owner']
			},
			owner: leaf('Text', { text: { $item: 'owner/name' } })
		}
	},
	data: { items: [{ id: 'a', owner: { name: 'Ann' } }] }
};

/** An average over no scores yet: the formula has no value on this data. */
export const averageOfNothing: WidgetDraft = {
	title: 'Average',
	layout: {
		root: 'card',
		derived: { average: 'avg(map(@/scores, item.score))' },
		elements: {
			card: card('Average', ['average']),
			average: leaf('Metric', { label: 'Average', value: { $state: '/derived/average' } })
		}
	},
	data: { scores: [] }
};

/** A repeat over a source the layout does not declare: `todoz` where only `todos` exists. */
export const misnamedSource: WidgetDraft = {
	title: 'Todos',
	layout: {
		root: 'card',
		sources: { todos: { kind: 'todos' } },
		elements: {
			card: card('Todos', ['list']),
			list: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/sources/todoz', key: 'id' },
				children: ['title']
			},
			title: leaf('Text', { text: { $item: 'title' } })
		}
	},
	data: {}
};

/** 140 rows whose text holds asterisks, repeated through one Text element. */
export const starredRows: WidgetDraft = {
	title: 'Rows',
	layout: {
		root: 'card',
		elements: {
			card: card('Rows', ['rows']),
			rows: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/rows', key: 'id' },
				children: ['row']
			},
			row: leaf('Text', { text: { $item: 'text' } })
		}
	},
	data: {
		rows: Array.from({ length: 140 }, (_, index) => ({
			id: `r${index}`,
			text: `**Row ${index}** is starred`
		}))
	}
};

/** A decision matrix whose options were all removed: the leader is no one. */
export const emptiedMatrix: WidgetDraft = {
	title: 'Decision',
	layout: {
		root: 'card',
		derived: {
			best: 'max(0, max(map(@/rows, item.score)))',
			leader: 'first(filter(@/rows, item.score == @/derived/best)).option'
		},
		elements: {
			card: card('Decision', ['table', 'leader']),
			table: leaf('DataTable', {
				rows: { $bindState: '/rows' },
				columns: [
					{ key: 'option', label: 'Option', kind: 'text' },
					{ key: 'score', label: 'Score', kind: 'number' }
				],
				addLabel: 'Add an option'
			}),
			leader: leaf('Metric', { label: 'Leading option', value: { $state: '/derived/leader' } })
		}
	},
	data: { rows: [] }
};

/** A planner whose hours field was cleared while a person types a new number. */
export const clearedPlanner: WidgetDraft = {
	title: 'Planner',
	layout: {
		root: 'card',
		derived: {
			done: 'round(@/hours / 40 * 100)',
			weeks: 'series(1, 4, { week: i, hours: @/hours * i })'
		},
		elements: {
			card: card('Planner', ['hours', 'progress', 'done', 'chart']),
			hours: leaf('NumberInput', { label: 'Hours a week', value: { $bindState: '/hours' } }),
			progress: leaf('Progress', { label: 'Done', value: { $state: '/derived/done' }, max: 100 }),
			done: leaf('Metric', { label: 'Done (%)', value: { $state: '/derived/done' } }),
			chart: leaf('LineChart', {
				rows: { $state: '/derived/weeks' },
				x: 'week',
				series: [{ key: 'hours', label: 'Hours' }]
			})
		}
	},
	data: { hours: null }
};

/** A read-only table with its own empty message and no rows. */
export const nothingOverdue: WidgetDraft = {
	title: 'Overdue',
	layout: {
		root: 'card',
		elements: {
			card: card('Overdue', ['table']),
			table: leaf('Table', {
				columns: [{ key: 'title', label: 'Todo' }],
				rows: { $state: '/overdue' },
				empty: 'Nothing is overdue.'
			})
		}
	},
	data: { overdue: [] }
};
