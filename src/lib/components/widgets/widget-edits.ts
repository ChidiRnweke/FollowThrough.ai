import type { NoteId } from '$lib/models/notes';
import type { ProjectId } from '$lib/models/projects';
import {
	widgetTemplates,
	type Widget,
	type WidgetChange,
	type WidgetId,
	type WidgetTemplateName,
	type WidgetTrashAction
} from '$lib/models/widgets';
import type {
	WorkspaceController,
	WorkspaceDraftController
} from '$lib/controllers/workspace/workspace';
import type { WorkspaceViewsController } from '$lib/controllers/workspace/views';
import type { WidgetEditingController } from '$lib/controllers/widgets/editing';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import {
	workspaceSession,
	workspaceViews,
	type WorkspaceGraph
} from '$lib/factories/workspace/session';
import type { WidgetRemoval } from '$lib/components/edra/commands/WidgetRemovals';
import { toast } from 'svelte-sonner';

/** How long a toast with Undo stays: long enough to read a sentence and reach the button. */
const UNDO_TOAST_MS = 6000;

/** What became of an edit handed to the workspace: staged in the outbox, or refused. */
export type WidgetEditOutcome =
	{ readonly kind: 'staged' } | { readonly kind: 'failure'; readonly message: string };

const TRASH_COMMANDS = {
	archive: 'archiveWidget',
	restore: 'restoreWidget',
	delete: 'deleteWidget'
} as const satisfies Record<WidgetTrashAction, string>;

/**
 * Widget writes go through the workspace queue like every other record (ADR 0040). Every
 * surface that shows a widget stages its edits here, so a note embed, the gallery and the widget
 * page write the same command the same way.
 */
export class WidgetEdits {
	/** The toast offering Undo for each removal still open. */
	private readonly removals = new Map<WidgetRemoval, string | number>();

	constructor(
		private readonly workspace: WorkspaceController,
		private readonly views: WorkspaceViewsController,
		private readonly rules: WidgetEditingController
	) {}

	editor(widgetId: WidgetId): WorkspaceDraftController<'widgets'> {
		const session = this.workspace.current;
		if (!session) throw new Error('Open the workspace before opening a widget');
		return session.resources.draft({ type: 'widgets', id: [widgetId] });
	}

	async stage(
		editor: WorkspaceDraftController<'widgets'>,
		widgetId: WidgetId,
		change: WidgetChange
	): Promise<WidgetEditOutcome> {
		const result = await editor.stage({ kind: 'editWidget', widgetId, change });
		return result.kind === 'saved' ? { kind: 'staged' } : result;
	}

	/** Stage changes in order; a refused one stops the rest. */
	async stageAll(
		editor: WorkspaceDraftController<'widgets'>,
		widgetId: WidgetId,
		changes: readonly WidgetChange[]
	): Promise<WidgetEditOutcome> {
		for (const change of changes) {
			const outcome = await this.stage(editor, widgetId, change);
			if (outcome.kind === 'failure') return outcome;
		}
		return { kind: 'staged' };
	}

	/** Give a widget a new name. Its data's bound title follows (`renameChanges`). */
	async rename(widget: Widget, title: string): Promise<WidgetEditOutcome> {
		const changes = this.rules.renameChanges(widget, title);
		if (changes.length === 0) return { kind: 'staged' };
		const editor = this.workspace.capture({ type: 'widgets', id: [widget.id] });
		if (!editor) return { kind: 'failure', message: 'Open the workspace before renaming a widget' };
		const outcome = await this.stageAll(editor, widget.id, changes);
		if (outcome.kind === 'failure') toast.error(outcome.message);
		return outcome;
	}

	/** The rename a page's open editor stages, so its status line follows the write. */
	renameIn(
		editor: WorkspaceDraftController<'widgets'>,
		widget: Widget,
		title: string
	): Promise<WidgetEditOutcome> {
		return this.stageAll(editor, widget.id, this.rules.renameChanges(widget, title));
	}

	/** Move a widget to or from the trash, or delete it from the trash, through the queue. */
	async changeTrash(widgetId: WidgetId, action: WidgetTrashAction): Promise<WidgetEditOutcome> {
		const editor = this.workspace.capture({ type: 'widgets', id: [widgetId] });
		if (!editor) return { kind: 'failure', message: 'Open the workspace before changing a widget' };
		const result = await editor.stage({ kind: TRASH_COMMANDS[action], widgetId });
		if (result.kind === 'saved') return { kind: 'staged' };
		toast.error(result.message);
		return result;
	}

	/**
	 * Says what removing an embed did, and what it did not: the note loses the embed, the widget
	 * stays where it is. Undo puts the embed back. A placeholder for a missing widget names no
	 * widget, so it is named as the placeholder it was.
	 */
	announceRemoval(removal: WidgetRemoval): void {
		const widget = removal.widgetId ? this.views.get('widgets', removal.widgetId) : undefined;
		const project = widget ? this.views.get('projects', widget.projectId) : undefined;
		const message = !widget
			? 'Removed the missing widget from this note.'
			: widget.archivedAt
				? `Removed “${widget.title}” from this note. It stays in the trash.`
				: `Removed “${widget.title}” from this note. It stays in ${project ? project.name : 'its project'}.`;
		const id = toast(message, {
			duration: UNDO_TOAST_MS,
			action: {
				label: 'Undo',
				onClick: () => {
					const restored = removal.restore();
					if (restored.kind === 'failure') toast.error(restored.message);
				}
			},
			onDismiss: () => this.removals.delete(removal),
			onAutoClose: () => this.removals.delete(removal)
		});
		this.removals.set(removal, id);
	}

	/**
	 * Withdraws the Undo of a removal that can no longer be undone from here: its embed is back,
	 * the note was replaced, or the editor closed. Offered anyway, Undo added a second embed.
	 */
	endRemoval(removal: WidgetRemoval): void {
		const id = this.removals.get(removal);
		this.removals.delete(removal);
		removal.forget();
		if (id !== undefined) toast.dismiss(id);
	}

	/**
	 * Create a widget from a template under the name someone chose, and return its id for the
	 * caller to embed or open. The template's bound title takes the same name.
	 */
	async createFromTemplate(input: {
		readonly template: WidgetTemplateName;
		readonly projectId: ProjectId;
		/** Absent for a widget started in the gallery rather than in a note. */
		readonly sourceNoteId?: NoteId;
		/** The name chosen in the chooser; the template's own title fills it in. */
		readonly title: string;
	}): Promise<WidgetId> {
		const id = crypto.randomUUID() as WidgetId;
		const template = widgetTemplates[input.template];
		const created = await this.workspace.create({
			kind: 'createWidget',
			id,
			projectId: input.projectId,
			...(input.sourceNoteId ? { sourceNoteId: input.sourceNoteId } : {}),
			draft: this.rules.namedDraft(template, input.title)
		});
		if (created.kind === 'failure') throw new Error(created.message);
		return id;
	}
}

/** The edits of one workspace graph; a test supplies its own. */
export const widgetEditsOf = (graph: Pick<WorkspaceGraph, 'workspace' | 'views'>): WidgetEdits =>
	new WidgetEdits(graph.workspace, graph.views, createWidgetEditingController());

export const widgetEdits = widgetEditsOf({ workspace: workspaceSession, views: workspaceViews });
