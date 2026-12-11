import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { userEvent } from 'vitest/browser';
import type { WidgetChange } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { widgetTemplates } from '$lib/models/widgets';
import { memberSyntaxGuide, topicButtonsGuide } from '$lib/testing/widgets/fixtures/guides';
import WidgetView from './widget-view.svelte';

/** These widgets read no workspace data. */
const noSources = { kind: 'rows', rows: {} } as const;

describe('Widget view', () => {
	it('hands a ticked checkbox over as one data change at that item', async () => {
		const changes: WidgetChange[] = [];
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({ dataRevision: 5 }),
			onChange: async (change) => {
				changes.push(change);
				return { kind: 'staged' };
			}
		});
		await screen.getByRole('checkbox').nth(1).click();
		await expect
			.poll(() => changes)
			.toEqual([
				{
					kind: 'data',
					patch: [{ op: 'replace', path: '/items/1/done', value: true }]
				}
			]);
	});
	it('shows the widget read-only without a change handler', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder()
		});
		await expect.element(screen.getByRole('checkbox').first()).toBeDisabled();
	});
	it('offers Change with agent beside a part it cannot show, where the widget can change', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			onChange: async () => ({ kind: 'staged' }),
			widget: widgetBuilder({
				layout: { root: 'gone', elements: { gone: { type: 'Gauge', props: {}, children: [] } } }
			})
		});
		await expect.element(screen.getByRole('button', { name: 'Change with agent' })).toBeVisible();
	});
	it('names an element the catalog no longer has instead of dropping it', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({
				layout: { root: 'gone', elements: { gone: { type: 'Gauge', props: {}, children: [] } } }
			})
		});
		await expect.element(screen.getByText(/uses a Gauge element/)).toBeVisible();
	});
});

describe('Widget view typing', () => {
	it('hands a burst of typing over as one data change after a pause', async () => {
		const changes: WidgetChange[] = [];
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({
				layout: widgetTemplates.progress.layout,
				data: widgetTemplates.progress.data
			}),
			onChange: async (change) => {
				changes.push(change);
				return { kind: 'staged' };
			}
		});
		await screen.getByLabelText('Note').fill('Waiting on legal');
		await expect
			.poll(() => changes)
			.toEqual([
				{ kind: 'data', patch: [{ op: 'replace', path: '/note', value: 'Waiting on legal' }] }
			]);
	});
	it('shows a badge only while its rule holds', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({
				layout: widgetTemplates.status.layout,
				data: widgetTemplates.status.data
			})
		});
		await expect.poll(() => screen.getByText('Needs attention').elements().length).toBe(1);
	});
});

describe('Widget view formulas', () => {
	const savings = () =>
		widgetBuilder({ layout: widgetTemplates.savings.layout, data: widgetTemplates.savings.data });
	it('shows a value worked out from the data', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: savings()
		});
		await expect.element(screen.getByText('129,885')).toBeVisible();
	});
	it('works the value out again as a control changes the data', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: savings(),
			onChange: async () => ({ kind: 'staged' })
		});
		await screen.getByLabelText('Monthly deposit').fill('0');
		await expect.element(screen.getByText('27,126')).toBeVisible();
	});
	it('hands over only the data, never the computed values', async () => {
		const changes: WidgetChange[] = [];
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: savings(),
			onChange: async (change) => {
				changes.push(change);
				return { kind: 'staged' };
			}
		});
		await screen.getByLabelText('Starting amount').fill('5000');
		await expect
			.poll(() => changes)
			.toEqual([{ kind: 'data', patch: [{ op: 'replace', path: '/start', value: 5000 }] }]);
	});
	it('says which formula failed and why', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({
				layout: { ...widgetTemplates.blank.layout, derived: { ratio: '@/a / @/b' } },
				data: { ...widgetTemplates.blank.data, a: 1, b: 0 }
			})
		});
		await expect.element(screen.getByText('ratio: Division by zero')).toBeVisible();
	});
});

describe('Widget view buttons', () => {
	it('adds the typed item to the list when Add is pressed', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder(),
			onChange: async () => ({ kind: 'staged' })
		});
		await screen.getByLabelText('New item').fill('Fourth step');
		await screen.getByRole('button', { name: 'Add' }).click();
		await expect.element(screen.getByText('Fourth step')).toBeVisible();
	});
	it('keeps Add off while nothing is typed', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder(),
			onChange: async () => ({ kind: 'staged' })
		});
		await expect.element(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
	});
});

