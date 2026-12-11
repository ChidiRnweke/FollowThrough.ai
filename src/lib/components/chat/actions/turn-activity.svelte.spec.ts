import '../../../../routes/layout.css';
import { noteBuilder, shellContextBuilder } from '$lib/testing/workspace/fixtures/domain-builders';
import type { NoteId } from '$lib/models/notes';
import type { ProjectId } from '$lib/models/projects';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

import type { ChatToolActivity } from '$lib/stores/agent/chat-tools';
import { chatToolActivity, type ToolActivityOverrides } from '$lib/testing/agent/tool-activity';
import TurnActivity from './turn-activity.svelte';
import * as Icon from '$lib/components/icons';

const NOTE_ID = '9e8e1812-0a7c-474d-96e4-65c5b60b3f75';

const shell = shellContextBuilder({
	noteTree: [
		noteBuilder({
			id: NOTE_ID as NoteId,
			title: 'Infrastructure',
			projectId: 'proj-1' as ProjectId
		})
	]
});

let nextCall = 0;
const call = (over: ToolActivityOverrides): ChatToolActivity =>
	chatToolActivity(
		{ callId: `call-${++nextCall}`, name: 'get_note', arguments: { noteId: NOTE_ID } },
		over
	);

const grep = () =>
	call({
		name: 'grep',
		arguments: { pattern: 'rollout', path: '/' },
		output: {
			kind: 'matches',
			matches: [
				{
					path: `/projects/proj-1/notes/${NOTE_ID}.md`,
					lineNumber: 12,
					line: 'northwind should own the rollout'
				}
			]
		}
	});

/** The summary hangs off the turn's last activity group, so only that group is given it. */
const renderTurn = (tools: ChatToolActivity[]) =>
	render(TurnActivity, { tools, shell, summarise: true, live: false });

describe('A turn still being written keeps its steps between calls', () => {
	it('shows the finished steps, not the fold, while the turn streams', async () => {
		const screen = render(TurnActivity, {
			tools: [
				call({}),
				call({ name: 'create_note', arguments: { title: 'Infrastructure', projectId: 'proj-1' } }),
				call({ name: 'save_note' })
			],
			shell,
			summarise: true,
			live: true
		});
		await expect.element(screen.getByText('Created note')).toBeVisible();
		expect(await screen.getByText('· edited').all()).toHaveLength(0);
	});
});

describe('A settled turn reports the things it touched, once each', () => {
	it('states the touched note once and shows the edit outcome', async () => {
		const screen = await renderTurn([call({}), grep(), call({ name: 'save_note' })]);
		expect(await screen.getByText('Infrastructure', { exact: true }).all()).toHaveLength(1);
		await expect.element(screen.getByText('· edited')).toBeVisible();
	});

	// `toBeVisible`, not `toBeInTheDocument`. The button was rendered and then pushed past the
	// panel's edge by a row that could not shrink, so it was on the page and on nobody's screen.
	// The weaker assertion is what let that ship.
	it('offers to open it from the row that names it', async () => {
		const screen = await renderTurn([call({ name: 'save_note' })]);
		await expect
			.element(screen.getByRole('button', { name: 'Infrastructure · edited (open in a tab)' }))
			.toBeVisible();
	});

	it('offers to open it from a row that has evidence behind it too', async () => {
		const screen = await renderTurn([grep(), call({ name: 'save_note' })]);
		await expect
			.element(screen.getByRole('button', { name: 'Open Infrastructure in a tab' }))
			.toBeVisible();
		const row = screen
			.getByRole('button', { name: /Infrastructure/ })
			.first()
			.element();
		const parent = row.parentElement as HTMLElement;
		expect(parent.scrollWidth).toBeLessThanOrEqual(parent.clientWidth);
		await expect.element(screen.getByText('northwind should own the rollout')).not.toBeVisible();
	});

	it('leaves the agent finding its own tools out of the reckoning', async () => {
		const screen = await renderTurn([call({ name: 'search_tools', arguments: { query: 'save' } })]);
		expect(await screen.getByText('·').all()).toHaveLength(0);
	});
});

