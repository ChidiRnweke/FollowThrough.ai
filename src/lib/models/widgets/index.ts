import type { LocalDate } from '$lib/models/workspace';
import type { NoteSummary } from '$lib/models/notes';
import type { Todo } from '$lib/models/todos';
import { z } from 'zod';
import { formulaSourceSchema } from '$lib/models/widget-formulas';
type Brand<T, Name extends string> = T & { readonly __brand: Name };

type UserId = Brand<string, 'UserId'>;

type ProjectId = Brand<string, 'ProjectId'>;

type NoteId = Brand<string, 'NoteId'>;

type DateTime = Brand<string, 'DateTime'>;

export type WidgetId = Brand<string, 'WidgetId'>;

const jsonValueSchema = z.json();

/** Any JSON value. Widget data and literal props are JSON, so they survive storage and sync. */
export type JsonValue = z.infer<typeof jsonValueSchema>;

/** An RFC 6901 pointer: empty for the whole document, otherwise `/`-prefixed segments. */
const pointerSchema = z.string().regex(/^(\/[^/]*)*$/, 'Expected a JSON Pointer such as /items/0');

const elementKeySchema = z
	.string()
	.min(1)
	.max(120)
	.regex(/^[A-Za-z0-9_-]+$/, 'Element keys use letters, digits, - and _');

/**
 * The prop expressions a layout may use. Anything else in a prop is a literal and must match
 * the component's schema, so this list is part of the allow-list in ADR 0043.
 */
export const propExpressionSchema = z.union([
	z.strictObject({ $state: pointerSchema }),
	z.strictObject({ $bindState: pointerSchema }),
	z.strictObject({ $item: z.string() }),
	z.strictObject({ $bindItem: z.string().min(1) }),
	z.strictObject({ $index: z.literal(true) }),
	z.strictObject({ $template: z.string() })
]);

/** A prop that is either a literal of `schema` or a state expression. */
const dynamic = <T extends z.ZodType>(schema: T) => z.union([schema, propExpressionSchema]);

/** Version 1 allows only the renderer's built-in state actions: none of them leaves the widget. */
export const widgetActions = ['setState', 'pushState', 'removeState', 'validateForm'] as const;

const actionBindingSchema = z.strictObject({
	action: z.enum(widgetActions),
	params: z.record(z.string(), jsonValueSchema).optional()
});

const stateReferenceSchema = z.strictObject({ $state: pointerSchema });

/** json-render's comparison operators, exactly: equality on any value, order on numbers. */
const comparisonOperators = {
	eq: jsonValueSchema.optional(),
	neq: jsonValueSchema.optional(),
	gt: z.union([z.number(), stateReferenceSchema]).optional(),
	gte: z.union([z.number(), stateReferenceSchema]).optional(),
	lt: z.union([z.number(), stateReferenceSchema]).optional(),
	lte: z.union([z.number(), stateReferenceSchema]).optional(),
	not: z.literal(true).optional()
};

const singleConditionSchema = z.union([
	z.strictObject({ $state: pointerSchema, ...comparisonOperators }),
	z.strictObject({ $item: z.string(), ...comparisonOperators }),
	z.strictObject({ $index: z.literal(true), ...comparisonOperators })
]);

type SingleCondition = z.infer<typeof singleConditionSchema>;

/** When an element shows: a constant, one condition, all of a list, or `$and`/`$or` groups. */
export type WidgetVisibility =
	| boolean
	| SingleCondition
	| SingleCondition[]
	| { $and: WidgetVisibility[] }
	| { $or: WidgetVisibility[] };

export const widgetVisibilitySchema: z.ZodType<WidgetVisibility> = z.lazy(() =>
	z.union([
		z.boolean(),
		singleConditionSchema,
		z.array(singleConditionSchema),
		z.strictObject({ $and: z.array(widgetVisibilitySchema) }),
		z.strictObject({ $or: z.array(widgetVisibilitySchema) })
	])
);

/**
 * One element of a layout. `watch` is left out: nothing needs it yet, and anything absent here is
 * rejected rather than stored unchecked.
 */
export const widgetElementSchema = z.strictObject({
	type: z.string().min(1),
	props: z.record(z.string(), jsonValueSchema),
	children: z.array(elementKeySchema),
	visible: widgetVisibilitySchema.optional(),
	repeat: z
		.strictObject({ statePath: pointerSchema, key: z.string().min(1).optional() })
		.optional(),
	on: z.record(z.string(), z.union([actionBindingSchema, z.array(actionBindingSchema)])).optional()
});

export type WidgetElement = z.infer<typeof widgetElementSchema>;

/**
 * Top-level state keys the widget computes rather than stores. A renderer reads them like data,
 * through `$state`, but no control writes them and they are never saved.
 */
export const widgetComputedRoots = ['derived', 'sources'] as const;

/**
 * Read-only lists of the user's own work in the widget's project, by kind. Each row is plain
 * JSON with the fields listed here; formulas count, filter and group them. The list is closed:
 * a widget cannot reach outside the workspace, and the rows are worked out from synced records,
 * so a dashboard works offline (ADR 0043).
 */
export const widgetSourceKinds = {
	todos: {
		description: "The project's todos, soonest due first.",
		fields:
			'`id`, `title`, `status` (`backlog`, `open`, `in_progress`, `done`, `cancelled`), `statusLabel`, `open` (not done or cancelled), `done`, `overdue` (open and due before today), `waiting` (waiting on someone else), `dueDate` (`YYYY-MM-DD` or null), `priority` (`low`, `medium`, `high` or null), `category` (or null)'
	},
	notes: {
		description: "The project's notes, most recently updated first.",
		fields: '`id`, `title`, `pinned`, `updatedDate` (`YYYY-MM-DD`)'
	}
} as const;

export type WidgetSourceKind = keyof typeof widgetSourceKinds;

/** Each source's rows, by the name the layout gives it. */
export type WidgetSourceRows = { readonly [name: string]: JsonValue[] };

/** What a view knows of a widget's sources: their rows, or that the workspace is not loaded. */
export type WidgetSources =
	{ readonly kind: 'rows'; readonly rows: WidgetSourceRows } | { readonly kind: 'unavailable' };

const widgetSourceSchema = z.strictObject({
	kind: z.enum(Object.keys(widgetSourceKinds) as [WidgetSourceKind, ...WidgetSourceKind[]])
});

const derivedNameSchema = z
	.string()
	.regex(/^[A-Za-z][A-Za-z0-9_]{0,59}$/, 'Derived names start with a letter: letters, digits, _');

/** The structure of a widget: the json-render spec without its `state`, plus its formulas. */
export const widgetLayoutSchema = z.strictObject({
	root: elementKeySchema,
	elements: z.record(elementKeySchema, widgetElementSchema),
	/** Named formulas. Each result is read at `/derived/<name>`. */
	derived: z.record(derivedNameSchema, formulaSourceSchema).optional(),
	/** Named lists of the user's own work. Each is read at `/sources/<name>`. */
	sources: z.record(derivedNameSchema, widgetSourceSchema).optional()
});

export type WidgetLayout = z.infer<typeof widgetLayoutSchema>;

/** The data of a widget: the json-render state, always an object at the top. */
export const widgetDataSchema = z.record(z.string(), jsonValueSchema);

export type WidgetData = z.infer<typeof widgetDataSchema>;

