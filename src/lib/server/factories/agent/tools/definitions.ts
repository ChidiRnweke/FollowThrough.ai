import { ProjectChoiceRequiredError, ValidationError } from '$lib/errors';
import type { ToolClassification } from '$lib/models/agent';
import type { AgentGrepResult, AgentLsResult, AgentSedResult } from '$lib/models/agent-files';
import type { AgentToolContext, McpToolContext } from '$lib/models/agent-tool-context';
import { agentToolInputSchemas } from '$lib/models/agent-tool-inputs';
import type {
	AgentTool,
	McpTool,
	RenderedResult,
	RenderingTool
} from '$lib/models/agent-tool-protocol';
import { TOOL_DESCRIPTIONS, type ToolName } from '$lib/models/agent/tool-catalog';
import { toolFailure } from '$lib/models/agent/tool-failure';
import {
	noteChangeRequestSchema,
	noteChangeReviewSchema,
	type NoteChangeReview,
	type NoteChangeTarget,
	type NoteId,
	type TextSelection
} from '$lib/models/notes';
import type { ProjectId } from '$lib/models/projects';
import type { DiagramOrigin } from '$lib/models/diagrams';
import type { TemplateId } from '$lib/models/deliverables';
import type { WidgetId } from '$lib/models/widgets';
import type { Schedule, ScheduleChanges, ScheduleId, ScheduleRun } from '$lib/models/schedules';
import type { ProvenanceId } from '$lib/models/provenance';
import type { ApplyReviewedNoteChangeOutput } from '$lib/models/notes';
import type { ControllerFactory } from '$lib/server/factories/controller-factory';
import { z } from 'zod';
import { bindToolArguments, parseToolArguments } from './arguments';
import {
	readMemoryProposal,
	readWidgetCreation,
	readWidgetDataEdit,
	readWidgetLayoutEdit
} from './inputs';
import { toolResult } from './output';
import {
	diagramPreviewResult,
	notePreviewResult,
	createdDiagram,
	createdDiagrams,
	createdWidget,
	widgetShows,
	deletedArtifact,
	diagramFile,
	exportSettings,
	foundArtifact,
	noteView,
	revokedConnection,
	skillView,
	workspaceContext,
	writtenWithEtag,
	projectMemory,
	projectNoteRevision,
	projectNoteWrite,
	projectProject,
	projectSuggestion,
	projectTodo,
	projectTodoWrite
} from './views';

const described = (name: ToolName) => {
	const entry = TOOL_DESCRIPTIONS.find((candidate) => candidate.name === name);
	if (!entry) throw new Error(`Tool description missing from catalog: ${name}`);
	return { name, description: entry.description };
};

/**
 * The model asked for a write without naming a project. The operation answers with the
 * choices; the model is told how to make one, including that it can create the project.
 */
const projectChoiceFailure = (error: ProjectChoiceRequiredError): ValidationError =>
	new ValidationError(
		error.projects.length
			? `projectId is required to ${error.action}. Retry naming one of these projects: ${error.projects.map((project) => `${project.name} (${project.id})`).join(', ')}.`
			: `projectId is required to ${error.action}, and this workspace has no projects yet. Call create_project first, then retry with its id.`
	);

const answered = async <Result>(call: () => Promise<Result>): Promise<Result> => {
	try {
		return await call();
	} catch (error) {
		if (error instanceof ProjectChoiceRequiredError) throw projectChoiceFailure(error);
		throw error;
	}
};

/** An MCP host writes diagrams with no conversation behind them and no canvas to review on. */
const MCP_ORIGIN: DiagramOrigin = { kind: 'mcp_client' };

/** A diagram's source and its title, when the model gave one. */
const diagramDocument = (input: { readonly source: string; readonly title?: string }) => ({
	source: input.source,
	...(input.title === undefined ? {} : { title: input.title })
});

/** A tool that runs one controller operation and answers with the projection the model reads. */
const defineTool = <Name extends ToolName, Shape extends z.ZodRawShape, Result>(
	name: Name,
	classification: ToolClassification,
	parameters: z.ZodObject<Shape>,
	/** `signal` is the call's: work that leaves the process stops when the call does. */
	execute: (input: z.infer<z.ZodObject<Shape>>, signal: AbortSignal) => Promise<Result>
): AgentTool => ({
	kind: 'direct',
	...described(name),
	classification,
	parameters: parameters.strict(),
	prepare: (input) =>
		bindToolArguments(parameters, input, async (args, payload, signal) =>
			toolResult(await answered(() => execute(args, signal)), payload)
		)
});

/** A tool whose result carries pictures; only MCP hosts are offered one (ADR 0054). */
const defineRenderingTool = <Name extends ToolName, Shape extends z.ZodRawShape>(
	name: Name,
	parameters: z.ZodObject<Shape>,
	execute: (input: z.infer<z.ZodObject<Shape>>, signal: AbortSignal) => Promise<RenderedResult>
): RenderingTool => ({
	kind: 'rendering',
	...described(name),
	classification: 'read',
	parameters: parameters.strict(),
	run: (input, signal) => execute(parseToolArguments(parameters, input).data, signal)
});

