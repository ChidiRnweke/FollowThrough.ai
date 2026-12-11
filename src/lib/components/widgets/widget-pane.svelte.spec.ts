import '../../../routes/layout.css';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { widgetTemplates } from '$lib/models/widgets';
import { offlineWorkspace } from '$lib/testing/workspace/fixtures/workspace';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import {
	noteBuilder,
	projectBuilder,
	testNoteId,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import WidgetPane from './widget-pane.svelte';

const project = projectBuilder({ id: testProjectId(), name: 'Household finances' });
const longTitle =
	'Quarterly household budget reconciliation and tax-receipt tracking sheet for the joint account';
const checklist = widgetBuilder({ id: testWidgetId(1), projectId: project.id });
const trashed = widgetBuilder({
	id: testWidgetId(2),
	projectId: project.id,
	title: 'Old checklist',
	archivedAt: '2026-12-10T09:00:00.000Z' as typeof checklist.createdAt
});
const status = widgetBuilder({
	id: testWidgetId(3),
	projectId: project.id,
	title: longTitle,
	layout: widgetTemplates.status.layout,
	data: { ...widgetTemplates.status.data, title: longTitle }
});
const planning = noteBuilder({
	id: testNoteId(1),
	projectId: project.id,
	title: 'Planning note',
	document: {
		type: 'doc',
		content: [checklist, trashed].map((widget) => ({
			type: 'widgetNode' as const,
			attrs: { widgetId: widget.id }
		}))
	}
});

let fixture: Awaited<ReturnType<typeof offlineWorkspace>>;
let version = 0n;
beforeEach(async () => {
	await page.viewport(1280, 900);
	fixture = await offlineWorkspace(noteBuilder().userId);
	for (const record of [
		{ type: 'projects' as const, value: project },
		{ type: 'widgets' as const, value: checklist },
		{ type: 'widgets' as const, value: trashed },
		{ type: 'widgets' as const, value: status },
		{ type: 'notes' as const, value: planning }
	])
		await fixture.store(record, ++version);
});
afterEach(() => fixture.workspace.stop());

const open = (widgetId = checklist.id) => render(WidgetPane, { widgetId, graph: fixture.graph });

describe('The header carries the one title', () => {
	it('renames the widget in place, and the title its layout reads follows', async () => {
		const screen = await open();
		await screen.getByRole('button', { name: 'Rename widget' }).click();
		const field = screen.getByLabelText('Widget name');
		await field.fill('Month-end checklist');
		await userEvent.keyboard('{Enter}');
		await expect
			.element(screen.getByRole('heading', { level: 1, name: 'Month-end checklist' }))
			.toBeVisible();
		await expect
			.poll(() => {
				const widget = fixture.graph.views.widget(checklist.id);
				return [widget?.title, widget?.data.title];
			})
			.toEqual(['Month-end checklist', 'Month-end checklist']);
	});

	it('keeps a name given elsewhere when Enter is pressed in the untouched rename field', async () => {
		const screen = await open();
		await screen.getByRole('button', { name: 'Rename widget' }).click();
		await expect.element(screen.getByLabelText('Widget name')).toBeVisible();
		await fixture.store(
			{ type: 'widgets', value: { ...checklist, title: 'Renamed by the agent' } },
			++version
		);
		await expect
			.poll(() => fixture.graph.views.widget(checklist.id)?.title)
			.toBe('Renamed by the agent');
		await screen.getByLabelText('Widget name').click();
		await userEvent.keyboard('{Enter}');
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(fixture.graph.views.widget(checklist.id)?.title).toBe('Renamed by the agent');
	});

	it('offers rename beside the title at rest; the button starts the edit and Escape cancels it', async () => {
		const screen = await open();
		const rename = screen.getByRole('button', { name: 'Rename widget' });
		const box = rename.element().getBoundingClientRect();
		expect({
			opacity: getComputedStyle(rename.element()).opacity,
			target: box.width >= 32 && box.height >= 32
		}).toEqual({ opacity: '1', target: true });
		await rename.click();
		const field = screen.getByLabelText('Widget name');
		await expect.element(field).toHaveFocus();
		await field.fill('Not this name');
		await userEvent.keyboard('{Escape}');
		await expect.element(screen.getByLabelText('Widget name')).not.toBeInTheDocument();
		await expect
			.element(screen.getByRole('heading', { level: 1 }))
			.toHaveTextContent(checklist.title);
		expect(fixture.graph.views.widget(checklist.id)?.title).toBe(checklist.title);
	});

	it('wraps a long title at 390px instead of cutting it off', async () => {
		await page.viewport(390, 844);
		const screen = await open(status.id);
		const heading = screen.getByRole('heading', { level: 1 });
		await expect.element(heading).toHaveTextContent(longTitle);
		const element = heading.element();
		expect({
			overflow: element.scrollWidth <= element.clientWidth,
			lines: element.getBoundingClientRect().height > 40
		}).toEqual({ overflow: true, lines: true });
	});

	it('puts Change with agent first in the one menu at 390px', async () => {
		await page.viewport(390, 844);
		const screen = await open();
		await screen.getByRole('button', { name: 'Actions for Checklist' }).click();
		await expect
			.poll(() =>
				[...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim())
			)
			.toEqual(['Change with agent', 'Edit JSON', 'Copy link', 'Move to trash']);
	});
});

describe('The status line stays', () => {
	it('says the widget is saved and which notes show it, and keeps saying it', async () => {
		const screen = await open();
		await expect.element(screen.getByText('Saved · In Planning note')).toBeVisible();
		await new Promise((resolve) => setTimeout(resolve, 600));
		await expect.element(screen.getByText('Saved · In Planning note')).toBeVisible();
	});

	it('says a change made offline is saved on this device, and keeps saying it', async () => {
		const screen = await open();
		await screen.getByRole('checkbox').first().click();
		await expect.element(screen.getByText('Saved on this device · In Planning note')).toBeVisible();
		await new Promise((resolve) => setTimeout(resolve, 600));
		await expect.element(screen.getByText('Saved on this device · In Planning note')).toBeVisible();
	});
});

describe('A widget in the trash', () => {
	it('opens read-only under a notice that restores it', async () => {
		const screen = await open(trashed.id);
		await expect
			.element(
				screen.getByText('This widget is in the trash. It cannot be changed until you restore it.')
			)
			.toBeVisible();
		await expect
			.element(screen.getByText('In the trash since 10 Dec · Shown as a placeholder in 1 note'))
			.toBeVisible();
		await expect.element(screen.getByRole('checkbox').first()).toBeDisabled();
		await expect
			.element(screen.getByRole('button', { name: 'Change with agent' }))
			.not.toBeInTheDocument();
		// One read-only treatment: the disabled controls, with no fade laid over the whole widget.
		const body = document.querySelector<HTMLElement>('[data-slot="widget-page-body"]')!;
		const fades: string[] = [];
		for (let node: HTMLElement | null = body; node; node = node.parentElement)
			if (getComputedStyle(node).opacity !== '1') fades.push(node.dataset.slot ?? node.tagName);
		expect(fades).toEqual([]);
		await screen.getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => fixture.graph.views.widget(trashed.id)?.archivedAt).toBeUndefined();
	});
});