export const jsonPatchOperationSchema = z.discriminatedUnion('op', [
	z.strictObject({ op: z.literal('add'), path: pointerSchema, value: jsonValueSchema }),
	z.strictObject({ op: z.literal('replace'), path: pointerSchema, value: jsonValueSchema }),
	z.strictObject({ op: z.literal('test'), path: pointerSchema, value: jsonValueSchema }),
	z.strictObject({ op: z.literal('remove'), path: pointerSchema }),
	z.strictObject({ op: z.literal('move'), from: pointerSchema, path: pointerSchema }),
	z.strictObject({ op: z.literal('copy'), from: pointerSchema, path: pointerSchema })
]);

export type JsonPatchOperation = z.infer<typeof jsonPatchOperationSchema>;

/** An RFC 6902 patch. Every edit to a widget part is one. */
export const jsonPatchSchema = z.array(jsonPatchOperationSchema).min(1);

export type JsonPatch = z.infer<typeof jsonPatchSchema>;

const widgetTitleSchema = z.string().trim().min(1).max(200);

/** A request to create a widget. A template is one of these. */
export const widgetDraftSchema = z.strictObject({
	title: widgetTitleSchema,
	layout: widgetLayoutSchema,
	data: widgetDataSchema
});

export type WidgetDraft = z.infer<typeof widgetDraftSchema>;

/**
 * What a change does to a widget, without the revision it was made against. The workspace queue
 * sends this: its base version and the ADR 0042 replay guard it, so a change replayed onto a newer
 * widget still applies.
 */
export const widgetChangeSchema = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('data'), patch: jsonPatchSchema }),
	z.strictObject({ kind: z.literal('layout'), patch: jsonPatchSchema }),
	// Layout and data that only make sense together, such as a new list and the array it shows.
	// Checked once, after both patches, so neither half has to be valid on its own.
	z.strictObject({ kind: z.literal('parts'), layout: jsonPatchSchema, data: jsonPatchSchema }),
	z.strictObject({ kind: z.literal('rename'), title: widgetTitleSchema })
]);

export type WidgetChange = z.infer<typeof widgetChangeSchema>;

/**
 * A change guarded by the revision of the part it touches. Agent tools send this: they write on
 * the server, where no queue base exists, so the revision is their only guard (ADR 0043).
 */
export const widgetEditSchema = z.discriminatedUnion('kind', [
	z.strictObject({
		kind: z.literal('data'),
		patch: jsonPatchSchema,
		expectedDataRevision: z.number().int().positive()
	}),
	z.strictObject({
		kind: z.literal('layout'),
		patch: jsonPatchSchema,
		expectedLayoutRevision: z.number().int().positive()
	}),
	z.strictObject({ kind: z.literal('rename'), title: widgetTitleSchema })
]);

export type WidgetEdit = z.infer<typeof widgetEditSchema>;

/** A saved widget. Layout and data change independently, so each has its own revision. */
export interface Widget {
	readonly id: WidgetId;
	readonly userId: UserId;
	readonly projectId: ProjectId;
	/** The note the widget was created in. Other notes may embed it too. */
	readonly sourceNoteId?: NoteId;
	readonly title: string;
	readonly catalogVersion: number;
	readonly layout: WidgetLayout;
	readonly layoutRevision: number;
	readonly data: WidgetData;
	readonly dataRevision: number;
	readonly archivedAt?: DateTime;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

/** Facts a new widget needs that its draft cannot supply. */
export interface WidgetCreation {
	readonly id: WidgetId;
	readonly userId: UserId;
	readonly projectId: ProjectId;
	readonly sourceNoteId?: NoteId;
	readonly now: DateTime;
}

/** Where a problem is (`/elements/card/props/title`, `/data/items`) and what it is. */
export interface WidgetIssue {
	readonly path: string;
	readonly message: string;
}

export type WidgetPart = 'data' | 'layout';

export type WidgetEditResult =
	| { readonly kind: 'applied'; readonly widget: Widget }
	| { readonly kind: 'invalid'; readonly issues: readonly WidgetIssue[] }
	| { readonly kind: 'stale'; readonly part: WidgetPart; readonly currentRevision: number };

export interface WidgetComponentDefinition {
	readonly description: string;
	readonly props: z.ZodObject;
	/** Components with a `default` slot render their children; the rest are leaves. */
	readonly slots: readonly 'default'[];
}

export interface WidgetCatalog {
	readonly version: number;
	readonly components: Readonly<Record<string, WidgetComponentDefinition>>;
}

const tone = z.enum(['default', 'muted']).nullish();

/** The gaps a layout may name, each one rung of the design system's spacing ladder. */
const gap = z.enum(['sm', 'md', 'lg', 'xl']).nullish();

/**
 * What a chart plots: one row per point, `x` naming the field along the bottom and each series
 * naming a numeric field. Keys become CSS colour variables, so they stay plain identifiers.
 */
const chartProps = {
	title: dynamic(z.string()).nullish(),
	rows: dynamic(z.array(z.record(z.string(), jsonValueSchema))),
	x: z.string().min(1),
	series: z
		.array(
			z.strictObject({
				key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'Series keys are plain field names'),
				label: z.string().min(1)
			})
		)
		.min(1)
		.max(5),
	height: z.enum(['sm', 'md', 'lg']).nullish()
};

export type WidgetChartSeries = z.infer<typeof chartProps.series>[number];

const optionsSchema = z
	.array(z.strictObject({ value: z.string().min(1), label: z.string().min(1) }))
	.min(1);

/** A column a person edits in place. What it holds decides the control in each cell. */
const dataTableColumnSchema = z.discriminatedUnion('kind', [
	z.strictObject({ key: z.string().min(1), label: z.string(), kind: z.literal('text') }),
	z.strictObject({ key: z.string().min(1), label: z.string(), kind: z.literal('number') }),
	z.strictObject({ key: z.string().min(1), label: z.string(), kind: z.literal('checkbox') }),
	z.strictObject({
		key: z.string().min(1),
		label: z.string(),
		kind: z.literal('select'),
		options: optionsSchema
	})
]);

export type WidgetDataTableColumn = z.infer<typeof dataTableColumnSchema>;