const fileResult = (result: AgentLsResult | AgentGrepResult | AgentSedResult) => {
	if (result.kind !== 'error') return result;
	return toolFailure(result.code, result.message, 'Follow the exact nextActions below.', {
		...('requestedPath' in result
			? { requestedPath: result.requestedPath }
			: { pattern: result.pattern }),
		...('lineCount' in result ? { lineCount: result.lineCount } : {}),
		nextActions: result.nextActions.map((action) => ({
			reason: action.reason,
			tool: action.tool,
			arguments: z.json().parse(action.arguments)
		}))
	});
};

const noteChangeOutput = (
	review: Extract<NoteChangeReview, { kind: 'prepared' }>,
	result: ApplyReviewedNoteChangeOutput
) => {
	if (result.kind === 'failure')
		return toolFailure(
			result.code,
			result.message,
			'Read the note and submit a new tool call for review.'
		);
	const projection = projectNoteWrite(result.note);
	return review.change.operation.kind === 'patch'
		? {
				...projection,
				appliedEdits: review.change.operation.appliedEdits,
				matchedTexts: [...review.change.operation.matchedTexts]
			}
		: projection;
};

/**
 * A note or skill change the user reviews before it applies: the notes controller prepares the
 * exact change, and the approved change is the one applied, never a re-run of the request.
 */
const defineNoteChangeTool = <Name extends ToolName, Shape extends z.ZodRawShape>(
	controllers: ControllerFactory,
	name: Name,
	parameters: z.ZodObject<Shape>,
	change: { readonly kind: 'patch' | 'replace'; readonly target: NoteChangeTarget }
): AgentTool => ({
	kind: 'reviewed',
	...described(name),
	classification: 'mutation',
	parameters: parameters.strict(),
	review: {
		kind: 'note_change',
		restore: (saved) => JSON.stringify(noteChangeReviewSchema.parse(JSON.parse(saved))),
		prepare: async (input, saved) => {
			const { payload } = parseToolArguments(parameters, input);
			const review =
				saved === undefined
					? await controllers
							.notes()
							.prepareChange(
								noteChangeRequestSchema.parse({ ...payload, kind: change.kind }),
								change.target
							)
					: noteChangeReviewSchema.parse(JSON.parse(saved));
			const content = JSON.stringify(review);
			if (review.kind === 'failure')
				return {
					kind: 'failure',
					arguments: payload,
					review: content,
					failure: toolFailure(
						'NOTE_REVIEW_FAILED',
						'No changes were applied.',
						'Correct the problems below and submit a new tool call.',
						{ problems: [...review.problems] }
					)
				};
			return {
				kind: 'prepared',
				arguments: payload,
				review: content,
				apply: async () =>
					toolResult(
						noteChangeOutput(
							review,
							await controllers.notes().applyReviewedChange(review.change, change.target)
						),
						payload
					)
			};
		}
	}
});

