import { describe, expect, it } from 'vitest';
import { DrawioEmbedRuleService } from '$lib/services/diagrams/embeds';
/** Embeds resolved by the one rule, as the app resolves them. */
const embedRule = new DrawioEmbedRuleService();
import { render } from 'vitest-browser-svelte';
import {
	drawioDiagramBuilder,
	madeInStudio,
	noteBuilder,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import type { Note, ProseMirrorDocument } from '$lib/models/notes';
import type { WriteConflictView } from '$lib/models/outbox';
import NoteConflictDialog from './note-conflict-dialog.svelte';

const conflictRecord = (): WriteConflictView<Note> => {
	const base = noteBuilder({ plainText: 'Base' });
	const remote = noteBuilder({ currentRevision: 2, plainText: 'Remote' });
	return {
		base,
		local: { ...base, plainText: 'Local' },
		remote: { kind: 'found', value: remote }
	};
};

describe('Note conflict comparison', () => {
	it('announces that the note changed elsewhere', async () => {
		const screen = await render(NoteConflictDialog, {
			open: true,
			record: conflictRecord(),
			resolveDrawio: () => ({ kind: 'unavailable' }),
			onUseRemote: async () => undefined,
			onKeepLocal: async () => undefined
		});
		await expect
			.element(screen.getByRole('heading', { name: 'This note changed somewhere else' }))
			.toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Keep mine' })).toBeVisible();
		await screen.getByRole('button', { name: 'Review later' }).click();
	});
});

describe('failed conflict decisions', () => {
	it('keeps the comparison open and displays a failed resolution', async () => {
		const screen = await render(NoteConflictDialog, {
			open: true,
			record: conflictRecord(),
			resolveDrawio: () => ({ kind: 'unavailable' }),
			onUseRemote: async () => undefined,
			onKeepLocal: async () => {
				throw new Error('Device storage is unavailable');
			}
		});
		await screen.getByRole('button', { name: 'Keep mine' }).click();
		await expect
			.element(screen.getByRole('alert'))
			.toHaveTextContent('Device storage is unavailable');
		await screen.getByRole('button', { name: 'Review later' }).click();
	});
	it('does not offer to overwrite a server-deleted note', async () => {
		const screen = await render(NoteConflictDialog, {
			open: true,
			record: { ...conflictRecord(), remote: { kind: 'deleted' } },
			resolveDrawio: () => ({ kind: 'unavailable' }),
			onUseRemote: async () => undefined,
			onKeepLocal: async () => undefined
		});
		await expect.element(screen.getByRole('button', { name: 'Keep mine' })).toBeDisabled();
		await screen.getByRole('button', { name: 'Review later' }).click();
	});
});

describe('A conflict on a note that embeds a project diagram', () => {
	const studio = drawioDiagramBuilder(madeInStudio);
	const embedding = (text: string): ProseMirrorDocument => ({
		type: 'doc',
		content: [
			{ type: 'paragraph', content: [{ type: 'text', text }] },
			{ type: 'drawio', attrs: { diagramId: studio.id } }
		]
	});
	const record = (): WriteConflictView<Note> => {
		const base = noteBuilder({ document: embedding('Base') });
		return {
			base,
			local: { ...base, document: embedding('Local') },
			remote: {
				kind: 'found',
				value: noteBuilder({ currentRevision: 2, document: embedding('Remote') })
			}
		};
	};
	/** The drawings in the open tab: the shared base and that tab's version. */
	const drawings = () =>
		document.querySelectorAll(
			'[role="tabpanel"][data-state="active"] img[alt="Preview of Request flow"]'
		).length;

	it('draws the diagram on both sides of each version', async () => {
		const screen = await render(NoteConflictDialog, {
			open: true,
			record: record(),
			resolveDrawio: () => embedRule.resolve(testProjectId(), studio),
			onUseRemote: async () => undefined,
			onKeepLocal: async () => undefined
		});
		await expect.poll(drawings).toBe(2);
		await screen.getByRole('tab', { name: 'Latest saved version' }).click();
		await expect.poll(drawings).toBe(2);
		await screen.getByRole('button', { name: 'Review later' }).click();
	});
});