/** The allow-list of components a layout may use. A layout naming anything else is invalid. */
export const widgetCatalog = {
	version: 4,
	components: {
		Stack: {
			description:
				'Lays out its children vertically or horizontally. `gap`: `sm` between items of one group, `md` between fields or rows (the default), `lg` between blocks, `xl` from the controls to the result they explain.',
			props: z.strictObject({
				direction: z.enum(['vertical', 'horizontal']).nullish(),
				gap
			}),
			slots: ['default']
		},
		Grid: {
			description:
				'Lays out its children in columns, such as a row of metric cards on a dashboard. Columns fall back to one as the widget narrows.',
			props: z.strictObject({
				columns: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
				gap
			}),
			slots: ['default']
		},
		Card: {
			description: 'A bordered container with an optional title and description.',
			props: z.strictObject({
				title: dynamic(z.string()).nullish(),
				description: dynamic(z.string()).nullish()
			}),
			slots: ['default']
		},
		Heading: {
			description: 'A section heading.',
			props: z.strictObject({
				text: dynamic(z.string()),
				level: z.union([z.literal(2), z.literal(3), z.literal(4)]).nullish()
			}),
			slots: []
		},
		Text: {
			description:
				'A paragraph of text. `tone: "muted"` for secondary text, `tone: "caption"` for small print such as sources and footnotes.',
			props: z.strictObject({
				text: dynamic(z.string()),
				tone: z.enum(['default', 'muted', 'caption']).nullish()
			}),
			slots: []
		},
		Checkbox: {
			description:
				'A labelled checkbox. Bind `checked` to state to save the choice. A ticked `task` (the default) is struck through as done; use `role: "option"` for a setting that is on or off.',
			props: z.strictObject({
				label: dynamic(z.string()),
				checked: dynamic(z.boolean()),
				role: z.enum(['task', 'option']).nullish()
			}),
			slots: []
		},
		Progress: {
			description: 'A progress bar from 0 to `max`.',
			props: z.strictObject({
				label: dynamic(z.string()).nullish(),
				value: dynamic(z.number().min(0)),
				max: dynamic(z.number().positive())
			}),
			slots: []
		},
		TextInput: {
			description: 'A labelled text field. Bind `value` to state to save what is typed.',
			props: z.strictObject({
				label: dynamic(z.string()),
				value: dynamic(z.string()),
				placeholder: dynamic(z.string()).nullish()
			}),
			slots: []
		},
		NumberInput: {
			description: 'A labelled number field. Bind `value` to state to save the number.',
			props: z.strictObject({
				label: dynamic(z.string()),
				value: dynamic(z.number()),
				min: z.number().nullish(),
				max: z.number().nullish(),
				step: z.number().positive().nullish()
			}),
			slots: []
		},
		Slider: {
			description:
				'A labelled slider between `min` and `max`. Bind `value` to state; the current value shows beside the label, followed by `suffix` (such as `%`).',
			props: z.strictObject({
				label: dynamic(z.string()),
				value: dynamic(z.number()),
				min: z.number(),
				max: z.number(),
				step: z.number().positive().nullish(),
				suffix: z.string().max(12).nullish()
			}),
			slots: []
		},
		Select: {
			description: 'A choice from fixed options. Bind `value` to state to save the choice.',
			props: z.strictObject({
				label: dynamic(z.string()).nullish(),
				value: dynamic(z.string()),
				options: z
					.array(z.strictObject({ value: z.string().min(1), label: z.string().min(1) }))
					.min(1)
			}),
			slots: []
		},
		Table: {
			description: 'Rows of a state array under named columns. Each column reads one row field.',
			props: z.strictObject({
				columns: z.array(z.strictObject({ key: z.string().min(1), label: z.string() })).min(1),
				rows: dynamic(z.array(z.record(z.string(), jsonValueSchema))),
				empty: z.string().nullish()
			}),
			slots: []
		},
		DataTable: {
			description:
				'Rows a person edits in place. Bind `rows` with `$bindState` to an array of records. Each column has a `kind`: `text`, `number`, `checkbox`, or `select` with `options`. `addLabel` shows a button that adds an empty row; `removable` lets a row be removed. `footer` reads a record of values per column key, usually a derived `{ amount: sum(map(@/rows, item.amount)) }`.',
			props: z.strictObject({
				rows: dynamic(z.array(z.record(z.string(), jsonValueSchema))),
				columns: z.array(dataTableColumnSchema).min(1),
				addLabel: z.string().min(1).nullish(),
				removable: z.boolean().nullish(),
				footer: dynamic(
					z.record(z.string(), z.union([z.string(), z.number(), z.null()]))
				).nullish(),
				empty: z.string().nullish()
			}),
			slots: []
		},
		Badge: {
			description: 'A short status label. The tone colours it; the text always says the status.',
			props: z.strictObject({
				text: dynamic(z.string()),
				tone: z.enum(['neutral', 'brand', 'success', 'warning', 'danger']).nullish()
			}),
			slots: []
		},
		Button: {
			description:
				'A button. Bind `on.press` to `pushState` (add a list item; `"$id"` makes its id, `clearStatePath` empties the input it came from), `removeState` (remove the item at `{ "$index": true }`) or `setState`.',
			props: z.strictObject({
				label: dynamic(z.string()),
				variant: z.enum(['default', 'outline', 'ghost', 'destructive']).nullish(),
				disabled: dynamic(z.boolean()).nullish()
			}),
			slots: []
		},
		LineChart: {
			description:
				'Lines through rows of numbers, such as a balance by year. Read `rows` from state, often a derived `series(...)`; `x` names the field along the bottom; each series names a numeric field. Up to five series.',
			props: z.strictObject(chartProps),
			slots: []
		},
		AreaChart: {
			description:
				'Like LineChart, with the area under each line filled. `stacked: true` stacks the series, such as deposits under interest.',
			props: z.strictObject({ ...chartProps, stacked: z.boolean().nullish() }),
			slots: []
		},
		BarChart: {
			description:
				'Bars per row, such as spending by category. `x` is usually a text field. `stacked: true` stacks the series in one bar.',
			props: z.strictObject({ ...chartProps, stacked: z.boolean().nullish() }),
			slots: []
		},
		Divider: {
			description: 'A horizontal rule between groups.',
			props: z.strictObject({}),
			slots: []
		},
		Callout: {
			description:
				'A short note set apart from the text around it, such as a limit or an important boundary. `tone: "warning"` for a risk.',
			props: z.strictObject({
				title: dynamic(z.string()).nullish(),
				text: dynamic(z.string()),
				tone: z.enum(['info', 'warning']).nullish()
			}),
			slots: []
		},
		Steps: {
			description:
				'Numbered steps in order, such as the path a request takes. Each item has a `title` and optional `text`; the widget numbers them, so leave numbers out of the titles.',
			props: z.strictObject({
				items: dynamic(
					z.array(z.strictObject({ title: z.string().min(1), text: z.string().nullish() }))
				)
			}),
			slots: []
		},
		Metric: {
			description: 'A labelled number or short value, with an optional detail line.',
			props: z.strictObject({
				label: dynamic(z.string()),
				value: dynamic(z.union([z.string(), z.number()])),
				detail: dynamic(z.string()).nullish(),
				tone
			}),
			slots: []
		}
	}
} as const satisfies WidgetCatalog;

export type WidgetComponentName = keyof typeof widgetCatalog.components;