const sharedToolDefinitions = (controllers: ControllerFactory, provenanceId: ProvenanceId) => {
	const retrieval = () => ({
		ls: defineTool(
			'ls',
			'read',
			agentToolInputSchemas.ls,
			async (input) => await fileResult(await controllers.agentFiles().ls(input.path))
		),
		grep: defineTool(
			'grep',
			'read',
			agentToolInputSchemas.grep,
			async (input) =>
				await fileResult(
					await controllers.agentFiles().grep({
						pattern: input.pattern,
						path: input.path,
						fixed: input.fixed ?? false,
						ignoreCase: input.ignoreCase ?? false
					})
				)
		),
		sed: defineTool(
			'sed',
			'read',
			agentToolInputSchemas.sed,
			async (input) => await fileResult(await controllers.agentFiles().sed(input.path, input.range))
		),
		search: defineTool('search', 'read', agentToolInputSchemas.search, async (input) =>
			controllers.retrieval().search({
				query: input.query,
				...(input.projectId ? { projectId: input.projectId as ProjectId } : {}),
				...(input.createdAfter ? { createdAfter: input.createdAfter } : {}),
				...(input.createdBefore ? { createdBefore: input.createdBefore } : {})
			})
		),
		search_note: defineTool(
			'search_note',
			'read',
			agentToolInputSchemas.search_note,
			async (input) =>
				controllers.retrieval().search({
					query: input.query,
					noteId: input.noteId as NoteId,
					...(input.createdAfter ? { createdAfter: input.createdAfter } : {}),
					...(input.createdBefore ? { createdBefore: input.createdBefore } : {})
				})
		),
		get_workspace_context: defineTool(
			'get_workspace_context',
			'read',
			agentToolInputSchemas.get_workspace_context,
			async () => workspaceContext(await controllers.workspace().getShellContext())
		),
		get_today_view: defineTool(
			'get_today_view',
			'read',
			agentToolInputSchemas.get_today_view,
			async (input) => controllers.workspace().getTodayView(input)
		)
	});
	const projects = () => ({
		list_projects: defineTool(
			'list_projects',
			'read',
			agentToolInputSchemas.list_projects,
			async () => ({
				projects: (await controllers.projects().list()).projects.map(projectProject)
			})
		),
		get_project: defineTool(
			'get_project',
			'read',
			agentToolInputSchemas.get_project,
			async (input) => controllers.projects().get(input)
		),
		create_project: defineTool(
			'create_project',
			'mutation',
			agentToolInputSchemas.create_project,
			async (input) => projectProject((await controllers.projects().create(input)).project)
		),
		rename_project: defineTool(
			'rename_project',
			'mutation',
			agentToolInputSchemas.rename_project,
			async (input) => projectProject((await controllers.projects().rename(input)).project)
		),
		archive_project: defineTool(
			'archive_project',
			'mutation',
			agentToolInputSchemas.archive_project,
			async (input) => projectProject((await controllers.projects().archive(input)).project)
		),
		create_folder: defineTool(
			'create_folder',
			'mutation',
			agentToolInputSchemas.create_folder,
			// A folder is a note, so it takes the note write projection rather than shipping a
			// (necessarily empty) ProseMirror document with it.
			async (input) => projectNoteWrite((await controllers.projects().createFolder(input)).folder)
		),
		move_project_entry: defineTool(
			'move_project_entry',
			'mutation',
			agentToolInputSchemas.move_project_entry,
			async (input) => controllers.projects().move(input)
		)
	});
	const notes = () => ({
		get_note: defineTool('get_note', 'read', agentToolInputSchemas.get_note, async (input) =>
			noteView(await controllers.notes().readDocument({ noteId: input.noteId as NoteId }))
		),
		create_note: defineTool(
			'create_note',
			'mutation',
			// Optional here and required in `CreateNoteInput` on purpose. The service
			// will not invent a project, and a bare schema rejection would tell the
			// model only that a field is missing — which is what left it guessing in
			// the first place. Accepting the absence lets the failure carry the
			// projects it can choose from, which is an adapter's job.
			agentToolInputSchemas.create_note,
			async (input) => projectNoteWrite((await controllers.notes().create(input)).note)
		),
		save_note: defineNoteChangeTool(controllers, 'save_note', agentToolInputSchemas.save_note, {
			kind: 'replace',
			target: 'authored'
		}),
		edit_note: defineNoteChangeTool(controllers, 'edit_note', agentToolInputSchemas.edit_note, {
			kind: 'patch',
			target: 'authored'
		}),
		rename_note: defineTool(
			'rename_note',
			'mutation',
			agentToolInputSchemas.rename_note,
			async (input) => projectNoteWrite((await controllers.notes().rename(input)).note)
		),
		archive_note: defineTool(
			'archive_note',
			'mutation',
			agentToolInputSchemas.archive_note,
			async (input) => projectNoteWrite((await controllers.notes().archive(input)).note)
		),
		restore_note: defineTool(
			'restore_note',
			'mutation',
			agentToolInputSchemas.restore_note,
			async (input) => projectNoteWrite((await controllers.notes().restore(input)).note)
		),
		list_trashed_notes: defineTool(
			'list_trashed_notes',
			'read',
			agentToolInputSchemas.list_trashed_notes,
			async (input) => controllers.notes().listTrash(input)
		),
		delete_note_forever: defineTool(
			'delete_note_forever',
			'mutation',
			agentToolInputSchemas.delete_note_forever,
			async (input) => controllers.notes().deleteForever(input)
		),
		empty_note_trash: defineTool(
			'empty_note_trash',
			'mutation',
			agentToolInputSchemas.empty_note_trash,
			async (input) => controllers.notes().emptyTrash(input)
		),
		list_note_versions: defineTool(
			'list_note_versions',
			'read',
			agentToolInputSchemas.list_note_versions,
			async (input) => controllers.notes().listRevisions(input)
		),
		diff_note_versions: defineTool(
			'diff_note_versions',
			'read',
			agentToolInputSchemas.diff_note_versions,
			async (input) => controllers.notes().compareRevisions(input)
		),
		restore_note_version: defineTool(
			'restore_note_version',
			'mutation',
			agentToolInputSchemas.restore_note_version,
			async (input) => writtenWithEtag(await controllers.notes().restoreRevision(input))
		),
		publish_note: defineTool(
			'publish_note',
			'mutation',
			agentToolInputSchemas.publish_note,
			async (input) => writtenWithEtag(await controllers.notes().publish(input))
		),
		discard_note_draft: defineTool(
			'discard_note_draft',
			'mutation',
			agentToolInputSchemas.discard_note_draft,
			async (input) => controllers.notes().discardDraft(input)
		)
	});
	const todos = () => ({
		list_todos: defineTool(
			'list_todos',
			'read',
			agentToolInputSchemas.list_todos,
			async (input) => ({
				todos: (await controllers.todos().list(input)).todos.map((view) => projectTodo(view.todo))
			})
		),
		create_todo: defineTool(
			'create_todo',
			'mutation',
			agentToolInputSchemas.create_todo,
			async (input) => projectTodoWrite((await controllers.todos().create(input)).todo)
		),
		create_todos: defineTool(
			'create_todos',
			'mutation',
			agentToolInputSchemas.create_todos,
			async (input) => ({
				todos: (await controllers.todos().createBatch(input)).todos.map(projectTodoWrite)
			})
		),
		update_todo: defineTool(
			'update_todo',
			'mutation',
			agentToolInputSchemas.update_todo,
			// The controller also returns the whole `TodoView`, which the model never reads.
			async (input) => projectTodoWrite((await controllers.todos().update(input)).todo)
		)
	});
	const diagrams = () => ({
		revise_mermaid_diagram: defineTool(
			'revise_mermaid_diagram',
			'mutation',
			agentToolInputSchemas.revise_mermaid_diagram,
			async (input) => controllers.diagrams().reviseMermaid(input)
		),
		search_icons: defineTool(
			'search_icons',
			'read',
			agentToolInputSchemas.search_icons,
			async (input) => controllers.diagramStudio().searchDiagramIcons(input)
		),
		read_project_diagram: defineTool(
			'read_project_diagram',
			'read',
			agentToolInputSchemas.read_project_diagram,
			async (input) => diagramFile(await controllers.diagramStudio().readProjectDiagram(input))
		),
		promote_diagram: defineTool(
			'promote_diagram',
			'proposal',
			agentToolInputSchemas.promote_diagram,
			async (input) => controllers.diagrams().promote(input)
		)
	});
	const suggestions = () => ({
		list_suggestions: defineTool(
			'list_suggestions',
			'read',
			agentToolInputSchemas.list_suggestions,
			async (input) => ({
				suggestions: (await controllers.suggestions().list(input)).groups.flatMap((group) =>
					group.suggestions.map((view) => projectSuggestion(view.suggestion))
				)
			})
		),
		accept_suggestion: defineTool(
			'accept_suggestion',
			'mutation',
			agentToolInputSchemas.accept_suggestion,
			// `acceptReviewed`, not `accept`: a draw.io diagram accepted without its
			// review has no preview and can never gain one, and that guard lives in
			// `acceptReviewed`. Bound to the raw `accept`, this tool was the one
			// caller in the system that could mint a preview-less diagram. For every
			// other kind of suggestion the two are the same call.
			async (input) => controllers.suggestions().acceptReviewed(input)
		),
		reject_suggestion: defineTool(
			'reject_suggestion',
			'mutation',
			agentToolInputSchemas.reject_suggestion,
			async (input) => controllers.suggestions().reject(input)
		),
		revert_suggestion: defineTool(
			'revert_suggestion',
			'mutation',
			agentToolInputSchemas.revert_suggestion,
			async (input) => controllers.suggestions().revert(input)
		)
	});
	const skills = () => ({
		list_skills: defineTool('list_skills', 'read', agentToolInputSchemas.list_skills, async () =>
			controllers.skills().list()
		),
		save_skill: defineNoteChangeTool(controllers, 'save_skill', agentToolInputSchemas.save_skill, {
			kind: 'replace',
			target: 'skill'
		}),
		edit_skill: defineNoteChangeTool(controllers, 'edit_skill', agentToolInputSchemas.edit_skill, {
			kind: 'patch',
			target: 'skill'
		}),
		create_skill: defineTool(
			'create_skill',
			'mutation',
			agentToolInputSchemas.create_skill,
			async (input) => controllers.skills().create(input)
		),
		list_skill_versions: defineTool(
			'list_skill_versions',
			'read',
			agentToolInputSchemas.list_skill_versions,
			async (input) => ({
				revisions: (await controllers.skills().listVersions(input)).map(projectNoteRevision)
			})
		),
		restore_skill_version: defineTool(
			'restore_skill_version',
			'mutation',
			agentToolInputSchemas.restore_skill_version,
			async (input) => controllers.skills().restoreVersion(input)
		),
		update_skill: defineTool(
			'update_skill',
			'mutation',
			agentToolInputSchemas.update_skill,
			async (input) => controllers.skills().update(input)
		),
		set_skill_pinned: defineTool(
			'set_skill_pinned',
			'mutation',
			agentToolInputSchemas.set_skill_pinned,
			async (input) => {
				await controllers.skills().setPinned(input);
				return input;
			}
		)
	});
	const account = () => ({
		list_mcp_connections: defineTool(
			'list_mcp_connections',
			'read',
			agentToolInputSchemas.list_mcp_connections,
			async () => controllers.mcpConnections().list()
		),
		revoke_mcp_connection: defineTool(
			'revoke_mcp_connection',
			'mutation',
			agentToolInputSchemas.revoke_mcp_connection,
			async (input) =>
				revokedConnection(await controllers.mcpConnections().revoke(input.connectionId))
		),
		list_attachments: defineTool(
			'list_attachments',
			'read',
			agentToolInputSchemas.list_attachments,
			async (input) => controllers.attachments().list(input.noteId as NoteId)
		)
	});
	const memoryAndPreferences = () => ({
		list_project_memory: defineTool(
			'list_project_memory',
			'read',
			agentToolInputSchemas.list_project_memory,
			async (input) => ({
				entries: (
					await controllers
						.memory()
						.list({ projectId: input.projectId as ProjectId, sharedOnly: true })
				).entries.map(projectMemory)
			})
		),
		list_user_memory: defineTool(
			'list_user_memory',
			'read',
			agentToolInputSchemas.list_user_memory,
			async () => ({
				entries: (await controllers.memory().list({ sharedOnly: true })).entries.map(projectMemory)
			})
		),
		propose_memory_change: defineTool(
			'propose_memory_change',
			'proposal',
			agentToolInputSchemas.propose_memory_change,
			async (input) => {
				const { confidence, ...proposal } = readMemoryProposal(input);
				return controllers.memory().propose({
					...proposal,
					provenanceId,
					...(confidence !== undefined ? { confidence } : {})
				});
			}
		),
		list_trust_policies: defineTool(
			'list_trust_policies',
			'read',
			agentToolInputSchemas.list_trust_policies,
			async () => controllers.trustPolicies().list()
		),
		update_trust_policy: defineTool(
			'update_trust_policy',
			'mutation',
			agentToolInputSchemas.update_trust_policy,
			async (input) => controllers.trustPolicies().update(input)
		),
		list_tool_preferences: defineTool(
			'list_tool_preferences',
			'read',
			agentToolInputSchemas.list_tool_preferences,
			async (input) =>
				controllers
					.toolPreferences()
					.list(input.projectId ? { projectId: input.projectId as ProjectId } : {})
		),
		set_tool_enabled: defineTool(
			'set_tool_enabled',
			'mutation',
			agentToolInputSchemas.set_tool_enabled,
			async (input) =>
				controllers.toolPreferences().setEnabled({
					toolName: input.toolName,
					enabled: input.enabled,
					...(input.projectId ? { projectId: input.projectId as ProjectId } : {})
				})
		),
		get_agent_preferences: defineTool(
			'get_agent_preferences',
			'read',
			agentToolInputSchemas.get_agent_preferences,
			async () => controllers.agentSettings().getPreferences()
		),
		update_agent_preferences: defineTool(
			'update_agent_preferences',
			'mutation',
			agentToolInputSchemas.update_agent_preferences,
			/**
			 * The one write in the catalog that has to be asked for its own before-image.
			 * Every other mutating tool hands back the record whole, so the chat can show
			 * what a call did by reading the post-state against the arguments that set it —
			 * but a preference is a bare scalar, and "Default model: claude-opus-5" does not
			 * say whether that was a change or a restatement. Preferences are set rarely
			 * enough that one extra read costs nothing, and guessing the previous value
			 * client-side would mean reading it back *after* the write, which is the one
			 * moment it is guaranteed to be wrong.
			 */
			async (input) => controllers.agentSettings().changePreferences(input)
		),
		list_agent_models: defineTool(
			'list_agent_models',
			'read',
			agentToolInputSchemas.list_agent_models,
			async () => controllers.agentSettings().listModels()
		)
	});
	const deliverables = () => ({
		export_document: defineTool(
			'export_document',
			'mutation',
			agentToolInputSchemas.export_document,
			async (input) =>
				controllers.deliverables().generateDocument({
					projectId: input.projectId as ProjectId,
					noteIds: input.noteIds.map((noteId) => noteId as NoteId),
					title: input.title,
					format: input.format,
					...(input.templateId ? { templateId: input.templateId as TemplateId } : {})
				})
		),
		list_artifacts: defineTool(
			'list_artifacts',
			'read',
			agentToolInputSchemas.list_artifacts,
			async (input) => controllers.deliverables().listArtifacts(input.projectId)
		),
		list_templates: defineTool(
			'list_templates',
			'read',
			agentToolInputSchemas.list_templates,
			async (input) => controllers.deliverables().listTemplates(input.projectId)
		),
		get_export_settings: defineTool(
			'get_export_settings',
			'read',
			agentToolInputSchemas.get_export_settings,
			async (input) => controllers.deliverables().getExportSettings(input.projectId)
		),
		update_export_settings: defineTool(
			'update_export_settings',
			'mutation',
			agentToolInputSchemas.update_export_settings,
			async (input) =>
				controllers.deliverables().updateExportSettings(input.projectId, exportSettings(input))
		),
		get_artifact: defineTool(
			'get_artifact',
			'read',
			agentToolInputSchemas.get_artifact,
			async (input) => foundArtifact(await controllers.deliverables().getArtifact(input.artifactId))
		),
		download_artifact: defineTool(
			'download_artifact',
			'read',
			agentToolInputSchemas.download_artifact,
			async (input) => controllers.deliverables().downloadArtifact(input.artifactId)
		),
		delete_artifact: defineTool(
			'delete_artifact',
			'mutation',
			agentToolInputSchemas.delete_artifact,
			async (input) =>
				deletedArtifact(await controllers.deliverables().deleteArtifact(input.artifactId))
		),
		regenerate_artifact: defineTool(
			'regenerate_artifact',
			'mutation',
			agentToolInputSchemas.regenerate_artifact,
			async (input) => controllers.deliverables().regenerateArtifact(input.artifactId)
		)
	});
	const widgets = () => ({
		read_widget_catalog: defineTool(
			'read_widget_catalog',
			'read',
			agentToolInputSchemas.read_widget_catalog,
			async () => controllers.widgets().catalog()
		),
		create_widget: defineTool(
			'create_widget',
			'mutation',
			agentToolInputSchemas.create_widget,
			async (input) => {
				const creation = readWidgetCreation(input);
				if (creation.draft.kind === 'failure') throw creation.draft.error;
				const { widget, report } = await controllers.widgets().create({
					id: crypto.randomUUID() as WidgetId,
					...(creation.projectId ? { projectId: creation.projectId } : {}),
					draft: creation.draft.draft
				});
				return { ...createdWidget(widget, creation.noteId), ...widgetShows(report, 'write') };
			}
		),
		list_widgets: defineTool(
			'list_widgets',
			'read',
			agentToolInputSchemas.list_widgets,
			async (input) => ({
				widgets: (await controllers.widgets().list(input)).widgets.map((widget) => ({
					widgetId: widget.id,
					title: widget.title,
					updatedAt: widget.updatedAt
				}))
			})
		),
		read_widget: defineTool(
			'read_widget',
			'read',
			agentToolInputSchemas.read_widget,
			async (input) => {
				const { widget, report } = await controllers.widgets().get(input);
				return { widget, ...widgetShows(report, 'read') };
			}
		),
		edit_widget_data: defineTool(
			'edit_widget_data',
			'mutation',
			agentToolInputSchemas.edit_widget_data,
			async (input) => {
				const edit = readWidgetDataEdit(input);
				const { widget, report } = await controllers.widgets().edit({
					widgetId: edit.widgetId,
					edit: { kind: 'data', expectedDataRevision: edit.expectedDataRevision, patch: edit.patch }
				});
				return { widget, ...widgetShows(report, 'write') };
			}
		),
		edit_widget_layout: defineTool(
			'edit_widget_layout',
			'mutation',
			agentToolInputSchemas.edit_widget_layout,
			async (input) => {
				const edit = readWidgetLayoutEdit(input);
				const { widget, report } = await controllers.widgets().edit({
					widgetId: edit.widgetId,
					edit: {
						kind: 'layout',
						expectedLayoutRevision: edit.expectedLayoutRevision,
						patch: edit.patch
					}
				});
				return { widget, ...widgetShows(report, 'write') };
			}
		)
	});
	const schedules = () => ({
		list_schedules: defineTool(
			'list_schedules',
			'read',
			agentToolInputSchemas.list_schedules,
			async () => ({
				schedules: (await controllers.schedules().list()).schedules.map(scheduleView)
			})
		),
		get_schedule: defineTool(
			'get_schedule',
			'read',
			agentToolInputSchemas.get_schedule,
			async (input) => scheduleView((await controllers.schedules().get(input)).schedule)
		),
		list_schedule_runs: defineTool(
			'list_schedule_runs',
			'read',
			agentToolInputSchemas.list_schedule_runs,
			async (input) => ({
				runs: (await controllers.schedules().listRuns({ scheduleId: input.scheduleId })).runs.map(
					scheduleRunView
				)
			})
		)
	});
	return {
		...retrieval(),
		...projects(),
		...notes(),
		...todos(),
		...diagrams(),
		...suggestions(),
		...skills(),
		...account(),
		...memoryAndPreferences(),
		...deliverables(),
		...widgets(),
		...schedules()
	};
};

