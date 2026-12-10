import type { NoteId } from '$lib/models/notes';
import type { ProjectId } from '$lib/models/projects';
import {
	widgetTemplates,
	type Widget,
	type WidgetChange,
	type WidgetData,
	type WidgetId,
	type WidgetTemplateName,
	type WidgetTrashAction
} from '$lib/models/widgets';
import type {
	WorkspaceController,
	WorkspaceDraftController
} from '$lib/controllers/workspace/workspace';
import type { WidgetEditingController } from '$lib/controllers/widgets/editing';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { workspaceSession, type WorkspaceGraph } from '$lib/factories/workspace/session';
import { toast } from 'svelte-sonner';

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
	constructor(
		private readonly workspace: WorkspaceController,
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
	 * Create a widget from a template under the name someone chose, and return its id for the
	 * caller to embed or open. The template's bound title takes the same name.
	 */
	async createFromTemplate(input: {
		readonly template: WidgetTemplateName;
		readonly projectId: ProjectId;
		/** Absent for a widget started in the gallery rather than in a note. */
		readonly sourceNoteId?: NoteId;
		readonly title?: string;
	}): Promise<WidgetId> {
		const id = crypto.randomUUID() as WidgetId;
		const template = widgetTemplates[input.template];
		const title = input.title?.trim() || template.title;
		const data: WidgetData = template.data;
		const created = await this.workspace.create({
			kind: 'createWidget',
			id,
			projectId: input.projectId,
			...(input.sourceNoteId ? { sourceNoteId: input.sourceNoteId } : {}),
			draft: {
				...template,
				title,
				data: typeof data.title === 'string' ? { ...data, title } : data
			}
		});
		if (created.kind === 'failure') throw new Error(created.message);
		return id;
	}
}

/** The edits of one workspace graph; a test supplies its own. */
export const widgetEditsOf = (graph: Pick<WorkspaceGraph, 'workspace'>): WidgetEdits =>
	new WidgetEdits(graph.workspace, createWidgetEditingController());

export const widgetEdits = widgetEditsOf({ workspace: workspaceSession });