/** Starting points for a new widget. Each is an ordinary draft. */
export const widgetTemplates = {
	checklist: {
		title: 'Checklist',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: { title: { $state: '/title' } },
					children: ['items', 'add']
				},
				add: {
					type: 'Stack',
					props: { direction: 'horizontal', gap: 'sm' },
					children: ['draft', 'addButton']
				},
				draft: {
					type: 'TextInput',
					props: { label: 'New item', value: { $bindState: '/draft' }, placeholder: 'Add a step' },
					children: []
				},
				addButton: {
					type: 'Button',
					props: { label: 'Add', variant: 'outline', disabled: { $state: '/derived/draftEmpty' } },
					on: {
						press: {
							action: 'pushState',
							params: {
								statePath: '/items',
								value: { id: '$id', label: { $state: '/draft' }, done: false },
								clearStatePath: '/draft'
							}
						}
					},
					children: []
				},
				items: {
					type: 'Stack',
					props: { direction: 'vertical', gap: 'sm' },
					repeat: { statePath: '/items', key: 'id' },
					children: ['item']
				},
				item: {
					type: 'Checkbox',
					props: { label: { $item: 'label' }, checked: { $bindItem: 'done' } },
					children: []
				}
			},
			derived: { draftEmpty: '@/draft == ""' }
		},
		data: {
			title: 'Checklist',
			draft: '',
			items: [
				{ id: 'first', label: 'First step', done: false },
				{ id: 'second', label: 'Second step', done: false },
				{ id: 'third', label: 'Third step', done: false }
			]
		}
	},
	progress: {
		title: 'Progress tracker',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: { title: { $state: '/title' } },
					children: ['progress', 'numbers', 'note']
				},
				progress: {
					type: 'Progress',
					props: { label: 'Done', value: { $state: '/done' }, max: { $state: '/total' } },
					children: []
				},
				numbers: {
					type: 'Stack',
					props: { direction: 'horizontal', gap: 'lg' },
					children: ['done', 'total']
				},
				done: {
					type: 'NumberInput',
					props: { label: 'Done', value: { $bindState: '/done' }, min: 0 },
					children: []
				},
				total: {
					type: 'NumberInput',
					props: { label: 'Target', value: { $bindState: '/total' }, min: 1 },
					children: []
				},
				note: {
					type: 'TextInput',
					props: {
						label: 'Note',
						value: { $bindState: '/note' },
						placeholder: 'What is in the way?'
					},
					children: []
				}
			}
		},
		data: { title: 'Progress tracker', done: 3, total: 10, note: '' }
	},
	decisions: {
		title: 'Decision log',
		layout: {
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title: { $state: '/title' } }, children: ['table'] },
				table: {
					type: 'Table',
					props: {
						columns: [
							{ key: 'decision', label: 'Decision' },
							{ key: 'owner', label: 'Owner' },
							{ key: 'date', label: 'Date' }
						],
						rows: { $state: '/decisions' },
						empty: 'No decisions yet.'
					},
					children: []
				}
			}
		},
		data: {
			title: 'Decision log',
			decisions: [{ decision: 'First decision', owner: 'Owner', date: '2026-10-01' }]
		}
	},
	status: {
		title: 'Status board',
		layout: {
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title: { $state: '/title' } }, children: ['rows'] },
				rows: {
					type: 'Stack',
					props: { direction: 'vertical', gap: 'sm' },
					repeat: { statePath: '/workstreams', key: 'id' },
					children: ['row']
				},
				row: {
					type: 'Stack',
					props: { direction: 'horizontal', gap: 'md' },
					children: ['status', 'flag']
				},
				status: {
					type: 'Select',
					props: {
						label: { $item: 'name' },
						value: { $bindItem: 'status' },
						options: [
							{ value: 'on_track', label: 'On track' },
							{ value: 'at_risk', label: 'At risk' },
							{ value: 'blocked', label: 'Blocked' },
							{ value: 'done', label: 'Done' }
						]
					},
					children: []
				},
				flag: {
					type: 'Badge',
					props: { text: 'Needs attention', tone: 'warning' },
					visible: { $item: 'status', eq: 'blocked' },
					children: []
				}
			}
		},
		data: {
			title: 'Status board',
			workstreams: [
				{ id: 'design', name: 'Design', status: 'on_track' },
				{ id: 'build', name: 'Build', status: 'at_risk' },
				{ id: 'launch', name: 'Launch', status: 'blocked' }
			]
		}
	},
	savings: {
		title: 'Savings simulator',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: {
						title: { $state: '/title' },
						description: 'Interest compounds monthly; deposits are made at the end of each month.'
					},
					children: ['inputs', 'sliders', 'results', 'chart', 'table']
				},
				chart: {
					type: 'AreaChart',
					props: {
						title: 'Balance by year',
						rows: { $state: '/derived/schedule' },
						x: 'year',
						series: [
							{ key: 'deposited', label: 'Deposited' },
							{ key: 'interest', label: 'Interest' }
						],
						stacked: true
					},
					children: []
				},
				inputs: {
					type: 'Stack',
					props: { direction: 'horizontal', gap: 'md' },
					children: ['start', 'monthly']
				},
				sliders: {
					type: 'Grid',
					props: { columns: 2, gap: 'lg' },
					children: ['rate', 'years']
				},
				start: {
					type: 'NumberInput',
					props: { label: 'Starting amount', value: { $bindState: '/start' }, min: 0, step: 100 },
					children: []
				},
				monthly: {
					type: 'NumberInput',
					props: { label: 'Monthly deposit', value: { $bindState: '/monthly' }, min: 0, step: 10 },
					children: []
				},
				rate: {
					type: 'Slider',
					props: {
						label: 'Yearly interest',
						value: { $bindState: '/rate' },
						min: 0,
						max: 15,
						step: 0.1,
						suffix: '%'
					},
					children: []
				},
				years: {
					type: 'Slider',
					props: { label: 'Years', value: { $bindState: '/years' }, min: 1, max: 50, step: 1 },
					children: []
				},
				results: {
					type: 'Stack',
					props: { direction: 'horizontal', gap: 'lg' },
					children: ['balance', 'interest']
				},
				balance: {
					type: 'Metric',
					props: {
						label: { $template: 'Balance after ${/years} years' },
						value: { $state: '/derived/balanceText' },
						detail: { $template: '${/derived/depositedText} deposited' }
					},
					children: []
				},
				interest: {
					type: 'Metric',
					props: { label: 'Interest earned', value: { $state: '/derived/interestText' } },
					children: []
				},
				table: {
					type: 'Table',
					props: {
						columns: [
							{ key: 'year', label: 'Year' },
							{ key: 'deposited', label: 'Deposited' },
							{ key: 'interest', label: 'Interest' },
							{ key: 'balance', label: 'Balance' }
						],
						rows: { $state: '/derived/milestones' }
					},
					children: []
				}
			},
			derived: {
				growth:
					'series(0, @/years, { year: i, deposited: round(@/start + @/monthly * 12 * i), balance: round(if(@/rate == 0, @/start + @/monthly * 12 * i, @/start * (1 + @/rate / 1200) ^ (12 * i) + @/monthly * ((1 + @/rate / 1200) ^ (12 * i) - 1) / (@/rate / 1200))) })',
				schedule:
					'map(@/derived/growth, { year: item.year, deposited: item.deposited, interest: item.balance - item.deposited, balance: item.balance })',
				milestones: 'filter(@/derived/schedule, item.year % 5 == 0 or item.year == @/years)',
				final: 'last(@/derived/schedule)',
				balanceText: 'format(@/derived/final.balance)',
				depositedText: 'format(@/derived/final.deposited)',
				interestText: 'format(@/derived/final.balance - @/derived/final.deposited)'
			}
		},
		data: { title: 'Savings simulator', start: 10000, monthly: 250, rate: 5, years: 20 }
	},
	expenses: {
		title: 'Expense tracker',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: { title: { $state: '/title' } },
					children: ['summary', 'used', 'table', 'chart']
				},
				summary: {
					type: 'Stack',
					props: { direction: 'horizontal', gap: 'lg' },
					children: ['budget', 'spent', 'left']
				},
				budget: {
					type: 'NumberInput',
					props: { label: 'Monthly budget', value: { $bindState: '/budget' }, min: 0, step: 50 },
					children: []
				},
				spent: {
					type: 'Metric',
					props: { label: 'Spent', value: { $state: '/derived/spentText' } },
					children: []
				},
				left: {
					type: 'Metric',
					props: { label: 'Left', value: { $state: '/derived/leftText' } },
					children: []
				},
				used: {
					type: 'Progress',
					props: { value: { $state: '/derived/total' }, max: { $state: '/budget' } },
					children: []
				},
				table: {
					type: 'DataTable',
					props: {
						rows: { $bindState: '/expenses' },
						columns: [
							{ key: 'item', label: 'Item', kind: 'text' },
							{
								key: 'category',
								label: 'Category',
								kind: 'select',
								options: [
									{ value: 'Housing', label: 'Housing' },
									{ value: 'Food', label: 'Food' },
									{ value: 'Transport', label: 'Transport' },
									{ value: 'Other', label: 'Other' }
								]
							},
							{ key: 'amount', label: 'Amount', kind: 'number' },
							{ key: 'paid', label: 'Paid', kind: 'checkbox' }
						],
						addLabel: 'Add expense',
						removable: true,
						footer: { $state: '/derived/totals' },
						empty: 'No expenses yet.'
					},
					children: []
				},
				chart: {
					type: 'BarChart',
					props: {
						title: 'By category',
						rows: { $state: '/derived/byCategory' },
						x: 'category',
						series: [{ key: 'amount', label: 'Spent' }],
						height: 'sm'
					},
					children: []
				}
			},
			derived: {
				total: 'sum(map(@/expenses, item.amount))',
				totals: '{ item: "Total", amount: format(@/derived/total, 2) }',
				spentText: 'format(@/derived/total, 2)',
				leftText: 'format(@/budget - @/derived/total, 2)',
				byCategory:
					'map(group(@/expenses, "category"), { category: item.key, amount: sum(map(item.items, item.amount)) })'
			}
		},
		data: {
			title: 'Expense tracker',
			budget: 2000,
			expenses: [
				{ item: 'Rent', category: 'Housing', amount: 1200, paid: true },
				{ item: 'Groceries', category: 'Food', amount: 182.5, paid: true },
				{ item: 'Train pass', category: 'Transport', amount: 64, paid: false }
			]
		}
	},
	loan: {
		title: 'Loan calculator',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: {
						title: { $state: '/title' },
						description: 'A fixed-rate loan repaid in equal monthly payments.'
					},
					children: ['amount', 'terms', 'results', 'chart']
				},
				amount: {
					type: 'NumberInput',
					props: { label: 'Loan amount', value: { $bindState: '/principal' }, min: 0, step: 1000 },
					children: []
				},
				terms: {
					type: 'Grid',
					props: { columns: 2, gap: 'lg' },
					children: ['rate', 'years']
				},
				rate: {
					type: 'Slider',
					props: {
						label: 'Yearly interest',
						value: { $bindState: '/rate' },
						min: 0,
						max: 12,
						step: 0.05,
						suffix: '%'
					},
					children: []
				},
				years: {
					type: 'Slider',
					props: { label: 'Years', value: { $bindState: '/years' }, min: 1, max: 40, step: 1 },
					children: []
				},
				results: {
					type: 'Grid',
					props: { columns: 3, gap: 'md' },
					children: ['payment', 'interest', 'total']
				},
				payment: {
					type: 'Metric',
					props: { label: 'Monthly payment', value: { $state: '/derived/paymentText' } },
					children: []
				},
				interest: {
					type: 'Metric',
					props: { label: 'Total interest', value: { $state: '/derived/interestText' } },
					children: []
				},
				total: {
					type: 'Metric',
					props: { label: 'Total repaid', value: { $state: '/derived/totalText' } },
					children: []
				},
				chart: {
					type: 'LineChart',
					props: {
						title: 'Balance left by year',
						rows: { $state: '/derived/schedule' },
						x: 'year',
						series: [{ key: 'balance', label: 'Balance left' }],
						height: 'sm'
					},
					children: []
				}
			},
			derived: {
				monthlyRate: '@/rate / 1200',
				months: '@/years * 12',
				payment:
					'if(@/derived/monthlyRate == 0, @/principal / @/derived/months, @/principal * @/derived/monthlyRate / (1 - (1 + @/derived/monthlyRate) ^ -@/derived/months))',
				paymentText: 'format(@/derived/payment, 2)',
				interestText: 'format(@/derived/payment * @/derived/months - @/principal, 0)',
				totalText: 'format(@/derived/payment * @/derived/months, 0)',
				schedule:
					'series(0, @/years, { year: i, balance: round(max(0, if(@/derived/monthlyRate == 0, @/principal - @/derived/payment * 12 * i, @/principal * (1 + @/derived/monthlyRate) ^ (12 * i) - @/derived/payment * ((1 + @/derived/monthlyRate) ^ (12 * i) - 1) / @/derived/monthlyRate))) })'
			}
		},
		data: { title: 'Loan calculator', principal: 250000, rate: 4, years: 25 }
	},
	habits: {
		title: 'Habit tracker',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: { title: { $state: '/title' } },
					children: ['week', 'progress', 'table', 'chart']
				},
				week: {
					type: 'Metric',
					props: {
						label: 'This week',
						value: { $template: '${/derived/done} of ${/derived/possible} check-ins' }
					},
					children: []
				},
				progress: {
					type: 'Progress',
					props: { value: { $state: '/derived/done' }, max: { $state: '/derived/possibleOrOne' } },
					children: []
				},
				table: {
					type: 'DataTable',
					props: {
						rows: { $bindState: '/habits' },
						columns: [
							{ key: 'name', label: 'Habit', kind: 'text' },
							{ key: 'mon', label: 'Mon', kind: 'checkbox' },
							{ key: 'tue', label: 'Tue', kind: 'checkbox' },
							{ key: 'wed', label: 'Wed', kind: 'checkbox' },
							{ key: 'thu', label: 'Thu', kind: 'checkbox' },
							{ key: 'fri', label: 'Fri', kind: 'checkbox' },
							{ key: 'sat', label: 'Sat', kind: 'checkbox' },
							{ key: 'sun', label: 'Sun', kind: 'checkbox' }
						],
						addLabel: 'Add habit',
						removable: true,
						empty: 'No habits yet.'
					},
					children: []
				},
				chart: {
					type: 'BarChart',
					props: {
						title: 'Days done',
						rows: { $state: '/derived/perHabit' },
						x: 'habit',
						series: [{ key: 'days', label: 'Days' }],
						height: 'sm'
					},
					children: []
				}
			},
			derived: {
				perHabit:
					'map(@/habits, { habit: item.name, days: count(filter([item.mon, item.tue, item.wed, item.thu, item.fri, item.sat, item.sun], item)) })',
				done: 'sum(map(@/derived/perHabit, item.days))',
				possible: 'count(@/habits) * 7',
				possibleOrOne: 'max(@/derived/possible, 1)'
			}
		},
		data: {
			title: 'Habit tracker',
			habits: [
				{
					name: 'Write 30 minutes',
					mon: true,
					tue: true,
					wed: false,
					thu: true,
					fri: false,
					sat: false,
					sun: false
				},
				{
					name: 'No meetings before 10',
					mon: true,
					tue: false,
					wed: true,
					thu: true,
					fri: true,
					sat: false,
					sun: false
				}
			]
		}
	},
	decision: {
		title: 'Decision matrix',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: {
						title: { $state: '/title' },
						description:
							'Score each option from 1 to 5. Weights say how much each criterion counts.'
					},
					children: ['leader', 'weights', 'table', 'chart']
				},
				leader: {
					type: 'Metric',
					props: {
						label: 'Leading option',
						value: { $state: '/derived/leader' },
						detail: { $template: 'Weighted score ${/derived/best}' }
					},
					children: []
				},
				weights: {
					type: 'Grid',
					props: { columns: 3, gap: 'lg' },
					children: ['impactWeight', 'costWeight', 'riskWeight']
				},
				impactWeight: {
					type: 'Slider',
					props: {
						label: 'Impact weight',
						value: { $bindState: '/weights/impact' },
						min: 0,
						max: 5
					},
					children: []
				},
				costWeight: {
					type: 'Slider',
					props: { label: 'Cost weight', value: { $bindState: '/weights/cost' }, min: 0, max: 5 },
					children: []
				},
				riskWeight: {
					type: 'Slider',
					props: { label: 'Risk weight', value: { $bindState: '/weights/risk' }, min: 0, max: 5 },
					children: []
				},
				table: {
					type: 'DataTable',
					props: {
						rows: { $bindState: '/options' },
						columns: [
							{ key: 'name', label: 'Option', kind: 'text' },
							{ key: 'impact', label: 'Impact', kind: 'number' },
							{ key: 'cost', label: 'Low cost', kind: 'number' },
							{ key: 'risk', label: 'Low risk', kind: 'number' }
						],
						addLabel: 'Add option',
						removable: true
					},
					children: []
				},
				chart: {
					type: 'BarChart',
					props: {
						title: 'Weighted score',
						rows: { $state: '/derived/scores' },
						x: 'option',
						series: [{ key: 'score', label: 'Score' }],
						height: 'sm'
					},
					children: []
				}
			},
			derived: {
				scores:
					'map(@/options, { option: item.name, score: item.impact * @/weights/impact + item.cost * @/weights/cost + item.risk * @/weights/risk })',
				best: 'max(0, max(map(@/derived/scores, item.score)))',
				leader: 'first(filter(@/derived/scores, item.score == @/derived/best)).option'
			}
		},
		data: {
			title: 'Decision matrix',
			weights: { impact: 3, cost: 2, risk: 1 },
			options: [
				{ name: 'Build in house', impact: 5, cost: 2, risk: 2 },
				{ name: 'Buy a vendor tool', impact: 3, cost: 3, risk: 4 },
				{ name: 'Wait a quarter', impact: 1, cost: 5, risk: 5 }
			]
		}
	},
	dashboard: {
		title: 'Project dashboard',
		layout: {
			root: 'card',
			elements: {
				card: {
					type: 'Card',
					props: {
						title: { $state: '/title' },
						description: 'Counts and lists from this project, kept up to date as work changes.'
					},
					children: ['metrics', 'columns']
				},
				metrics: {
					type: 'Grid',
					props: { columns: 4, gap: 'md' },
					children: ['open', 'overdue', 'waiting', 'done']
				},
				open: {
					type: 'Metric',
					props: { label: 'Open todos', value: { $state: '/derived/openCount' } },
					children: []
				},
				overdue: {
					type: 'Metric',
					props: {
						label: 'Overdue',
						value: { $state: '/derived/overdueCount' },
						detail: { $template: 'of ${/derived/datedCount} with a due date' }
					},
					children: []
				},
				waiting: {
					type: 'Metric',
					props: { label: 'Waiting on others', value: { $state: '/derived/waitingCount' } },
					children: []
				},
				done: {
					type: 'Metric',
					props: { label: 'Done', value: { $state: '/derived/doneCount' } },
					children: []
				},
				columns: {
					type: 'Grid',
					props: { columns: 2, gap: 'lg' },
					children: ['byStatus', 'lists']
				},
				byStatus: {
					type: 'BarChart',
					props: {
						title: 'Todos by status',
						rows: { $state: '/derived/byStatus' },
						x: 'status',
						series: [{ key: 'todos', label: 'Todos' }],
						height: 'sm'
					},
					children: []
				},
				lists: {
					type: 'Stack',
					props: { direction: 'vertical', gap: 'md' },
					children: ['overdueHeading', 'overdueTable', 'notesHeading', 'notesTable']
				},
				overdueHeading: {
					type: 'Heading',
					props: { text: 'Overdue', level: 4 },
					children: []
				},
				overdueTable: {
					type: 'Table',
					props: {
						columns: [
							{ key: 'title', label: 'Todo' },
							{ key: 'dueDate', label: 'Due' }
						],
						rows: { $state: '/derived/overdue' },
						empty: 'Nothing is overdue.'
					},
					children: []
				},
				notesHeading: {
					type: 'Heading',
					props: { text: 'Recently updated notes', level: 4 },
					children: []
				},
				notesTable: {
					type: 'Table',
					props: {
						columns: [
							{ key: 'title', label: 'Note' },
							{ key: 'updatedDate', label: 'Updated' }
						],
						rows: { $state: '/derived/recentNotes' },
						empty: 'No notes yet.'
					},
					children: []
				}
			},
			sources: { todos: { kind: 'todos' }, notes: { kind: 'notes' } },
			derived: {
				openCount: 'count(filter(@/sources/todos, item.open))',
				overdue: 'filter(@/sources/todos, item.overdue)',
				overdueCount: 'count(@/derived/overdue)',
				datedCount: 'count(filter(@/sources/todos, item.open and item.dueDate != null))',
				waitingCount: 'count(filter(@/sources/todos, item.open and item.waiting))',
				doneCount: 'count(filter(@/sources/todos, item.done))',
				byStatus:
					'map(group(@/sources/todos, "statusLabel"), { status: item.key, todos: count(item.items) })',
				recentNotes: 'filter(@/sources/notes, i < 5)'
			}
		},
		data: { title: 'Project dashboard' }
	},
	blank: {
		title: 'New widget',
		layout: {
			root: 'card',
			elements: {
				card: { type: 'Card', props: { title: { $state: '/title' } }, children: ['text'] },
				text: { type: 'Text', props: { text: { $state: '/text' }, tone: 'muted' }, children: [] }
			}
		},
		data: { title: 'New widget', text: 'Edit this widget to choose what it shows.' }
	}
} as const satisfies Record<string, WidgetDraft>;