/** A schedule as a model reads it: `asksBeforeChanges` says what its execution mode means. */
const scheduleView = (schedule: Schedule) => ({
	scheduleId: schedule.id,
	title: schedule.title,
	prompt: schedule.prompt,
	recurrence: schedule.recurrence,
	timeZone: schedule.timeZone,
	// What each run starts with. An absent project is the whole workspace, and an absent model
	// is the user's default.
	...(schedule.projectId ? { projectId: schedule.projectId } : {}),
	...(schedule.model ? { model: schedule.model } : {}),
	skillNoteIds: schedule.skillNoteIds,
	asksBeforeChanges: schedule.executionMode === 'approval_required',
	status: schedule.status,
	...(schedule.status === 'active' ? { nextRunAt: schedule.nextRunAt } : {}),
	createdAt: schedule.createdAt,
	updatedAt: schedule.updatedAt
});

const scheduleRunView = (run: ScheduleRun) => ({
	scheduledFor: run.scheduledFor,
	startedBy: run.trigger === 'recurrence' ? 'schedule' : 'user',
	status: run.status,
	conversationId: run.conversationId,
	createdAt: run.createdAt
});

/**
 * The tools that change a schedule or start one of its runs. A run that a schedule started is
 * not offered them: with nobody present it must not reschedule itself or start further runs
 * (ADR 0052). No tool states an execution mode, so a schedule made here asks before each change.
 */
