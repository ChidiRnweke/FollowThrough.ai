import { NotFoundError } from '$lib/errors';
import type { Diagram, DiagramId } from '$lib/models/diagrams';
import type { Note, NoteId } from '$lib/models/notes';
import type {
	DiagramPreview,
	DiagramPreviewOutcome,
	DiagramPreviewSource,
	NoteEmbed,
	NotePreview,
	NotePreviewEntry,
	PreviewDiagramInput,
	PreviewNoteInput
} from '$lib/models/previews';
import type { Widget, WidgetId } from '$lib/models/widgets';
import type { DiagramPreviewRendering } from '$lib/server/services/deliverables/diagram-rendering';
import type { MermaidThemeRules } from '$lib/services/diagrams/mermaid-theme';
import type { NoteEmbedInventory } from '$lib/services/notes/embeds';

/**
 * How a note or a diagram renders, for a caller that cannot open the app (ADR 0054). Nothing
 * here is stored: a draw.io diagram's published preview stays the one its editor exported.
 */
export interface PreviewsController {
	previewDiagram(input: PreviewDiagramInput): Promise<DiagramPreview>;
	previewNote(input: PreviewNoteInput): Promise<NotePreview>;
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

/** One embed, its record resolved, before anything is drawn. */
type ResolvedEmbed =
	| { readonly kind: 'draw'; readonly source: DiagramPreviewSource; readonly settle: Settle }
	| { readonly kind: 'settled'; readonly entry: NotePreviewEntry };
type Settle = (outcome: DiagramPreviewOutcome) => NotePreviewEntry;

export class Previews implements PreviewsController {
	constructor(private readonly dependencies: PreviewsDependencies) {}

	async previewDiagram(input: PreviewDiagramInput): Promise<DiagramPreview> {
		const diagram = await this.dependencies.diagramReader.get(input.diagramId);
		const [outcome] = await this.dependencies.renderer.preview(
			[this.sourceOf(diagram)],
			this.mermaidConfig()
		);
		if (!outcome) throw new Error('The renderer returned no outcome for the diagram');
		const title = diagram.title ? { title: diagram.title } : {};
		return diagram.kind === 'drawio'
			? {
					diagramId: diagram.id,
					kind: 'drawio',
					...title,
					published: diagram.currentRevision === diagram.publishedRevision,
					outcome
				}
			: { diagramId: diagram.id, kind: 'mermaid', ...title, outcome };
	}

	async previewNote(input: PreviewNoteInput): Promise<NotePreview> {
		const note = await this.dependencies.noteReader.get(input.noteId);
		const resolved = await Promise.all(
			this.dependencies.embeds.embeds(note.document).map((embed) => this.resolve(note, embed))
		);
		const drawn = resolved.flatMap((entry) => (entry.kind === 'draw' ? [entry] : []));
		const outcomes = await this.dependencies.renderer.preview(
			drawn.map((entry) => entry.source),
			this.mermaidConfig()
		);
		const settled = new Map(drawn.map((entry, index) => [entry, outcomes[index]]));
		return {
			noteId: note.id,
			title: note.title,
			entries: resolved.map((entry) => {
				if (entry.kind === 'settled') return entry.entry;
				const outcome = settled.get(entry);
				if (!outcome) throw new Error('The renderer returned fewer outcomes than diagrams');
				return entry.settle(outcome);
			})
		};
	}

	private async resolve(note: Note, embed: NoteEmbed): Promise<ResolvedEmbed> {
		switch (embed.kind) {
			case 'mermaid':
				return {
					kind: 'draw',
					source: { kind: 'mermaid', source: embed.source },
					settle: (outcome) => ({ kind: 'mermaid', outcome })
				};
			case 'drawio': {
				const found = await lookup(() => this.dependencies.diagramReader.get(embed.diagramId));
				// The export refuses the same three cases: the editor shows no diagram for them.
				if (
					found.kind === 'failure' ||
					found.value.kind !== 'drawio' ||
					found.value.projectId !== note.projectId
				)
					return settled({
						kind: 'drawio',
						diagramId: embed.diagramId,
						resolution: { kind: 'unavailable' }
					});
				const diagram = found.value;
				if (diagram.archivedAt)
					return settled({
						kind: 'drawio',
						diagramId: diagram.id,
						resolution: { kind: 'trashed' }
					});
				return {
					kind: 'draw',
					source: { kind: 'drawio', xml: diagram.source },
					settle: (outcome) => ({
						kind: 'drawio',
						diagramId: diagram.id,
						resolution: {
							kind: 'drawn',
							...(diagram.title ? { title: diagram.title } : {}),
							published: diagram.currentRevision === diagram.publishedRevision,
							outcome
						}
					})
				};
			}
			case 'widget': {
				const found = await lookup(() => this.dependencies.widgetReader.get(embed.widgetId));
				return settled({
					kind: 'widget',
					widgetId: embed.widgetId,
					outcome:
						found.kind === 'failure' || found.value.projectId !== note.projectId
							? { kind: 'unavailable' }
							: found.value.archivedAt
								? { kind: 'trashed' }
								: { kind: 'resolved', title: found.value.title }
				});
			}
			case 'unidentified_embed':
				return settled({ kind: 'unidentified_embed', embed: embed.embed });
			case 'drawio_code_block':
				return settled({ kind: 'drawio_code_block', language: embed.language });
		}
	}

	private sourceOf(diagram: Diagram): DiagramPreviewSource {
		return diagram.kind === 'drawio'
			? { kind: 'drawio', xml: diagram.source }
			: { kind: 'mermaid', source: diagram.source };
	}

	/** Light, as a note first opens; an agent checks shapes and text, not the user's theme. */
	private mermaidConfig() {
		return this.dependencies.mermaidThemes.resolve(false).config;
	}
}

const settled = (entry: NotePreviewEntry): ResolvedEmbed => ({ kind: 'settled', entry });