export type WidgetTemplateName = keyof typeof widgetTemplates;

/**
 * One record at a time, the shape most widgets over a note's material take: the records stay in
 * the data, a choice picks one, a formula finds it and the parts read its fields. Agents built
 * this shape with one element per row, dropped fields and steps on the way, or wrote a pointer
 * with the formula language's `.field`; the catalog prompt shows the shape whole. The inspection
 * spec checks that the write rule finds nothing wrong with it.
 */
export const widgetRecordPickerExample: WidgetDraft = {
	title: 'Support guide',
	layout: {
		root: 'guide',
		derived: { topic: 'first(filter(@/topics, item.id == @/focus))' },
		elements: {
			guide: {
				type: 'Card',
				props: { title: 'Support guide' },
				children: ['picker', 'purpose', 'steps']
			},
			picker: {
				type: 'Select',
				props: {
					label: 'Topic',
					value: { $bindState: '/focus' },
					options: [
						{ value: 'returns', label: 'Returns' },
						{ value: 'repairs', label: 'Repairs' }
					]
				},
				children: []
			},
			purpose: {
				type: 'Text',
				props: { text: { $state: '/derived/topic/purpose' } },
				children: []
			},
			steps: {
				type: 'Table',
				props: {
					columns: [
						{ key: 'step', label: 'Step' },
						{ key: 'owner', label: 'Owner' }
					],
					rows: { $state: '/derived/topic/steps' }
				},
				children: []
			}
		}
	},
	data: {
		focus: 'returns',
		topics: [
			{
				id: 'returns',
				name: 'Returns',
				purpose: 'Take a bike back within 30 days.',
				steps: [
					{ step: 'Check the order date', owner: 'Desk' },
					{ step: 'Send a prepaid label', owner: 'Desk' }
				]
			},
			{
				id: 'repairs',
				name: 'Repairs',
				purpose: 'Fix a bike under warranty.',
				steps: [{ step: 'Book a workshop slot', owner: 'Workshop' }]
			}
		]
	}
};

