import { NotFoundError } from '$lib/errors';
import type { Diagram, DrawioDiagram } from '$lib/models/diagrams';
import type { Note, NoteId, NoteSummary } from '$lib/models/notes';
import type {
	DiagramPreview,
	DiagramPreviewSource,
	NoteEmbed,
	NotePreview,
	NotePreviewEntry,
	PreviewDiagramInput,
	PreviewNoteInput
} from '$lib/models/previews';
import type { Widget, WidgetId, WidgetShows, WidgetSourceRows } from '$lib/models/widgets';
import type { IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';
import type { IWidgetSourceService } from '$lib/services/widgets/sources';
import type { Todo, TodoListFilter } from '$lib/models/todos';
import type { ProjectId } from '$lib/models/projects';
import type { LocalDate } from '$lib/models/workspace';
import type {
	DiagramPreviewRendering,
	DrawPreview
} from '$lib/server/services/deliverables/diagram-rendering';
import type { MermaidThemeRules } from '$lib/services/diagrams/mermaid-theme';
import type { NoteEmbedInventory } from '$lib/services/notes/embeds';
import type { DrawioEmbedRules } from '$lib/services/diagrams/embeds';
import type { DiagramFinder, DiagramLookup } from '$lib/server/services/diagrams/library';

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
	readonly diagramReader: DiagramFinder & DiagramLookup;
	readonly widgetReader: { get(id: WidgetId): Promise<Widget> };
	/** Works out a widget's formulas, so the preview says what it shows. */
	readonly widgetEvaluation: IWidgetEvaluationService;
	readonly widgetInspection: IWidgetInspectionService;
	readonly widgetSources: IWidgetSourceService;
	/** The project's todos and notes, read only for a widget that shows them. */
	readonly todoLister: { list(filter: TodoListFilter): Promise<readonly Todo[]> };
	readonly noteLister: { list(projectId?: ProjectId): Promise<readonly NoteSummary[]> };
	readonly embeds: NoteEmbedInventory;
	readonly drawioEmbeds: DrawioEmbedRules;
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
				const embedded = this.dependencies.drawioEmbeds.resolve(
					note.projectId,
					await this.dependencies.diagramReader.find(embed.diagramId)
				);
				if (embedded.kind !== 'resolved')
					return {
						kind: 'drawio',
						diagramId: embed.diagramId,
						resolution: { kind: embedded.kind }
					};
				const { diagram } = embedded;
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
								: {
										kind: 'resolved',
										title: found.value.title,
										shows: await this.shows(found.value)
									}
				};
			}
			case 'unidentified_embed':
			case 'drawio_code_block':
				return embed;
		}
	}

	/**
	 * What a person sees in the widget on its data now, as the widgets controller reports it to
	 * the tool that wrote it: a widget whose reads find nothing used to preview as "shown".
	 */
	private async shows(widget: Widget): Promise<WidgetShows> {
		const { layout, data } = widget;
		const rows = await this.sourceRows(widget);
		const { widgetEvaluation: evaluation, widgetInspection: inspection } = this.dependencies;
		return inspection.shows({
			layout,
			state: evaluation.resolve(layout, data, rows),
			moved: inspection.controlProbes(layout, data).map((probe) => ({
				probe,
				states: probe.moved.map((moved) => evaluation.resolve(layout, moved, rows).state)
			}))
		});
	}

	/** The rows a widget's sources show now. Today is the server's UTC date, as export reads it. */
	private async sourceRows(widget: Widget): Promise<WidgetSourceRows> {
		if (!widget.layout.sources) return {};
		const [todos, notes] = await Promise.all([
			this.dependencies.todoLister.list({ projectId: widget.projectId }),
			this.dependencies.noteLister.list(widget.projectId)
		]);
		return this.dependencies.widgetSources.rows(widget.layout.sources, {
			projectId: widget.projectId,
			today: new Date().toISOString().slice(0, 10) as LocalDate,
			todos,
			notes
		});
	}

	/** Light, as a note first opens; an agent checks shapes and text, not the user's theme. */
	private mermaidConfig() {
		return this.dependencies.mermaidThemes.resolve(false).config;
	}
}