describe('Edit JSON', () => {
	it('names each problem in plain words on its line, with a way to go there', async () => {
		const screen = await open();
		await screen.getByRole('button', { name: 'Actions for Checklist' }).click();
		await page.getByRole('menuitem', { name: 'Edit JSON' }).click();
		const field = screen.getByLabelText('Widget JSON');
		const text = (field.element() as HTMLTextAreaElement).value;
		await field.fill(text.replace('"type": "Stack"', '"type": "Timeline"'));
		await expect.element(screen.getByText('Unsaved changes')).toBeVisible();
		await expect
			.element(
				screen.getByText('“Timeline” is not a widget component, so this element cannot be shown.')
			)
			.toBeVisible();
		const line = text.split('\n').findIndex((entry) => entry.includes('"type": "Stack"')) + 1;
		await expect.element(screen.getByRole('button', { name: `Go to line ${line}` })).toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
	});
});

describe('A widget that does not exist', () => {
	it('says so and does not offer to try again', async () => {
		fixture.environment.online = true;
		fixture.resources.setOnline(true);
		const screen = await open(testWidgetId(99));
		await expect.element(screen.getByRole('heading', { name: 'Widget not found' })).toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
	});
});

describe('A change made elsewhere', () => {
	it('shows a newer version from sync on the open page', async () => {
		const screen = await open();
		await expect.element(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Checklist');
		await fixture.store(
			{ type: 'widgets', value: { ...checklist, title: 'Renamed by the agent' } },
			++version
		);
		await expect
			.element(screen.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Renamed by the agent');
	});

	it('waits while a tick of its own is still being written, as an embed does', async () => {
		const screen = await open();
		const [first] = widgetTemplates.checklist.data.items;
		const box = screen.getByRole('checkbox', { name: first!.label });
		await expect.element(box).not.toBeChecked();
		const held = fixture.replica.pauseTransaction();
		await box.click();
		await held.started;
		await fixture.store(
			{ type: 'widgets', value: { ...checklist, title: 'Renamed by the agent', dataRevision: 2 } },
			++version
		);
		await new Promise((resolve) => setTimeout(resolve, 100));
		const checked = box.element().getAttribute('aria-checked');
		held.release();
		expect(checked).toBe('true');
	});

	it('keeps Edit JSON from writing the opened text over a tick made since it opened', async () => {
		const screen = await open();
		await screen.getByRole('button', { name: 'Actions for Checklist' }).click();
		await page.getByRole('menuitem', { name: 'Edit JSON' }).click();
		await expect.element(screen.getByLabelText('Widget JSON')).toBeVisible();
		// Another surface, a note in a split pane, ticks the first item.
		const note = fixture.graph.workspace.capture({ type: 'widgets', id: [checklist.id] })!;
		await note.stage({
			kind: 'editWidget',
			widgetId: checklist.id,
			change: { kind: 'data', patch: [{ op: 'replace', path: '/items/0/done', value: true }] }
		});
		await expect.element(screen.getByText(/Changed since you opened it/)).toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
		await screen.getByRole('button', { name: 'Reload' }).click();
		await expect
			.poll(() => (screen.getByLabelText('Widget JSON').element() as HTMLTextAreaElement).value)
			.toContain('"done": true');
		expect(fixture.graph.views.widget(checklist.id)?.data.items).toEqual([
			{ ...widgetTemplates.checklist.data.items[0], done: true },
			...widgetTemplates.checklist.data.items.slice(1)
		]);
	});
});