/** Create a widget. The caller chooses the id, so a retried create cannot make two. */
export interface CreateWidgetInput {
	readonly id: WidgetId;
	readonly projectId: ProjectId;
	readonly sourceNoteId?: NoteId;
	readonly draft: WidgetDraft;
}

export interface EditWidgetInput {
	readonly widgetId: WidgetId;
	readonly edit: WidgetEdit;
}

/**
 * A widget as a static document shows it: what export writes instead of the live controls.
 * Each catalog component has one arm, so a format renderer is total over what a widget shows.
 */
export type WidgetExportBlock =
	| { readonly kind: 'heading'; readonly text: string; readonly level: 2 | 3 | 4 }
	| { readonly kind: 'paragraph'; readonly text: string; readonly muted: boolean }
	| { readonly kind: 'check'; readonly label: string; readonly checked: boolean }
	| { readonly kind: 'field'; readonly label: string; readonly value: string }
	| {
			readonly kind: 'metric';
			readonly label: string;
			readonly value: string;
			readonly detail?: string;
	  }
	| {
			readonly kind: 'progress';
			readonly label: string;
			readonly value: number;
			readonly max: number;
	  }
	| {
			readonly kind: 'table';
			readonly columns: readonly string[];
			readonly rows: readonly (readonly string[])[];
	  }
	| { readonly kind: 'badge'; readonly text: string }
	| { readonly kind: 'divider' }
	| { readonly kind: 'unsupported'; readonly type: string };

