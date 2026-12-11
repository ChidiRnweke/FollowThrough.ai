import '../../../../routes/layout.css';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { widgetTemplates, type Widget } from '$lib/models/widgets';
import { offlineWorkspace } from '$lib/testing/workspace/fixtures/workspace';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import { memberSyntaxGuide } from '$lib/testing/widgets/fixtures/guides';
import {
	noteBuilder,
	projectBuilder,
	testNoteId,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import Toaster from '$lib/components/ui/sonner/sonner.svelte';
import WidgetGallery from './widget-gallery.svelte';

const project = projectBuilder({ id: testProjectId(), name: 'Household finances' });

/** A note that embeds the given widgets, as the editor stores them. */
const noteEmbedding = (id: number, title: string, widgets: readonly Widget[]) =>
	noteBuilder({
		id: testNoteId(id),
		projectId: project.id,
		title,
		document: {
			type: 'doc',
			content: widgets.map((widget) => ({
				type: 'widgetNode' as const,
				attrs: { widgetId: widget.id }
			}))
		}
	});

/** A decision log with 140 rows: far taller than any tile. */
const ledger = widgetBuilder({
	id: testWidgetId(9),
	projectId: project.id,
	title: 'Transactions 2026',
	layout: widgetTemplates.decisions.layout,
	data: {
		title: 'Transactions 2026',
		decisions: Array.from({ length: 140 }, (_, index) => ({
			decision: `Payment ${index + 1}`,
			owner: 'Joint account',
			date: '2026-01-02'
		}))
	},
	updatedAt: '2026-12-01T09:00:00.000Z' as typeof testNow
});
const savings = widgetBuilder({
	id: testWidgetId(1),
	projectId: project.id,
	title: 'Savings simulator',
	layout: widgetTemplates.savings.layout,
	data: widgetTemplates.savings.data,
	updatedAt: '2026-12-10T09:00:00.000Z' as typeof testNow
});
const firstChecklist = widgetBuilder({
	id: testWidgetId(2),
	projectId: project.id,
	updatedAt: '2026-12-08T09:00:00.000Z' as typeof testNow
});
const secondChecklist = widgetBuilder({
	id: testWidgetId(3),
	projectId: project.id,
	updatedAt: '2026-12-02T09:00:00.000Z' as typeof testNow
});

let fixture: Awaited<ReturnType<typeof offlineWorkspace>>;
let version = 0n;
const store = async (...records: Parameters<typeof fixture.store>[0][]) => {
	for (const record of records) await fixture.store(record, ++version);
};

beforeEach(async () => {
	await page.viewport(1280, 900);
	fixture = await offlineWorkspace(noteBuilder().userId);
	await store(
		{ type: 'projects', value: project },
		{ type: 'widgets', value: savings },
		{ type: 'widgets', value: firstChecklist },
		{ type: 'widgets', value: secondChecklist },
		{ type: 'widgets', value: ledger },
		{ type: 'notes', value: noteEmbedding(1, 'Planning note', [savings, firstChecklist]) },
		{ type: 'notes', value: noteEmbedding(2, 'Monthly budget review', [savings, ledger]) }
	);
});
afterEach(() => fixture.workspace.stop());

const gallery = () =>
	render(WidgetGallery, {
		projectId: project.id,
		graph: fixture.graph,
		onopen: () => undefined
	});

const box = (element: Element) => element.getBoundingClientRect();

const tile = (widget: Widget) =>
	document.querySelector<HTMLElement>(`[data-widget-tile="${widget.id}"]`)!;

describe('Gallery tiles show the whole widget', () => {
	it('draws every part of a widget shorter than the cap, unclipped', async () => {
		const screen = await gallery();
		await expect.element(screen.getByText('Third step').first()).toBeInTheDocument();
		const preview = tile(firstChecklist).querySelector<HTMLElement>(
			'[data-slot="widget-preview"]'
		)!;
		await expect
			.poll(() => {
				const frame = preview
					.querySelector('[data-slot="widget-tile-frame"]')!
					.getBoundingClientRect();
				const shown = preview.querySelector('.relative')!.getBoundingClientRect();
				return Math.abs(frame.bottom - shown.bottom) < 1 && !preview.hasAttribute('data-cut');
			})
			.toBe(true);
	});

	it('stops a taller widget between two table rows and says the rest is on its page', async () => {
		const screen = await gallery();
		const preview = () => tile(ledger).querySelector<HTMLElement>('[data-slot="widget-preview"]')!;
		await expect.poll(() => preview().hasAttribute('data-cut')).toBe(true);
		await expect
			.element(screen.getByLabelText('Open Transactions 2026').getByText('Continues below'))
			.toBeVisible();
		const shown = preview().querySelector('.relative')!.getBoundingClientRect();
		const sliced = [...preview().querySelectorAll('tr')]
			.map((row) => row.getBoundingClientRect())
			.filter((row) => row.top < shown.bottom - 0.5 && row.bottom > shown.bottom + 0.5);
		expect({ height: Math.round(shown.height) <= 480, sliced: sliced.length }).toEqual({
			height: true,
			sliced: 0
		});
	});

	it('takes no focus inside a preview: the tile link and its actions are the only stops', async () => {
		await gallery();
		await expect
			.poll(() => tile(savings).querySelectorAll('[data-slot="widget-view"]').length)
			.toBe(1);
		const stops = [...tile(savings).querySelectorAll<HTMLElement>('a, button, input, [tabindex]')]
			.filter((element) => !element.closest('[inert]'))
			.map((element) => element.getAttribute('aria-label'));
		expect(stops).toEqual(['Open Savings simulator', 'Actions for Savings simulator']);
	});
});

describe('A tile names its widget once', () => {
	// The band inside the preview printed the title a second time, above the caption that already
	// named it. The preview is the widget's body; the caption under it is the one title.
	it('shows the title once, under the preview, at the body size, and no band', async () => {
		const screen = await gallery();
		await expect
			.poll(() => tile(savings).querySelectorAll('[data-slot="widget-view"]').length)
			.toBe(1);
		const named = [...tile(savings).querySelectorAll('*')].filter(
			(element) =>
				element.children.length === 0 && element.textContent?.trim() === 'Savings simulator'
		);
		const preview = tile(savings).querySelector('[data-slot="widget-preview"]')!;
		expect({
			bands: tile(savings).querySelectorAll('[data-slot="widget-band"]').length,
			named: named.length,
			below: box(named[0]!).top >= box(preview).bottom,
			size: getComputedStyle(named[0]!).fontSize,
			label: screen.getByRole('link', { name: 'Open Savings simulator' }).elements().length
		}).toEqual({ bands: 0, named: 1, below: true, size: '14px', label: 1 });
	});

	it('says what the widget holds before where it is embedded', async () => {
		const screen = await gallery();
		await expect
			.element(
				screen.getByText(
					'4 inputs, 2 figures, a chart and a table · In Planning note and 1 more · Updated 10 Dec'
				)
			)
			.toBeVisible();
	});
});

describe('A tile of a widget with a structural fault', () => {
	it('shows the fault where the part would be, and offers no fix it cannot carry out', async () => {
		const faulty = widgetBuilder({
			...memberSyntaxGuide,
			id: testWidgetId(8),
			projectId: project.id,
			title: 'Returns guide',
			updatedAt: '2026-12-11T09:00:00.000Z' as typeof testNow
		});
		await store({ type: 'widgets', value: faulty });
		const screen = await gallery();
		await expect
			.poll(() => tile(faulty).querySelector('[data-slot="widget-problem"]') !== null)
			.toBe(true);
		const stops = [...tile(faulty).querySelectorAll<HTMLElement>('a, button, input, [tabindex]')]
			.filter((element) => !element.closest('[inert]'))
			.map((element) => element.getAttribute('aria-label'));
		expect({
			fix: screen.getByRole('button', { name: 'Change with agent' }).elements().length,
			stops
		}).toEqual({ fix: 0, stops: ['Open Returns guide', 'Actions for Returns guide'] });
	});
});

describe('Each tile is told apart and acted on without hovering', () => {
	it('says where each same-named widget is embedded and when it changed', async () => {
		const screen = await gallery();
		await expect
			.element(screen.getByText('A list, an input and a button · In Planning note · Updated 8 Dec'))
			.toBeVisible();
		await expect
			.element(screen.getByText('A list, an input and a button · Not in a note · Updated 2 Dec'))
			.toBeVisible();
	});

	it('counts the other notes that embed a widget', async () => {
		const screen = await gallery();
		await expect
			.element(screen.getByText(/In Planning note and 1 more · Updated 10 Dec$/))
			.toBeVisible();
	});

	it('shows the actions button at rest, at least 32px square', async () => {
		const screen = await gallery();
		const button = screen.getByRole('button', { name: 'Actions for Savings simulator' });
		await expect.element(button).toBeVisible();
		const box = button.element().getBoundingClientRect();
		expect({
			opacity: getComputedStyle(button.element()).opacity,
			size: box.width >= 32 && box.height >= 32
		}).toEqual({ opacity: '1', size: true });
	});

	it('offers Open, Rename and Move to trash', async () => {
		const screen = await gallery();
		await screen.getByRole('button', { name: 'Actions for Savings simulator' }).click();
		await expect
			.poll(() =>
				[...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim())
			)
			.toEqual(['Open', 'Rename', 'Move to trash']);
	});
});

describe('Search covers names and contents', () => {
	it('finds a widget by a word it shows, not only by its name', async () => {
		const screen = await gallery();
		await screen.getByPlaceholder('Search widget names and contents').fill('payment 140');
		await expect.poll(() => document.querySelectorAll('[data-widget-tile]').length).toBe(1);
		await expect.element(screen.getByText('Transactions 2026').first()).toBeVisible();
	});

	it('says when nothing matches and clears the search', async () => {
		const screen = await gallery();
		await screen.getByPlaceholder('Search widget names and contents').fill('tax 2025');
		await expect.element(screen.getByText('No widget matches “tax 2025”.')).toBeVisible();
		await screen.getByRole('button', { name: 'Clear search' }).click();
		await expect.poll(() => document.querySelectorAll('[data-widget-tile]').length).toBe(4);
	});
});

describe('Moving to the trash', () => {
	it('says so with Undo and keeps focus in the grid', async () => {
		render(Toaster, {});
		const screen = await gallery();
		await screen.getByRole('button', { name: 'Actions for Savings simulator' }).click();
		await page.getByRole('menuitem', { name: 'Move to trash' }).click();
		await expect.element(page.getByText('Moved “Savings simulator” to the trash.')).toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Undo' })).toBeVisible();
		await expect
			.poll(() => document.activeElement?.getAttribute('aria-label'))
			.toBe('Open Checklist');
	});

	it('links to the trash once a widget is in it', async () => {
		await store({
			type: 'widgets',
			value: widgetBuilder({ id: testWidgetId(7), projectId: project.id, archivedAt: testNow })
		});
		const screen = await gallery();
		await expect.element(screen.getByRole('link', { name: 'Trash · 1 widget' })).toBeVisible();
	});
});

describe('Creating from the chooser', () => {
	// The toast said the widget was made and nothing else moved: the person had to find the new
	// tile. The toast offers Open, focus lands on the new tile, and the page stays the gallery.
	const createStatusBoard = async () => {
		render(Toaster, {});
		const opened: string[] = [];
		const screen = await render(WidgetGallery, {
			projectId: project.id,
			graph: fixture.graph,
			onopen: (widget: Widget) => void opened.push(widget.title)
		});
		await screen.getByRole('button', { name: 'New widget' }).first().click();
		await page.getByRole('option', { name: /^Status board/ }).click();
		await page
			.getByRole('dialog', { name: 'New widget' })
			.getByRole('textbox', { name: 'Name', exact: true })
			.fill('Launch board');
		await page.getByRole('button', { name: 'Create widget' }).click();
		await expect
			.element(page.getByText('Created “Launch board” in Household finances.'))
			.toBeVisible();
		return opened;
	};

	it('moves focus to the new tile', async () => {
		await createStatusBoard();
		await expect
			.poll(() => document.activeElement?.getAttribute('aria-label'))
			.toBe('Open Launch board');
	});

	it('offers Open in the toast, which opens the new widget', async () => {
		const opened = await createStatusBoard();
		await page.getByRole('button', { name: 'Open', exact: true }).click();
		expect(opened).toEqual(['Launch board']);
	});
});
