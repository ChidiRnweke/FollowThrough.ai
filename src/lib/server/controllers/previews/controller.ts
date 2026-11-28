import { NotFoundError } from '$lib/errors';
import type { Diagram, DiagramId, DrawioDiagram } from '$lib/models/diagrams';
import type { Note, NoteId } from '$lib/models/notes';
import type {
	DiagramPreview,
	DiagramPreviewSource,
	NoteEmbed,
	NotePreview,
	NotePreviewEntry,
	PreviewDiagramInput,
	PreviewNoteInput
} from '$lib/models/previews';
import type { Widget, WidgetId } from '$lib/models/widgets';
import type {
	DiagramPreviewRendering,
	DrawPreview
} from '$lib/server/services/deliverables/diagram-rendering';
import type { MermaidThemeRules } from '$lib/services/diagrams/mermaid-theme';
import type { NoteEmbedInventory } from '$lib/services/notes/embeds';

/**
 * How a note or a diagram renders, for a caller that cannot open the app (ADR 0054). Nothing
 * here is stored: a draw.io diagram's published preview stays the one its editor exported.
 * `signal` is the caller's: drawing stops when the caller stops waiting.
 */
export interface PreviewsController {
	previewDiagram(input: PreviewDiagramInput, signal: AbortSignal): Promise<DiagramPreview>;
	previewNote(input: PreviewNoteInput, signal: AbortSignal): Promise<NotePreview>;
}

export interface PreviewsDependencies {
	readonly noteReader: { get(id: NoteId): Promise<Note> };
	readonly diagramReader: { get(id: DiagramId): Promise<Diagram> };
	readonly widgetReader: { get(id: WidgetId): Promise<Widget> };
	readonly embeds: NoteEmbedInventory;
	readonly renderer: DiagramPreviewRendering;
	readonly mermaidThemes: MermaidThemeRules;
}

type Lookup<T> = { readonly kind: 'found'; readonly value: T } | { readonly kind: 'failure' };

/** A missing record is an answer here, not an error: it is how a broken embed renders. */
const lookup = async <T>(read: () => Promise<T>): Promise<Lookup<T>> => {
	try {
		return { kind: 'found', value: await read() };
	} catch (error) {
		if (error instanceof NotFoundError) return { kind: 'failure' };
		throw error;
	}
};

const sourceOf = (diagram: Diagram): DiagramPreviewSource =>
	diagram.kind === 'drawio'
		? { kind: 'drawio', xml: diagram.source }
		: { kind: 'mermaid', source: diagram.source };

/** Only draw.io has publication; a draft is drawn as the draft. */
const isPublished = (diagram: DrawioDiagram): boolean =>
	diagram.currentRevision === diagram.publishedRevision;

export class Previews implements PreviewsController {
	constructor(private readonly dependencies: PreviewsDependencies) {}

	async previewDiagram(input: PreviewDiagramInput, signal: AbortSignal): Promise<DiagramPreview> {
		const diagram = await this.dependencies.diagramReader.get(input.diagramId);
		const outcome = await this.dependencies.renderer.preview(this.mermaidConfig(), signal, (draw) =>
			draw(sourceOf(diagram))
		);
		const title = diagram.title ? { title: diagram.title } : {};
		return diagram.kind === 'drawio'
			? {
					diagramId: diagram.id,
					kind: 'drawio',
					...title,
					published: isPublished(diagram),
					outcome
				}
			: { diagramId: diagram.id, kind: 'mermaid', ...title, outcome };
	}

	async previewNote(input: PreviewNoteInput, signal: AbortSignal): Promise<NotePreview> {
		const note = await this.dependencies.noteReader.get(input.noteId);
		const embeds = this.dependencies.embeds.embeds(note.document);
		return this.dependencies.renderer.preview(this.mermaidConfig(), signal, async (draw) => {
			const entries: NotePreviewEntry[] = [];
			// One page draws one diagram at a time, so the embeds are previewed in turn.
			for (const embed of embeds) entries.push(await this.entry(note, embed, draw));
			return { noteId: note.id, title: note.title, entries };
		});
	}

	private async entry(note: Note, embed: NoteEmbed, draw: DrawPreview): Promise<NotePreviewEntry> {
		switch (embed.kind) {
			case 'mermaid':
				return {
					kind: 'mermaid',
					outcome: await draw({ kind: 'mermaid', source: embed.source })
				};
			case 'drawio': {
				const found = await lookup(() => this.dependencies.diagramReader.get(embed.diagramId));
				// The export refuses the same three cases: the editor shows no diagram for them.
				if (
					found.kind === 'failure' ||
					found.value.kind !== 'drawio' ||
					found.value.projectId !== note.projectId
				)
					return {
						kind: 'drawio',
						diagramId: embed.diagramId,
						resolution: { kind: 'unavailable' }
					};
				const diagram = found.value;
				if (diagram.archivedAt)
					return { kind: 'drawio', diagramId: diagram.id, resolution: { kind: 'trashed' } };
				return {
					kind: 'drawio',
					diagramId: diagram.id,
					resolution: {
						kind: 'drawn',
						...(diagram.title ? { title: diagram.title } : {}),
						published: isPublished(diagram),
						outcome: await draw(sourceOf(diagram))
					}
				};
			}
			case 'widget': {
				const found = await lookup(() => this.dependencies.widgetReader.get(embed.widgetId));
				return {
					kind: 'widget',
					widgetId: embed.widgetId,
					outcome:
						found.kind === 'failure' || found.value.projectId !== note.projectId
							? { kind: 'unavailable' }
							: found.value.archivedAt
								? { kind: 'trashed' }
								: { kind: 'resolved', title: found.value.title }
				};
			}
			case 'unidentified_embed':
			case 'drawio_code_block':
				return embed;
		}
	}

	/** Light, as a note first opens; an agent checks shapes and text, not the user's theme. */
	private mermaidConfig() {
		return this.dependencies.mermaidThemes.resolve(false).config;
	}
}
