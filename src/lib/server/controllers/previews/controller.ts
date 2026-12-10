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
import type { Widget, WidgetId } from '$lib/models/widgets';
import type { IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';
import type { IWidgetSourceService } from '$lib/services/widgets/sources';
import type { Todo, TodoListFilter } from '$lib/models/todos';
import type { DateTime, LocalDate } from '$lib/models/workspace';
import type { WidgetReport, WidgetSourceRows } from '$lib/models/widgets';
import type { ProjectId } from '$lib/models/projects';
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
	/** The process clock; a source row is overdue against its date. */
	readonly now: () => DateTime;
	/** Works out a widget's formulas, for inspection and for what it shows. */
	readonly widgetEvaluation: IWidgetEvaluationService;
	/** Finds what a person would see wrong; some findings refuse a write (ADR 0043). */
	readonly widgetInspection: IWidgetInspectionService;
	/** Turns the project's todos and notes into the rows a widget's sources read. */
	readonly widgetSources: IWidgetSourceService;
	/** The project's todos and notes, read only for a widget that shows them. */
	readonly todoLister: { list(filter: TodoListFilter): Promise<readonly Todo[]> };
	readonly noteLister: { list(projectId?: ProjectId): Promise<readonly NoteSummary[]> };

	readonly noteReader: { get(id: NoteId): Promise<Note> };
	readonly diagramReader: DiagramFinder & DiagramLookup;
	readonly widgetReader: { get(id: WidgetId): Promise<Widget> };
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
										report: await this.report(found.value)
									}
				};
			}
			case 'unidentified_embed':
			case 'drawio_code_block':
				return embed;
		}
	}

	/**
	 * What a person sees in the widget on its data now, every control moved once to find one that
	 * changes nothing (ADR 0043). The widgets controller and the note preview each compose this
	 * from the same services: controllers do not share operations (ADR 0007).
	 *
	 * The widget is already saved when a tool asks. Reading its sources can still fail, and a tool
	 * that failed there would tell the agent to try again, which would make a second widget; so a
	 * failure is a value the caller reports beside the saved widget.
	 */
	private async report(widget: Widget): Promise<WidgetReport> {
		let rows: WidgetSourceRows;
		try {
			rows = await this.sourceRows(widget);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			// The caller's result succeeds with this failure inside it, so the boundary logs no
			// warning: say here that the store behind the widget's sources did not answer.
			console.warn(`[previews] The sources of widget ${widget.id} could not be read: ${reason}`);
			return { kind: 'failure', reason };
		}
		const { layout, data } = widget;
		const { widgetEvaluation: evaluation, widgetInspection: inspection } = this.dependencies;
		return {
			kind: 'shows',
			shows: inspection.shows({
				layout,
				state: evaluation.resolve(layout, data, rows),
				moved: inspection.controlProbes(layout, data).map((probe) => ({
					probe,
					states: probe.moved.map((moved) => evaluation.resolve(layout, moved, rows).state)
				}))
			})
		};
	}

	/** The rows a widget's sources show now, with today the clock's UTC date, as export reads it. */
	private async sourceRows(widget: Widget): Promise<WidgetSourceRows> {
		if (!widget.layout.sources) return {};
		const [todos, notes] = await Promise.all([
			this.dependencies.todoLister.list({ projectId: widget.projectId }),
			this.dependencies.noteLister.list(widget.projectId)
		]);
		return this.dependencies.widgetSources.rows(widget.layout.sources, {
			projectId: widget.projectId,
			today: this.dependencies.now().slice(0, 10) as LocalDate,
			todos,
			notes
		});
	}

	/** Light, as a note first opens; an agent checks shapes and text, not the user's theme. */
	private mermaidConfig() {
		return this.dependencies.mermaidThemes.resolve(false).config;
	}
}