/** A widget is opened as a widget and marked as one; it was a plain row with the book glyph. */
describe('A widget the agent created or changed', () => {
	const WIDGET_ID = '00000000-0000-4000-8099-000000000007';
	const widgetMark = () => render(Icon.Widget).container.querySelector('svg')?.innerHTML;
	const rowMark = (screen: Awaited<ReturnType<typeof renderTurn>>, title: string) =>
		screen.getByText(title, { exact: true }).element().parentElement?.querySelector('svg')
			?.innerHTML;

	it('opens the created widget from its row, under the widget mark', async () => {
		const screen = await renderTurn([
			call({
				name: 'create_widget',
				arguments: { title: 'Month-end checklist', projectId: 'proj-1', noteId: NOTE_ID },
				output: {
					widgetId: WIDGET_ID,
					title: 'Month-end checklist',
					embed: `:::widgetNode {widgetId='${WIDGET_ID}'} :::`
				}
			})
		]);
		await expect
			.element(
				screen.getByRole('button', { name: 'Month-end checklist · created (open in a tab)' })
			)
			.toBeVisible();
		expect(rowMark(screen, 'Month-end checklist')).toBe(widgetMark());
	});

	// Only a 24px icon at the far edge opened the widget; the row that names it did nothing.
	it('makes the whole row the one way to open it, 44px tall on a phone', async () => {
		await page.viewport(390, 844);
		const screen = await renderTurn([
			call({
				name: 'create_widget',
				arguments: { title: 'Month-end checklist', projectId: 'proj-1', noteId: NOTE_ID },
				output: {
					widgetId: WIDGET_ID,
					title: 'Month-end checklist',
					embed: `:::widgetNode {widgetId='${WIDGET_ID}'} :::`
				}
			})
		]);
		const open = screen.getByRole('button', { name: /^Month-end checklist/ });
		await expect.element(open).toBeVisible();
		const stops = [...screen.container.querySelectorAll('a, button')].filter((element) =>
			/Month-end/.test(`${element.textContent} ${element.getAttribute('aria-label')}`)
		);
		expect({
			stops: stops.length,
			tall: open.element().getBoundingClientRect().height >= 44
		}).toEqual({ stops: 1, tall: true });
	});

	// The row's control is named by what the row says, then by what it does: a screen reader
	// hears the outcome ("created", "declined") the eye sees, not only "Open … in a tab".
	it.each([
		[
			'created',
			() =>
				call({
					name: 'create_widget',
					arguments: { title: 'Month-end checklist', projectId: 'proj-1', noteId: NOTE_ID },
					output: {
						widgetId: WIDGET_ID,
						title: 'Month-end checklist',
						embed: `:::widgetNode {widgetId='${WIDGET_ID}'} :::`
					}
				}),
			'Month-end checklist · created (open in a tab)'
		],
		[
			'declined',
			() => call({ name: 'save_note', status: 'rejected' }),
			'Infrastructure · declined (open in a tab)'
		]
	])('names a %s row by its statement, then by opening it', async (_, tool, name) => {
		const screen = await renderTurn([tool()]);
		await expect.element(screen.getByRole('button', { name, exact: true })).toBeVisible();
	});

	it('keeps a failed row stated in its alert, beside the way to open it', async () => {
		const screen = await renderTurn([
			call({ name: 'save_note', status: 'failed', failure: 'The note was locked.' })
		]);
		await expect
			.element(screen.getByRole('alert'))
			.toHaveTextContent(/Infrastructure\s*· not applied/);
	});

	it('names and opens an edited widget by the widget the edit returned', async () => {
		const screen = await renderTurn([
			call({
				name: 'edit_widget_data',
				arguments: { widgetId: WIDGET_ID, expectedDataRevision: 1, patch: '[]' },
				output: { widget: { id: WIDGET_ID, title: 'Savings simulator', dataRevision: 2 } }
			})
		]);
		await expect
			.element(screen.getByRole('button', { name: 'Open Savings simulator in a tab' }))
			.toBeVisible();
	});
});

describe('What was only read is context, and lives in one sources row', () => {
	// "Called 6 tools" named mechanism: how hard it worked, never what it worked from.
	it('names the note in the sources row and keeps it out of the thread', async () => {
		const screen = await renderTurn([grep()]);
		const sourcesRow = screen.getByRole('button', { name: 'Read 1 note' });
		await expect.element(sourcesRow).toBeVisible();
		await expect.element(screen.getByText('Infrastructure')).not.toBeVisible();
		await sourcesRow.click();
		await expect.element(screen.getByText('Infrastructure')).toBeVisible();
	});
});

describe('Evidence waits until it is asked for', () => {
	it('reveals the matched line and query only when the note is opened', async () => {
		const screen = await renderTurn([grep(), call({ name: 'save_note' })]);
		await expect.element(screen.getByText('northwind should own the rollout')).not.toBeVisible();
		await screen
			.getByRole('button', { name: /Infrastructure/ })
			.first()
			.click();
		await expect.element(screen.getByText('northwind should own the rollout')).toBeVisible();
		await expect.element(screen.getByText('rollout', { exact: true })).toBeVisible();
	});

	// A hit from a knowledge search carries no passage, so its row once had nothing behind it and
	// said only "· searched" — never what the agent searched for.
	it('reveals what a search searched for on a note it found', async () => {
		const screen = await renderTurn([
			call({
				name: 'search',
				arguments: { query: 'rollout plan' },
				output: [{ source: { kind: 'note', noteId: NOTE_ID, title: 'Infrastructure' } }]
			})
		]);
		await screen.getByRole('button', { name: 'Read 1 note' }).click();
		await screen.getByRole('button', { name: 'Infrastructure · searched' }).click();
		await expect.element(screen.getByText('rollout plan', { exact: true })).toBeVisible();
	});

	it('names the note in its own passes rather than calling it "note"', async () => {
		const screen = await renderTurn([grep(), call({ name: 'save_note' })]);
		await screen
			.getByRole('button', { name: /Infrastructure/ })
			.first()
			.click();
		await expect.element(screen.getByText('Saved Infrastructure')).toBeVisible();
	});
});