describe('Widget view parts that read nothing', () => {
	// The production guide read `/derived/topic.rows` and showed a quiet empty table and blank
	// text. A stored widget with that fault still renders, with each such part stating it.
	it('states in place what a part reads and the pointer it meant', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({ ...memberSyntaxGuide }),
			onChange: async () => ({ kind: 'staged' })
		});
		await expect
			.element(
				screen.getByText(
					'/derived/topic.rows finds nothing; $state takes a JSON pointer: /derived/topic/rows'
				)
			)
			.toBeVisible();
	});

	// The check writes its findings for agents, with names in backticks. A person reads the
	// names as code, not the backticks around them.
	it('shows the names in a finding as code, without the backticks', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({ ...memberSyntaxGuide })
		});
		const said = screen
			.getByText(
				'/derived/topic.rows finds nothing; $state takes a JSON pointer: /derived/topic/rows'
			)
			.first();
		await expect.element(said).toBeVisible();
		expect([...said.element().querySelectorAll('code')].map((code) => code.textContent)).toEqual([
			'/derived/topic.rows',
			'$state',
			'/derived/topic/rows'
		]);
	});

	it('keeps the parts that read their values', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({ ...memberSyntaxGuide })
		});
		await expect.element(screen.getByRole('heading', { name: 'Returns' })).toBeVisible();
	});
});

describe('Widget view repeated buttons', () => {
	// json-render reads an `$item` in an action's params as the item's path. A guide's
	// "one button per topic" then set the path, and pressing a topic picked nothing.
	it('sets the pressed item’s value, as the layout wrote it', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({ ...topicButtonsGuide }),
			onChange: async () => ({ kind: 'staged' })
		});
		await screen.getByRole('button', { name: 'Repairs' }).click();
		await expect.element(screen.getByText('Fix a bike under warranty.')).toBeVisible();
	});
});

describe('Widget view charts', () => {
	const chart = (type: 'LineChart' | 'AreaChart' | 'BarChart', rows: object[]) =>
		widgetBuilder({
			layout: {
				root: 'chart',
				elements: {
					chart: {
						type,
						props: {
							title: 'Spend',
							rows: { $state: '/rows' },
							x: 'month',
							series: [
								{ key: 'food', label: 'Food' },
								{ key: 'rent', label: 'Rent' }
							]
						},
						children: []
					}
				}
			},
			data: { rows: JSON.parse(JSON.stringify(rows)) }
		});
	const months = [
		{ month: 'Jan', food: 300, rent: 900 },
		{ month: 'Feb', food: 280, rent: 900 },
		{ month: 'Mar', food: 320, rent: 950 }
	];
	it('draws a line chart as an svg with one path per series', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: chart('LineChart', months)
		});
		await expect
			.poll(() => screen.container.querySelectorAll('[data-slot="chart"] svg path.lc-path').length)
			.toBe(2);
	});
	it('draws a bar per row and series', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: chart('BarChart', months)
		});
		await expect
			.poll(() => screen.container.querySelectorAll('[data-slot="chart"] svg .lc-bar').length)
			.toBe(6);
	});
	it('names each series in a legend, so colour is not the only key', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: chart('AreaChart', months)
		});
		await expect.element(screen.getByText('Rent')).toBeVisible();
	});
	it('says there is nothing to plot when the rows are empty', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: chart('LineChart', [])
		});
		await expect.element(screen.getByText('Nothing to plot yet.')).toBeVisible();
	});
});