const scheduleChangeDefinitions = (controllers: ControllerFactory) => ({
	create_schedule: defineTool(
		'create_schedule',
		'mutation',
		agentToolInputSchemas.create_schedule,
		async (input) =>
			scheduleView(
				(
					await controllers.schedules().create({
						id: crypto.randomUUID() as ScheduleId,
						definition: {
							...input,
							skillNoteIds: input.skillNoteIds ?? [],
							executionMode: 'approval_required'
						}
					})
				).schedule
			)
	),
	update_schedule: defineTool(
		'update_schedule',
		'mutation',
		agentToolInputSchemas.update_schedule,
		async (input) => {
			const changes: ScheduleChanges = {
				...(input.title !== undefined ? { title: input.title } : {}),
				...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
				...(input.recurrence !== undefined ? { recurrence: input.recurrence } : {}),
				...(input.timeZone !== undefined ? { timeZone: input.timeZone } : {}),
				...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
				...(input.model !== undefined ? { model: input.model } : {}),
				...(input.skillNoteIds !== undefined ? { skillNoteIds: input.skillNoteIds } : {})
			};
			return scheduleView(
				(await controllers.schedules().update({ scheduleId: input.scheduleId, changes })).schedule
			);
		}
	),
	pause_schedule: defineTool(
		'pause_schedule',
		'mutation',
		agentToolInputSchemas.pause_schedule,
		async (input) => scheduleView((await controllers.schedules().pause(input)).schedule)
	),
	resume_schedule: defineTool(
		'resume_schedule',
		'mutation',
		agentToolInputSchemas.resume_schedule,
		async (input) => scheduleView((await controllers.schedules().resume(input)).schedule)
	),
	delete_schedule: defineTool(
		'delete_schedule',
		'mutation',
		agentToolInputSchemas.delete_schedule,
		async (input) => {
			await controllers.schedules().remove(input);
			return { deleted: true, scheduleId: input.scheduleId };
		}
	),
	run_schedule: defineTool(
		'run_schedule',
		'mutation',
		agentToolInputSchemas.run_schedule,
		async (input) => {
			const receipt = await controllers
				.agentHarness()
				.runScheduleNow({ scheduleId: input.scheduleId, requestId: crypto.randomUUID() });
			return { started: true, conversationId: receipt.conversationId };
		}
	)
});
const selectionToolDefinitions = (
	controllers: ControllerFactory,
	selection: TextSelection,
	model: string
) => ({
	extract_promises: defineTool(
		'extract_promises',
		'proposal',
		agentToolInputSchemas.extract_promises,
		async (input) => ({
			...(await controllers.todos().extractPromises({
				selection,
				...(input.responsibility ? { responsibility: input.responsibility } : {})
			})),
			sourceNoteId: selection.noteId
		})
	),
	relate_selection: defineTool(
		'relate_selection',
		'proposal',
		agentToolInputSchemas.relate_selection,
		async () => ({
			...(await controllers.relationships().suggestFromSelection({ selection })),
			sourceNoteId: selection.noteId
		})
	),
	find_references: defineTool(
		'find_references',
		'proposal',
		agentToolInputSchemas.find_references,
		async () => ({
			...(await controllers.references().suggestFromSelection({ selection }, { model })),
			sourceNoteId: selection.noteId
		})
	),
	create_skill_from_selection: defineTool(
		'create_skill_from_selection',
		'mutation',
		agentToolInputSchemas.create_skill_from_selection,
		async (input) => ({
			...(await controllers.skills().createFromSelection({ ...input, selection })),
			sourceNoteId: selection.noteId
		})
	)
});
const appToolDefinitions = (controllers: ControllerFactory, context: AgentToolContext) => {
	const origin: DiagramOrigin = {
		kind: 'conversation',
		conversationId: context.input.conversationId
	};
	return {
		load_skill: defineTool('load_skill', 'read', agentToolInputSchemas.load_skill, async (input) =>
			skillView(
				await controllers.skills().use({
					noteId: input.noteId as NoteId,
					provenanceId: context.provenanceId,
					...(context.input.noteId ? { contextNoteId: context.input.noteId } : {})
				})
			)
		),
		create_diagram: defineTool(
			'create_diagram',
			'mutation',
			// `projectId` is optional here and required on `CreateDiagramInput`, for the
			// reason `create_note` is: a bare schema rejection would tell the model only
			// that a field is missing, and `requireProject` names the projects instead.
			agentToolInputSchemas.create_diagram,
			async (input, signal) =>
				createdDiagram(
					await controllers
						.diagramStudio()
						.createDiagram(
							{ ...diagramDocument(input), projectId: input.projectId, origin },
							signal
						)
				)
		),
		edit_diagram: defineTool(
			'edit_diagram',
			'mutation',
			agentToolInputSchemas.edit_diagram,
			async (input, signal) =>
				controllers
					.diagramStudio()
					.editDiagram({ ...diagramDocument(input), diagramId: input.diagramId, origin }, signal)
		),
		read_canvas_diagram: defineTool(
			'read_canvas_diagram',
			'read',
			agentToolInputSchemas.read_canvas_diagram,
			async () =>
				controllers
					.diagramStudio()
					.readCanvasDiagram({ conversationId: context.input.conversationId })
		)
	};
};
const mcpOnlyDefinitions = (controllers: ControllerFactory, context: McpToolContext) => ({
	load_skill: defineTool('load_skill', 'read', agentToolInputSchemas.load_skill, async (input) =>
		skillView(
			await controllers
				.skills()
				.use({ noteId: input.noteId as NoteId, provenanceId: context.provenanceId })
		)
	),
	create_diagram: defineTool(
		'create_diagram',
		'mutation',
		agentToolInputSchemas.create_diagram,
		async (input, signal) =>
			createdDiagram(
				await controllers
					.diagramStudio()
					.createDiagram(
						{ ...diagramDocument(input), projectId: input.projectId, origin: MCP_ORIGIN },
						signal
					)
			)
	),
	create_diagrams: defineTool(
		'create_diagrams',
		'mutation',
		agentToolInputSchemas.create_diagrams,
		async (input, signal) =>
			createdDiagrams(
				await controllers.diagramStudio().createDiagrams(
					{
						projectId: input.projectId,
						diagrams: input.diagrams.map(diagramDocument),
						origin: MCP_ORIGIN
					},
					signal
				)
			)
	),
	edit_diagram: defineTool(
		'edit_diagram',
		'mutation',
		agentToolInputSchemas.edit_diagram,
		async (input, signal) =>
			controllers
				.diagramStudio()
				.editDiagram(
					{ ...diagramDocument(input), diagramId: input.diagramId, origin: MCP_ORIGIN },
					signal
				)
	)
});
const mcpRenderingDefinitions = (controllers: ControllerFactory) => ({
	preview_diagram: defineRenderingTool(
		'preview_diagram',
		agentToolInputSchemas.preview_diagram,
		async (input, signal) =>
			diagramPreviewResult(await controllers.previews().previewDiagram(input, signal))
	),
	preview_note: defineRenderingTool(
		'preview_note',
		agentToolInputSchemas.preview_note,
		async (input, signal) =>
			notePreviewResult(await controllers.previews().previewNote(input, signal))
	)
});
type BuiltToolName =
	| keyof ReturnType<typeof mcpRenderingDefinitions>
	| keyof ReturnType<typeof sharedToolDefinitions>
	| keyof ReturnType<typeof selectionToolDefinitions>
	| keyof ReturnType<typeof appToolDefinitions>
	| keyof ReturnType<typeof mcpOnlyDefinitions>
	| keyof ReturnType<typeof scheduleChangeDefinitions>;
