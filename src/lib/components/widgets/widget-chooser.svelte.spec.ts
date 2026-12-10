import '../../../routes/layout.css';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { offlineWorkspace } from '$lib/testing/workspace/fixtures/workspace';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import {
	noteBuilder,
	projectBuilder,
	testNoteId,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import WidgetChooser, { type WidgetPick } from './widget-chooser.svelte';

const project = projectBuilder({ id: testProjectId(), name: 'Household finances' });
const note = noteBuilder({ id: testNoteId(1), projectId: project.id, title: 'Planning note' });
const existing = widgetBuilder({ id: testWidgetId(1), projectId: project.id, title: 'Month-end' });

let fixture: Awaited<ReturnType<typeof offlineWorkspace>>;
let version = 0n;
beforeEach(async () => {
	await page.viewport(1280, 900);
	fixture = await offlineWorkspace(noteBuilder().userId);
	await fixture.store({ type: 'projects', value: project }, ++version);
	await fixture.store({ type: 'notes', value: note }, ++version);
	await fixture.store({ type: 'widgets', value: existing }, ++version);
});
afterEach(() => fixture.workspace.stop());

const choose = (destination: 'gallery' | 'note') => {
	const picks: WidgetPick[] = [];
	const screen = render(WidgetChooser, {
		open: true,
		projectId: project.id,
		destination: destination === 'note' ? { kind: 'note', noteId: note.id } : { kind: 'gallery' },
		graph: fixture.graph,
		onpick: (pick) => picks.push(pick)
	});
	return { screen, picks };
};

describe('One chooser for a new widget', () => {
	it('states where a widget from the gallery is saved', async () => {
		choose('gallery');
		await expect
			.element(page.getByText('Saved in Household finances · Not in a note yet'))
			.toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Create widget' })).toBeVisible();
	});

	it('moves through the templates with the arrow keys, naming and previewing each', async () => {
		choose('gallery');
		await page.getByRole('listbox').click();
		await userEvent.keyboard('{ArrowDown}');
		await expect.element(page.getByLabelText('Name')).toHaveValue('Progress tracker');
		await expect
			.element(page.getByRole('option', { name: /Progress tracker/, selected: true }))
			.toBeVisible();
		await expect
			.poll(
				() =>
					document.querySelector(
						'[data-slot="widget-chooser-preview"] [data-slot="widget-band-title"]'
					)?.textContent
			)
			.toBe('Progress tracker');
	});

	it('creates the focused template under the name typed, on Enter', async () => {
		const { picks } = choose('gallery');
		await page.getByLabelText('Name').fill('Steps for March');
		await page.getByRole('listbox').click();
		await userEvent.keyboard('{Enter}');
		expect(picks).toEqual([{ kind: 'template', template: 'checklist', title: 'Steps for March' }]);
	});

	it('in a note, says which note and offers the widgets the project already has', async () => {
		const { picks } = choose('note');
		await expect
			.element(page.getByText('Goes into Planning note · Household finances'))
			.toBeVisible();
		await page.getByRole('option', { name: /Month-end/ }).click();
		await page.getByRole('button', { name: 'Insert widget' }).click();
		expect(picks).toEqual([{ kind: 'existing', widgetId: existing.id }]);
	});
});