describe('Nothing is counted that is also shown', () => {
	it('never states how many matches a search found', async () => {
		const screen = await renderTurn([grep()]);
		expect(await screen.getByText(/match/).all()).toHaveLength(0);
	});

	it('never states how many edits an edit applied', async () => {
		const screen = await renderTurn([
			call({
				name: 'edit_note',
				arguments: { noteId: NOTE_ID, edits: [{ oldText: 'a', newText: 'b' }] },
				output: { noteId: NOTE_ID, appliedEdits: 1 }
			})
		]);
		expect(await screen.getByText(/edit$/).all()).toHaveLength(0);
	});
});

describe('A failure is news only when nothing put it right', () => {
	// The attempt is still filed under the note as evidence, where a reader who opens it can
	// see the agent correcting itself. It is simply not news.
	it('says nothing about one the agent then corrected', async () => {
		const screen = await renderTurn([
			call({ name: 'save_note', status: 'failed', failure: 'Not callable directly.' }),
			call({ name: 'save_note' })
		]);
		expect(await screen.getByText(/not applied/).all()).toHaveLength(0);
	});

	it('states one that stood, on the subject it befell', async () => {
		const screen = await renderTurn([
			call({ name: 'save_note', status: 'failed', failure: 'The note was locked.' })
		]);
		await expect.element(screen.getByText(/not applied/)).toBeVisible();
		expect(await screen.getByText(/changes? (was|were) not applied/).all()).toHaveLength(0);
	});
	// The model called a tool that does not exist; the SDK told it so and the turn went on.
	it('states a call to a tool the agent does not have, with the reason, never as done', async () => {
		const screen = await renderTurn([
			call({
				name: 'save_notes',
				arguments: {},
				status: 'failed',
				failure: 'Tool "save_notes" is not available. Did you mean: save_note?'
			})
		]);
		await screen.getByRole('button', { name: /Read 1/ }).click();
		await screen.getByRole('button', { name: /Save notes/ }).click();
		await expect
			.element(screen.getByText('Tool "save_notes" is not available. Did you mean: save_note?'))
			.toBeVisible();
		expect(await screen.getByText(/completed/).all()).toHaveLength(0);
	});

	it('never says a failed save happened', async () => {
		const screen = await renderTurn([
			call({ name: 'save_note', status: 'failed', failure: 'The note was locked.' })
		]);
		await screen
			.getByRole('button', { name: /Infrastructure/ })
			.first()
			.click();
		await expect.element(screen.getByText('The note was locked.')).toBeVisible();
		expect(await screen.getByText(/Saved/).all()).toHaveLength(0);
	});
});

describe('Looks that found nothing are a row like everything else in the sources row', () => {
	const fruitless = () =>
		call({
			name: 'grep',
			arguments: { pattern: 'southwind', path: '/' },
			output: { kind: 'no_matches' }
		});

	const openSourcesRow = async (tools: ChatToolActivity[]) => {
		const screen = await renderTurn(tools);
		await screen.getByText('What it looked at').click();
		return screen;
	};

	// Named by what it did, because that is the only identity it has. A count named a quantity
	// where every neighbouring row names a thing.
	it('gives each look its own row', async () => {
		const screen = await openSourcesRow([fruitless(), fruitless()]);
		expect(await screen.getByText(/Searched for/).all()).toHaveLength(2);
	});

	// `toBeVisible` rather than a count of matches, for the reason this file already records
	// above: the collapsible keeps its content mounted, so presence in the document says nothing
	// about what is on screen.
	it('titles the search row and reveals its empty result on open', async () => {
		const screen = await openSourcesRow([fruitless()]);
		const query = screen.getByText(/Searched for/);
		const empty = screen.getByText('Nothing came back.');
		await expect.element(query).toBeVisible();
		await expect.element(empty).not.toBeVisible();
		await query.click();
		await expect.element(empty).toBeVisible();
	});
});

describe('A turn still running is watched, not audited', () => {
	// Folding mid-stream would reorder the list under the reader as calls settled.
	it('names the step in flight in the present tense', async () => {
		const screen = await renderTurn([
			call({
				name: 'grep',
				status: 'running',
				arguments: { pattern: 'rollout' }
			})
		]);
		await expect.element(screen.getByText(/Searching for/)).toBeVisible();
	});
});