type Total<T extends never> = T;
type _BuildersCoverCatalog = Total<Exclude<ToolName, BuiltToolName>>;
type _BuildersNameNothingElse = Total<Exclude<BuiltToolName, ToolName>>;

/**
 * Every tool of an in-app agent run. The selection tools exist only for a run with a selection,
 * and the tools that change a schedule only for a run a person started.
 */
export const createAgentTools = (
	controllers: ControllerFactory,
	context: AgentToolContext
): readonly AgentTool[] => [
	...Object.values(sharedToolDefinitions(controllers, context.provenanceId)),
	...Object.values(appToolDefinitions(controllers, context)),
	...(context.input.schedule ? [] : Object.values(scheduleChangeDefinitions(controllers))),
	...(context.input.selection
		? Object.values(selectionToolDefinitions(controllers, context.input.selection, context.model))
		: [])
];

/** Every tool an MCP client can reach. */
export const createMcpTools = (
	controllers: ControllerFactory,
	context: McpToolContext
): readonly McpTool[] => [
	...Object.values(sharedToolDefinitions(controllers, context.provenanceId)),
	...Object.values(scheduleChangeDefinitions(controllers)),
	...Object.values(mcpOnlyDefinitions(controllers, context)),
	...Object.values(mcpRenderingDefinitions(controllers))
];