export interface WidgetExport {
	readonly title: string;
	readonly blocks: readonly WidgetExportBlock[];
}

export interface WidgetPartsRebase {
	readonly data: WidgetData;
	readonly dataRevision: number;
	readonly layoutRevision: number;
	readonly overlaps: boolean;
}

export interface WidgetContent {
	readonly title: string;
	readonly layout: WidgetLayout;
	readonly data: WidgetData;
}

export interface WidgetState {
	readonly state: WidgetData;
	readonly issues: readonly WidgetIssue[];
	/**
	 * The derived values that read the workspace sources, directly or through another formula.
	 * Where the sources' rows are not known, as when a layout is written, what they show is not
	 * known either.
	 */
	readonly sourceDerived: readonly string[];
}

/**
 * What a read that shows nothing ran into: no value at the path, or a `null` part way along it,
 * such as `/derived/topic` when the formula that picks the topic matched no record.
 */
export type WidgetReadFound =
	{ readonly kind: 'nothing' } | { readonly kind: 'null'; readonly at: string };

/**
 * What a person would see wrong in a widget, whatever it was built for (ADR 0043). `element` is
 * the layout key, `at` the prop (or `repeat` and `visible`) that reads.
 *
 * Two classes, which the inspection service acts on differently. A structural fault is one the
 * layout can never show, whatever its data: `member-syntax`, `undeclared-root`, `unwritable`,
 * `unclosed-template` and `cycle`. Every other kind describes a value that is nothing, empty or unused right
 * now, which can be right, and is reported with what the widget shows.
 */
export type WidgetFinding =
	/** A read that shows nothing on the current data: a value not there yet, or a `null`. */
	| {
			readonly kind: 'unresolved';
			readonly element: string;
			readonly at: string;
			readonly read: string;
			readonly found: WidgetReadFound;
	  }
	/** A pointer written with the formula language's `.field`, which a pointer reads as a key. */
	| {
			readonly kind: 'member-syntax';
			readonly element: string;
			readonly at: string;
			readonly pointer: string;
			readonly intended: string;
	  }
	/** A read of `/derived/<name>` or `/sources/<name>` that the layout does not declare. */
	| {
			readonly kind: 'undeclared-root';
			readonly element: string;
			readonly at: string;
			readonly pointer: string;
			readonly root: 'derived' | 'sources';
			readonly declared: readonly string[];
	  }
	/** A part that holds itself through its children: `loop` runs from it back to it. */
	| {
			readonly kind: 'cycle';
			readonly element: string;
			readonly loop: readonly string[];
	  }
	/** A read of a data key the data lacks and that no input or action in the layout writes. */
	| {
			readonly kind: 'unwritable';
			readonly element: string;
			readonly at: string;
			readonly pointer: string;
			readonly key: string;
	  }
	/** A formula that fails on the data. */
	| { readonly kind: 'formula'; readonly name: string; readonly message: string }
	/** A choice whose value is none of its options, so it shows no choice. */
	| {
			readonly kind: 'off-options';
			readonly element: string;
			readonly value: JsonValue;
			readonly first: string;
	  }
	/** A table column, chart series or chart axis whose key no row holds. */
	| {
			readonly kind: 'missing-key';
			readonly element: string;
			/** A read-only table or chart can never show the column; an editable one is filled in. */
			readonly table: 'read-only' | 'editable';
			readonly part: 'column' | 'series' | 'x';
			readonly key: string;
			readonly label: string;
			readonly rowKeys: readonly string[];
	  }
	/** A `$template` with a `${` that never closes, which prints the read itself. */
	| {
			readonly kind: 'unclosed-template';
			readonly element: string;
			readonly at: string;
			readonly text: string;
	  }
	/** Text, a metric or a card body that shows nothing although nothing failed to read. */
	| {
			readonly kind: 'blank';
			readonly element: string;
			readonly what: 'text' | 'metric' | 'card-body';
	  }
	/** A table or chart with no rows on the current data. */
	| { readonly kind: 'no-rows'; readonly element: string }
	/** Markdown in plain widget text, which prints its marks as typed. */
	| {
			readonly kind: 'markdown';
			readonly element: string;
			readonly at: string;
			readonly text: string;
	  }
	/** A choice, slider or number whose every other value leaves the rest of the widget as it was. */
	| {
			readonly kind: 'dead-control';
			readonly element: string;
			readonly label: string;
			readonly pointer: string;
	  };

/** One element as a person sees it on the current data, in brief. */
export interface WidgetShownElement {
	readonly element: string;
	readonly type: string;
	readonly shows: string;
}

/**
 * What a widget shows on its current data: each element a person sees, in order, and the faults
 * a person would notice that do not refuse a write. A tool returns it so an agent sees its widget
 * the way a person opens it.
 */
export interface WidgetShows {
	readonly elements: readonly WidgetShownElement[];
	readonly findings: readonly WidgetReportedFinding[];
}

/**
 * What a widget shows, as a tool reports it after a write it cannot undo: the report, or why it
 * could not be read. The widget is saved either way.
 */
export type WidgetReport =
	| { readonly kind: 'shows'; readonly shows: WidgetShows }
	| { readonly kind: 'failure'; readonly reason: string };

/** A finding with the words that tell an author what to do about it. */
export interface WidgetReportedFinding {
	readonly finding: WidgetFinding;
	readonly says: string;
}