describe('Widget view data table', () => {
	const expenses = () =>
		widgetBuilder({ layout: widgetTemplates.expenses.layout, data: widgetTemplates.expenses.data });
	const recorded = () => {
		const changes: WidgetChange[] = [];
		return {
			changes,
			onChange: async (change: WidgetChange) => {
				changes.push(change);
				return { kind: 'staged' as const };
			}
		};
	};
	it('hands an edited cell over as a change of that cell alone', async () => {
		const { changes, onChange } = recorded();
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: expenses(),
			onChange
		});
		await screen.getByLabelText('Amount, row 3').fill('70');
		await expect
			.poll(() => changes)
			.toEqual([
				{ kind: 'data', patch: [{ op: 'replace', path: '/expenses/2/amount', value: 70 }] }
			]);
	});
	it('totals the rows in the footer as a cell changes', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: expenses(),
			onChange: async () => ({ kind: 'staged' })
		});
		await screen.getByLabelText('Amount, row 1').fill('1000');
		await expect.element(screen.getByRole('cell', { name: '1,246.50' })).toBeVisible();
	});
	it('adds an empty row', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: expenses(),
			onChange: async () => ({ kind: 'staged' })
		});
		await screen.getByRole('button', { name: 'Add expense' }).click();
		await expect.element(screen.getByLabelText('Item, row 4')).toHaveValue('');
	});
	it('removes a row', async () => {
		const { changes, onChange } = recorded();
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: expenses(),
			onChange
		});
		await screen.getByRole('button', { name: 'Remove row 1' }).click();
		await expect
			.poll(() => changes.map((change) => change.kind === 'data' && change.patch[0]?.path))
			.toEqual(['/expenses']);
	});
});

describe('Widget view sliders', () => {
	it('moves a bound value with the keyboard and works the formulas out again', async () => {
		const screen = await render(WidgetView, {
			sources: noSources,
			widget: widgetBuilder({
				layout: widgetTemplates.savings.layout,
				data: { ...widgetTemplates.savings.data, years: 1 }
			}),
			onChange: async () => ({ kind: 'staged' })
		});
		// The thumb takes focus as a person tabs to it; the arrow key then moves it one step.
		const years = screen.getByRole('slider', { name: 'Years' }).element();
		if (years instanceof HTMLElement) years.focus();
		await userEvent.keyboard('{ArrowRight}');
		await expect.element(screen.getByText('Balance after 2 years')).toBeVisible();
	});
});

describe('Widget view sources', () => {
	const dashboard = () =>
		widgetBuilder({
			layout: widgetTemplates.dashboard.layout,
			data: widgetTemplates.dashboard.data
		});
	const todo = (title: string, fields: object = {}) => ({
		id: title,
		title,
		status: 'open',
		statusLabel: 'Open',
		open: true,
		done: false,
		overdue: false,
		waiting: false,
		dueDate: null,
		priority: null,
		category: null,
		...fields
	});
	it('lists the overdue todos its sources show', async () => {
		const screen = await render(WidgetView, {
			widget: dashboard(),
			sources: {
				kind: 'rows',
				rows: {
					todos: [todo('Brief'), todo('Venue', { overdue: true, dueDate: '2026-10-01' })],
					notes: []
				}
			}
		});
		await expect.element(screen.getByRole('cell', { name: 'Venue' })).toBeVisible();
	});
	it('says the workspace is not loaded instead of showing zero', async () => {
		const screen = await render(WidgetView, {
			widget: dashboard(),
			sources: { kind: 'unavailable' }
		});
		await expect
			.element(screen.getByText('This widget shows workspace data, which is not loaded here.'))
			.toBeVisible();
	});
});

describe('Widget view of a stored layout whose parts hold each other', () => {
	// New writes refuse a loop, but a widget stored before the check can still hold one. The
	// renderer must not be handed it: json-render recursed until the stack ran out and its error
	// boundary replaced the group.
	const looping = widgetBuilder({
		layout: {
			root: 'card',
			elements: {
				card: { type: 'Card', props: {}, children: ['intro', 'outer', 'after'] },
				intro: { type: 'Text', props: { text: 'Above the group' }, children: [] },
				outer: { type: 'Stack', props: {}, children: ['inner'] },
				inner: { type: 'Stack', props: {}, children: ['outer'] },
				after: { type: 'Text', props: { text: 'Below the group' }, children: [] }
			}
		},
		data: {}
	});

	it('draws every part once, the looping one without its loop, and lists the loop', async () => {
		const screen = await render(WidgetView, { sources: noSources, widget: looping });
		await expect.element(screen.getByText(/outer holds itself/)).toBeVisible();
		expect({
			groups: screen.container.querySelectorAll('[data-slot="widget-stack"]').length,
			text: ['Above the group', 'Below the group'].map(
				(text) => screen.getByText(text).query() !== null
			)
		}).toEqual({ groups: 2, text: [true, true] });
	});
});
