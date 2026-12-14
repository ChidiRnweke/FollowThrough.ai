import { describe, expect, it } from 'vitest';
import { DrawioEmbedRuleService } from '$lib/services/diagrams/embeds';
/** Embeds resolved by the one rule, as the app resolves them. */
const embedRule = new DrawioEmbedRuleService();
import { render } from 'vitest-browser-svelte';
import NoteEditor from './note-editor.svelte';
import NoteDiffEditor from './note-diff-editor.svelte';
import NoteVersionDiff from './note-version-diff.svelte';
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
		const screen = showEmbed(
			embedRule.resolve(testProjectId(), drawioDiagramBuilder(madeInStudio))
		);
		await expect
			.element(screen.getByRole('img', { name: 'Preview of Request flow' }))
			.toBeVisible();
	});

	it('says a diagram that was never published has no preview yet', async () => {
		showEmbed(
			embedRule.resolve(
				testProjectId(),
				drawioDiagramBuilder(madeInStudio, {
					renderedSvg: undefined,
					publishedRevision: 0,
					publishedAt: undefined
				})
			)
		);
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
});

/**
 * A stored preview that states its size in points and has no viewBox: the rule cannot read a
 * size from it, so the card lays it out in a default box. Once the image decoded, the base
 * style's `height: auto` gave it back its own height, 480px tall in a card that allows 48.
 */
describe('A draw.io preview that states no size', () => {
	const tall = embedRule.resolve(
		testProjectId(),
		drawioDiagramBuilder(madeInStudio, {
			renderedSvg:
				'<svg xmlns="http://www.w3.org/2000/svg" width="200pt" height="1000pt"><rect width="200" height="1000" fill="#dae8fc"/></svg>'
		})
	);
	/** The drawn height, once the image has decoded. */
	const drawnHeight = () => {
		const image = document.querySelector<HTMLImageElement>('img[alt="Preview of Request flow"]');
		return image?.complete && image.naturalHeight > 0
			? image.getBoundingClientRect().height
			: 'not drawn';
	};

	it('stays within the 384px a note allows', async () => {
		showEmbed(tall);
		await expect.poll(drawnHeight).toBeLessThanOrEqual(384);
	});

	it('stays within the 48px a pane with a height cap allows', async () => {
		render(NoteDiffEditor, {
			document: embedding(testDiagramId()),
			kinds: [
				{ index: 0, kind: 'context' },
				{ index: 1, kind: 'added' }
			],
			label: 'Proposed change',
			tone: 'added',
			compact: true,
			resolveDrawio: () => tall
		});
		await expect.poll(drawnHeight).toBeLessThanOrEqual(48);
	});
});

/**
 * A read-only pane has nothing the reader picked. Loading a document selects a block when the
 * document ends in one, or is nothing but one, and the editor drew that diagram card with its
 * teal outline for a selected block, as if the reader had picked it.
 */
describe('A diagram card in a read-only pane', () => {
	const resolved = embedRule.resolve(testProjectId(), drawioDiagramBuilder(madeInStudio));
	const documents = {
		'ends in a diagram': embedding(testDiagramId()),
		'is only a diagram': {
			type: 'doc',
			content: [{ type: 'drawio', attrs: { diagramId: testDiagramId() } }]
		} satisfies ProseMirrorDocument
	};
	/** Each card's drawn outline, once the cards are on the page. */
	const outlines = () => {
		const cards = [...document.querySelectorAll('.diagram-node')];
		return cards.length === 0
			? 'not drawn'
			: cards.map((card) => {
					const style = getComputedStyle(card);
					return style.outlineStyle === 'none' || style.outlineWidth === '0px' ? 'none' : 'drawn';
				});
	};

	it.each(
		(['candidate', 'split'] as const).flatMap((layout) =>
			Object.entries(documents).map(([shape, doc]) => ({ layout, shape, doc }))
		)
	)(
		'draws no selection outline when the document $shape, in the $layout layout',
		async ({ layout, doc }) => {
			render(NoteVersionDiff, {
				base: doc,
				candidate: doc,
				baseLabel: 'Reviewed note',
				candidateLabel: 'Proposed change',
				layout,
				resolveDrawio: () => resolved
			});
			await expect.poll(outlines).toEqual(layout === 'split' ? ['none', 'none'] : ['none']);
		}
	);
});
