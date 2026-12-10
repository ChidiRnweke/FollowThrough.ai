import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import NoteEditor from './note-editor.svelte';
import NoteDiffEditor from './note-diff-editor.svelte';
import '../../../routes/layout.css';
import type { DiagramId, DrawioEmbedResolution } from '$lib/models/diagrams';
import type { ProseMirrorDocument } from '$lib/models/notes';
import {
	drawioDiagramBuilder,
	madeInStudio,
	testDiagramId,
	testNoteId,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';

const embedding = (diagramId: DiagramId): ProseMirrorDocument => ({
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'The request path.' }] },
		{ type: 'drawio', attrs: { diagramId } }
	]
});

/** The card's words in reading order, as a reader of the note sees them. */
const cardText = () =>
	document.querySelector('.diagram-node')?.textContent?.replace(/\s+/g, ' ').trim();

const showEmbed = (resolution: DrawioEmbedResolution) =>
	render(NoteEditor, {
		noteId: testNoteId(),
		projectId: testProjectId(),
		revision: 1,
		document: embedding(testDiagramId()),
		onreviseMermaid: async (source) => ({ source }),
		onconvertMermaid: async () => {
			throw new Error('Not used by this test');
		},
		onrejectDrawio: async () => undefined,
		resolveDrawio: () => resolution
	});

describe('A draw.io embed in a note', () => {
	it('shows the published preview of a diagram in the note’s project', async () => {
		const screen = showEmbed({ kind: 'resolved', diagram: drawioDiagramBuilder(madeInStudio) });
		await expect
			.element(screen.getByRole('img', { name: 'Preview of Request flow' }))
			.toBeVisible();
	});

	it('says a diagram that was never published has no preview yet', async () => {
		showEmbed({
			kind: 'resolved',
			diagram: drawioDiagramBuilder(madeInStudio, {
				renderedSvg: undefined,
				publishedRevision: 0,
				publishedAt: undefined
			})
		});
		await expect
			.poll(cardText)
			.toBe(
				'Request flow Not published Open in draw.io No preview yet. Publish the diagram in draw.io to show it here.'
			);
	});

	it('says a diagram in the trash is in the trash', async () => {
		showEmbed({
			kind: 'trashed',
			diagram: drawioDiagramBuilder(madeInStudio, { archivedAt: testNow })
		});
		await expect
			.poll(cardText)
			.toBe(
				'Request flow In the trash This diagram is in the trash. Restore it from the trash to show it here.'
			);
	});

	it('says an embed that names no diagram of this project is unavailable', async () => {
		showEmbed({ kind: 'unavailable' });
		await expect
			.poll(cardText)
			.toBe(
				'draw.io diagram Unavailable This diagram is not available. It was deleted, belongs to another project, or is not on this device yet.'
			);
	});

	it('says a pane without the note’s diagrams does not show it', async () => {
		render(NoteDiffEditor, {
			document: embedding(testDiagramId()),
			kinds: [
				{ index: 0, kind: 'context' },
				{ index: 1, kind: 'added' }
			],
			label: 'Proposed change',
			tone: 'added'
		});
		await expect
			.poll(cardText)
			.toBe('draw.io diagram Not shown here Open the note to see this diagram.');
	});
});