/**
 * A control moved to each of its other values, for the dead-control check. The caller works out
 * each moved data's state with the formula rule and hands them back.
 */
export interface WidgetControlProbe {
	readonly element: string;
	readonly label: string;
	readonly pointer: string;
	readonly moved: readonly WidgetData[];
}

/**
 * The element type the view puts in place of a part whose reads find nothing, so the part states
 * what failed instead of showing blank (ADR 0043). It is not a catalog component: no layout is
 * saved with it, and the renderer's fallback draws it as the widget's problem state.
 */
export const WIDGET_PROBLEM_TYPE = '__problem';

/** Whether the rows of the widget's workspace sources are known where it is inspected. */
export type WidgetSourcesKnown = 'known' | 'unknown';

/** A patch result before the write-input boundary has validated its shape. */
export type WidgetCandidate = Omit<Widget, 'layout' | 'data'> & {
	readonly layout: JsonValue;
	readonly data: JsonValue;
};
export type WidgetProposal =
	| { readonly kind: 'candidate'; readonly change: 'rename'; readonly widget: Widget }
	| {
			readonly kind: 'candidate';
			readonly change: 'data' | 'layout';
			readonly widget: WidgetCandidate;
	  }
	| { readonly kind: 'invalid'; readonly issues: readonly WidgetIssue[] };
export type WidgetCandidateRead =
	| { readonly kind: 'read'; readonly widget: Widget; readonly issues: readonly WidgetIssue[] }
	| { readonly kind: 'invalid'; readonly issues: readonly WidgetIssue[] };
export interface WidgetCandidateReader {
	read(candidate: WidgetCandidate, catalog: WidgetCatalog): WidgetCandidateRead;
}

export type WidgetEditorRead =
	| { readonly kind: 'read'; readonly content: WidgetContent }
	| { readonly kind: 'invalid'; readonly issues: readonly WidgetIssue[] };
/** Reads the JSON editor's one document, `{ "layout": …, "data": … }`, under a title. */
export interface WidgetEditorReader {
	read(title: string, text: string): WidgetEditorRead;
}
export type WidgetEditorPreview =
	| { readonly kind: 'ready'; readonly changes: readonly WidgetChange[]; readonly preview: Widget }
	| { readonly kind: 'invalid'; readonly issues: readonly WidgetIssue[] };

/** Schema text resolved at the catalog boundary before domain presentation. */
export interface WidgetCatalogDescription {
	readonly version: number;
	readonly components: Readonly<
		Record<
			string,
			{
				readonly description: string;
				readonly slots: readonly string[];
				readonly propsSchema: string;
			}
		>
	>;
}
export interface WidgetCatalogReader {
	readCatalog(catalog: WidgetCatalog): WidgetCatalogDescription;
}

export interface WidgetSourceRecords {
	readonly projectId: ProjectId;
	readonly today: LocalDate;
	readonly todos: readonly Pick<
		Todo,
		| 'id'
		| 'projectId'
		| 'title'
		| 'status'
		| 'responsibility'
		| 'priority'
		| 'category'
		| 'dueDate'
		| 'deletedAt'
	>[];
	readonly notes: readonly Pick<
		NoteSummary,
		'id' | 'projectId' | 'title' | 'kind' | 'isPinned' | 'archivedAt' | 'updatedAt'
	>[];
}

export type WidgetTrashAction = 'archive' | 'restore' | 'delete';

/** What someone typed to find a widget, and how to read it. */
export interface WidgetSearchPattern {
	readonly text: string;
	readonly regex: boolean;
	readonly caseSensitive: boolean;
}

/**
 * Where a pattern was found in a widget: its name, or a line of what it shows. An empty pattern
 * matches every widget by name. A regular expression that does not compile is a failure.
 */
export type WidgetSearchMatch =
	| { readonly kind: 'name' }
	| { readonly kind: 'content'; readonly line: string }
	| { readonly kind: 'none' }
	| { readonly kind: 'failure'; readonly message: string };

/** A live widget with the name of its project, as the palette and search list it. */
export interface WidgetEntry {
	readonly widget: Widget;
	readonly projectName: string;
}

/** A widget a search found, and where. */
export interface WidgetSearchHit extends WidgetEntry {
	readonly match: Extract<WidgetSearchMatch, { kind: 'name' | 'content' }>;
}

/** What a search of the widgets found, or why the pattern could not be searched. */
export type WidgetSearchResult =
	| { readonly kind: 'hits'; readonly hits: readonly WidgetSearchHit[] }
	| { readonly kind: 'failure'; readonly message: string };

/** A live note that embeds a widget. */
export interface WidgetPlacement {
	readonly noteId: NoteId;
	readonly title: string;
}

/**
 * Which notes embed each widget, as this device knows them. Until every note is on the device
 * the answer is unknown, never "in no note".
 */
export type WidgetPlacements =
	| {
			readonly kind: 'known';
			readonly notes: ReadonlyMap<WidgetId, readonly WidgetPlacement[]>;
	  }
	| { readonly kind: 'unknown' };

/**
 * One change a person is asked to approve, named in the words the widget itself shows.
 *
 * A changed value carries both ends, so it reads as "Monthly deposit 250 → 400". An added or
 * removed part carries only the end that exists. A part that changed in a way no single value
 * states (children reordered, visibility rewired) is `edited`: it is named, never given a value.
 */
export type WidgetValueChange =
	| { readonly kind: 'changed'; readonly label: string; readonly from: string; readonly to: string }
	/**
	 * A part that read something worked out from the data, said in words ("the formula
	 * “total”"), and now shows `to`. The old side is a description, not a value that is replaced.
	 */
	| { readonly kind: 'rewired'; readonly label: string; readonly from: string; readonly to: string }
	| { readonly kind: 'added'; readonly label: string; readonly value: string }
	| { readonly kind: 'removed'; readonly label: string; readonly value: string }
	/**
	 * A setting that read something worked out from the data, said in words, and is now gone.
	 * Like `rewired`, its old side is a description, not a value that is removed.
	 */
	| { readonly kind: 'unwired'; readonly label: string; readonly from: string }
	| { readonly kind: 'edited'; readonly label: string }
	/** A part told as a whole, when its items cannot be told apart: "Rows  3 removed, 2 added". */
	| { readonly kind: 'described'; readonly label: string; readonly says: string };

/**
 * One step from the stored data to the proposed data, as a data diff accounts for it. Pointers
 * (`at`, `list`) address the proposed data. `remove` names a position in the stored list;
 * `order` lists the stored positions of the kept items in their proposed order; `insert` places
 * a value at its proposed position once the kept items stand in that order.
 */
export type WidgetDataEdit =
	| { readonly op: 'set'; readonly at: string; readonly value: JsonValue }
	| { readonly op: 'unset'; readonly at: string }
	| {
			readonly op: 'insert';
			readonly list: string;
			readonly index: number;
			readonly value: JsonValue;
	  }
	| { readonly op: 'remove'; readonly list: string; readonly index: number }
	| { readonly op: 'order'; readonly list: string; readonly kept: readonly number[] }
	| { readonly op: 'whole'; readonly at: string; readonly value: JsonValue };

/** A row of a data diff, with the edits it stands for, so the rows account for the whole change. */
export type WidgetDataChange = WidgetValueChange & { readonly edits: readonly WidgetDataEdit[] };

/** Whether a refused proposal would have created a widget or changed one. */
export type WidgetProposalAction = 'create' | 'edit';
