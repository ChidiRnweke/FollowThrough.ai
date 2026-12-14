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

const mount = (destination: 'gallery' | 'note') => {
	const picks: WidgetPick[] = [];
	render(WidgetChooser, {
		open: true,
		projectId: project.id,
		destination: destination === 'note' ? { kind: 'note', noteId: note.id } : { kind: 'gallery' },
		graph: fixture.graph,
		onpick: (pick) => picks.push(pick)
	});
	const dialog = page
		.getByRole('dialog')
		.filter({ hasText: destination === 'note' ? 'Goes into' : 'Saved in' });
	return { dialog, picks };
};

/** Opens a chooser and waits until it is ready for typing. */
const choose = async (destination: 'gallery' | 'note') => {
	const { dialog, picks } = mount(destination);
	// The dialog moves focus to its first field on the frame after it opens. Text typed or a key
	// pressed before that frame lands in whichever field has focus once it comes: in CI, a name
	// filled into the Name field went into the description instead.
	await focused(dialog.getByLabelText('Describe what you need').element());
	return { dialog, picks };
};

/** Resolves once the field has focus. */
const focused = (field: Element) =>
	new Promise<void>((resolve) => {
		if (document.activeElement === field) resolve();
		else field.addEventListener('focus', () => resolve(), { once: true });
	});

describe('One chooser for a new widget', () => {
	it('states where a widget from the gallery is saved', async () => {
		await choose('gallery');
		await expect
			.element(page.getByText('Saved in Household finances · Not in a note yet'))
			.toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Create widget' })).toBeVisible();
	});

	it('moves through the templates with the arrow keys, naming and previewing each', async () => {
		await choose('gallery');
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
		const { picks } = await choose('gallery');
		await page.getByLabelText('Name').fill('Steps for March');
		await page.getByRole('listbox').click();
		await expect.element(page.getByLabelText('Name')).toHaveValue('Steps for March');
		await userEvent.keyboard('{Enter}');
		expect(picks).toEqual([{ kind: 'template', template: 'checklist', title: 'Steps for March' }]);
	});

	it('in a note, says which note and offers the widgets the project already has', async () => {
		const { picks } = await choose('note');
		await expect
			.element(page.getByText('Goes into Planning note · Household finances'))
			.toBeVisible();
		await page.getByRole('option', { name: /Month-end/ }).click();
		await page.getByRole('button', { name: 'Insert widget' }).click();
		expect(picks).toEqual([{ kind: 'existing', widgetId: existing.id }]);
	});
});

// The gallery's chooser and a note's can both be open in a split workspace.
describe('Two choosers at once', () => {
	it('creates from the second under the name typed into its own Name field', async () => {
		await choose('gallery');
		const { dialog, picks } = await choose('note');
		await dialog.getByLabelText('Name').fill('Steps for March');
		await dialog.getByRole('option', { name: /^Checklist/ }).click();
		await expect.element(dialog.getByLabelText('Name')).toHaveValue('Steps for March');
		await userEvent.keyboard('{Enter}');
		expect(picks).toEqual([{ kind: 'template', template: 'checklist', title: 'Steps for March' }]);
	});

	it('points every label and the listbox at elements of their own chooser', async () => {
		mount('gallery');
		mount('note');
		const references = ['for', 'aria-labelledby', 'aria-activedescendant'];
		const strays = [...document.querySelectorAll('[data-widget-chooser]')].flatMap((chooser) =>
			references.flatMap((attribute) =>
				[...chooser.querySelectorAll(`[${attribute}]`)]
					.flatMap((element) => element.getAttribute(attribute)!.split(' '))
					.filter((id) => !chooser.contains(document.getElementById(id)))
					.map((id) => `${attribute}=${id}`)
			)
		);
		expect(strays).toEqual([]);
	});
});

describe('The chooser on a phone', () => {
	// At 390px, picking a template focused the listbox, which scrolled the dialog's body to show
	// as much of the list as fitted and took the description field's label out of view.
	it('keeps the description label in view when a template is picked', async () => {
		await page.viewport(390, 844);
		await choose('gallery');
		const option = page.getByRole('option', { name: /^Savings simulator/ });
		await expect.element(option).toBeVisible();
		// Once the dialog has finished opening, so the click lands where a person's tap would.
		await expect.poll(() => document.getAnimations().length).toBe(0);
		await option.click();
		await expect
			.element(page.getByRole('option', { name: /^Savings simulator/, selected: true }))
			.toBeVisible();
		const label = page.getByText('Describe what you need', { exact: true }).element();
		const body = label.closest('.overflow-y-auto')!;
		expect(label.getBoundingClientRect().top).toBeGreaterThanOrEqual(
			body.getBoundingClientRect().top
		);
	});
});
