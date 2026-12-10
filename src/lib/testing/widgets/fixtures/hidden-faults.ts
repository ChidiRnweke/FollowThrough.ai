import type { WidgetDraft, WidgetElement } from '$lib/models/widgets';

/**
 * Structural faults in parts a person does not see yet: a part hidden behind a flag, a part
 * inside a repeat over an empty list or over sources whose rows are not known at write time.
 * Each fault holds whatever the data becomes, so write-time inspection must find it although the
 * part is not drawn (ADR 0043). The content is invented.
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

/** A callout guarded by `/derived/hasOverdue` when only `overdue` is a formula. */
export const undeclaredFlag: WidgetDraft = {
	title: 'Overdue',
	layout: {
		root: 'card',
		derived: { overdue: 'count(filter(@/tasks, item.late))' },
		elements: {
			card: card('Overdue', ['warning']),
			warning: {
				...leaf('Callout', { title: 'Overdue', text: 'Some tasks are late.' }),
				visible: { $state: '/derived/hasOverdue' }
			}
		}
	},
	data: { tasks: [{ id: 't1', late: true }] }
};

/** A part guarded by `/ready`, which the data does not hold and nothing sets. */
export const unsetableFlag: WidgetDraft = {
	title: 'Ready',
	layout: {
		root: 'card',
		elements: {
			card: card('Ready', ['note']),
			note: { ...leaf('Text', { text: 'All set.' }), visible: { $state: '/ready' } }
		}
	},
	data: {}
};

/** A total behind a flag a button sets, reading `/derived/totl` where `total` is declared. */
export const hiddenTypo: WidgetDraft = {
	title: 'Total',
	layout: {
		root: 'card',
		derived: { total: 'sum(map(@/items, item.price))' },
		elements: {
			card: card('Total', ['show', 'total']),
			show: {
				...leaf('Button', { label: 'Show total' }),
				on: { press: { action: 'setState', params: { statePath: '/open', value: true } } }
			},
			total: {
				...leaf('Text', { text: { $state: '/derived/totl' } }),
				visible: { $state: '/open' }
			}
		}
	},
	data: { items: [{ id: 'a', price: 3 }] }
};

/** Member syntax in a part repeated over a list that is empty now. */
export const emptyRepeatMemberSyntax: WidgetDraft = {
	title: 'Topics',
	layout: {
		root: 'card',
		derived: { topic: 'first(@/topics)' },
		elements: {
			card: card('Topics', ['list']),
			list: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/entries', key: 'id' },
				children: ['entry']
			},
			entry: leaf('Text', { text: { $state: '/derived/topic.name' } })
		}
	},
	data: { entries: [], topics: [{ id: 'a', name: 'Returns' }] }
};

/** `/derived/countt` in every row of a todo dashboard, whose rows are unknown at write time. */
export const sourceRowTypo: WidgetDraft = {
	title: 'Todos',
	layout: {
		root: 'card',
		sources: { todos: { kind: 'todos' } },
		derived: { count: 'count(@/sources/todos)' },
		elements: {
			card: card('Todos', ['list']),
			list: {
				type: 'Stack',
				props: {},
				repeat: { statePath: '/sources/todos', key: 'id' },
				children: ['title', 'count']
			},
			title: leaf('Text', { text: { $item: 'title' } }),
			count: leaf('Text', { text: { $template: 'Of ${/derived/countt}' } })
		}
	},
	data: {}
};

/** A form check whose result is read through json-render's default `/formValidation`. */
export const validatedForm: WidgetDraft = {
	title: 'Sign up',
	layout: {
		root: 'card',
		elements: {
			card: card('Sign up', ['name', 'check', 'result']),
			name: leaf('TextInput', { label: 'Name', value: { $bindState: '/name' } }),
			check: {
				...leaf('Button', { label: 'Check' }),
				on: { press: { action: 'validateForm', params: {} } }
			},
			result: leaf('Text', { text: { $template: 'Valid: ${/formValidation/valid}' } })
		}
	},
	data: { name: '' }
};

/** A card that holds itself, beside a Text that reads an undeclared formula. */
export const cyclicCard: WidgetDraft = {
	title: 'Loop',
	layout: {
		root: 'card',
		elements: {
			card: card('Loop', ['card', 'text']),
			text: leaf('Text', { text: { $state: '/derived/missing' } })
		}
	},
	data: {}
};
