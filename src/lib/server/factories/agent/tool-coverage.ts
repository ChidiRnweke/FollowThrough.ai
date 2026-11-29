import type { AgentToolContractMap } from '$lib/models/agent';
import { type ToolName } from '$lib/models/agent/tool-catalog';
import type { AgentFilesController } from '$lib/server/controllers/agent-files/controller';
import type { AgentHarness } from '$lib/server/controllers/agent/controller';
import type { AgentSettingsController } from '$lib/server/controllers/agent/settings/controller';
import type { ToolPreferencesController } from '$lib/server/controllers/agent/tool-preferences/controller';
import type { TrustPoliciesController } from '$lib/server/controllers/agent/trust-policies/controller';
import type { McpConnectionsController } from '$lib/server/controllers/mcp-connections/controller';
import type { SignedInBrowsersController } from '$lib/server/controllers/signed-in-browsers/controller';
import type { AttachmentsController } from '$lib/server/controllers/attachments/controller';
import type { ConnectorsController } from '$lib/server/controllers/connectors/controller';
import type { SchedulesController } from '$lib/server/controllers/schedules/controller';
import type { ContextUsageController } from '$lib/server/controllers/context-usage/controller';
import type { DeliverablesController } from '$lib/server/controllers/deliverables/controller';
import type { DiagramStudioController } from '$lib/server/controllers/diagram-studio/controller';
import type { PreviewsController } from '$lib/server/controllers/previews/controller';
import type { DiagramsController } from '$lib/server/controllers/diagrams/controller';
import type { RetrievalController } from '$lib/server/controllers/knowledge-search/controller';
import type { MemoryController } from '$lib/server/controllers/memory/controller';
import type { NotesController } from '$lib/server/controllers/notes/controller';
import type { ProjectsController } from '$lib/server/controllers/projects/controller';
import type { ReferencesController } from '$lib/server/controllers/references/controller';
import type { RelationshipsController } from '$lib/server/controllers/relationships/controller';
import type { SkillsController } from '$lib/server/controllers/skills/controller';
import type { SuggestionsController } from '$lib/server/controllers/suggestions/controller';
import type { TelemetryController } from '$lib/server/controllers/telemetry/controller';
import type { TodosController } from '$lib/server/controllers/todos/controller';
import type { WidgetsController } from '$lib/server/controllers/widgets/controller';
import type { WorkspaceController } from '$lib/server/controllers/workspace/controller';
interface CoveredAgentControllers {
	readonly agentHarness: AgentHarness;
	readonly agentFiles: AgentFilesController;
	readonly workspace: WorkspaceController;
	readonly projects: ProjectsController;
	readonly notes: NotesController;
	readonly todos: TodosController;
	readonly relationships: RelationshipsController;
	readonly references: ReferencesController;
	readonly diagrams: DiagramsController;
	readonly diagramStudio: DiagramStudioController;
	readonly previews: PreviewsController;
	readonly suggestions: SuggestionsController;
	readonly skills: SkillsController;
	readonly trustPolicies: TrustPoliciesController;
	readonly toolPreferences: ToolPreferencesController;
	readonly agentSettings: AgentSettingsController;
	readonly mcpConnections: McpConnectionsController;
	readonly signedInBrowsers: SignedInBrowsersController;
	readonly attachments: AttachmentsController;
	readonly deliverables: DeliverablesController;
	readonly memory: MemoryController;
	readonly widgets: WidgetsController;
	readonly retrieval: RetrievalController;
	readonly contextUsage: ContextUsageController;
	readonly connectors: ConnectorsController;
	readonly schedules: SchedulesController;
	readonly telemetry: TelemetryController;
}

export type AgentToolCoverage = AgentToolContractMap<CoveredAgentControllers>;

/**
 * Why most of the studio's surface is not an agent tool: these are the user
 * saying what the project keeps, and the studio is where they say it.
 */
const STUDIO_GESTURE =
	'Keeping a diagram is the user saying it is worth keeping; the studio owns that gate.';

/**
 * Why connector management is not an agent tool: connecting signs the user in
 * to another service, and the user decides what the agent may do there
 * (ADR 0049).
 */
const CONNECTOR_GESTURE =
	"Connecting a service, signing in to it and choosing what its tools may do are the user's decisions in Settings.";

/**
 * Why browser sessions are not an agent tool: they are the user's sign-ins, and an agent session,
 * including one that runs through MCP, does not end or survey them.
 */
const SIGN_IN_GESTURE =
	"Which browsers stay signed in is the user's decision in Settings, made from a signed-in browser.";

/** Why a widget's trash is not an agent tool: removing one is the user saying what the project keeps. */
const WIDGET_GESTURE =
	'Moving a widget to or from the trash is a user gesture in the gallery and the trash.';

export const agentToolCoverage = {
	agentHarness: {
		openMcpTools: {
			kind: 'excluded',
			reason: 'The harness serves tools to MCP; it is not a tool itself.'
		},
		execute: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		finishCancellation: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		failRun: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		runDueSchedule: {
			kind: 'excluded',
			reason: 'Only the worker starts the run of a schedule whose time has come.'
		},
		runScheduleNow: { kind: 'mutation', tools: ['run_schedule'] },
		recoverInterrupted: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		resumeQueued: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		synchronize: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		submit: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		getRun: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		listRunEvents: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		observeRun: {
			kind: 'excluded',
			reason: 'Event-stream delivery belongs to the application lifecycle.'
		},
		isRunStreamComplete: {
			kind: 'excluded',
			reason: 'Event-stream delivery belongs to the application lifecycle.'
		},
		decide: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		decideMany: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		cancel: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		retry: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		listSessions: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		renameSession: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		},
		deleteSession: {
			kind: 'excluded',
			reason: 'Chat run control belongs to the user and application lifecycle.'
		}
	},
	agentFiles: {
		ls: { kind: 'read', tools: ['ls'] },
		grep: { kind: 'read', tools: ['grep'] },
		sed: { kind: 'read', tools: ['sed'] }
	},
	workspace: {
		pullChangePage: {
			kind: 'excluded',
			reason: 'Browser synchronization checkpoints each journal page.'
		},
		cancelMutation: {
			kind: 'excluded',
			reason: 'Browser recovery cancels uncertain local operations.'
		},
		readResource: {
			kind: 'excluded',
			reason: 'Conditional resource reads are a browser persistence protocol.'
		},
		getShellContext: { kind: 'read', tools: ['get_workspace_context'] },
		getTodayView: { kind: 'read', tools: ['get_today_view'] }
	},
	projects: {
		synchronize: {
			kind: 'excluded',
			reason: 'Offline replay uses guarded browser mutation receipts.'
		},
		list: { kind: 'read', tools: ['list_projects'] },
		get: { kind: 'read', tools: ['get_project'] },
		create: { kind: 'mutation', tools: ['create_project'] },
		rename: { kind: 'mutation', tools: ['rename_project'] },
		archive: { kind: 'mutation', tools: ['archive_project'] },
		createFolder: { kind: 'mutation', tools: ['create_folder'] },
		move: { kind: 'mutation', tools: ['move_project_entry'] },
		setSectionNumberingDefault: {
			kind: 'excluded',
			reason: 'A viewing default for the editor; it changes nothing the agent can read.'
		}
	},
	notes: {
		importMarkdownArchive: {
			kind: 'excluded',
			reason: 'Archive imports require a user-supplied multipart file.'
		},
		synchronize: {
			kind: 'excluded',
			reason: 'Offline replay uses guarded browser mutation receipts.'
		},
		get: {
			kind: 'excluded',
			reason: 'The agent reads a note as a document file with get_note (readDocument).'
		},
		listDocuments: {
			kind: 'excluded',
			reason: 'Request batching for the export dialog; the agent reads a note with get_note.'
		},
		create: { kind: 'mutation', tools: ['create_note'] },
		save: {
			kind: 'excluded',
			reason:
				'Browser draft saves use synchronized writes; agent body tools apply prepared reviews.'
		},
		prepareChange: {
			kind: 'excluded',
			reason: 'Prepares the review that the note and skill write tools apply; it does not write.'
		},
		applyReviewedChange: {
			kind: 'mutation',
			tools: ['save_note', 'edit_note', 'save_skill', 'edit_skill']
		},
		publish: { kind: 'mutation', tools: ['publish_note'] },
		discardDraft: { kind: 'mutation', tools: ['discard_note_draft'] },
		searchText: {
			kind: 'excluded',
			reason: 'Global text search is a UI surface; the agent finds notes with search_knowledge.'
		},
		replaceText: {
			kind: 'excluded',
			reason: 'Bulk replace is a UI surface; the agent edits a note with edit_note.'
		},
		rename: { kind: 'mutation', tools: ['rename_note'] },
		archive: { kind: 'mutation', tools: ['archive_note'] },
		restore: { kind: 'mutation', tools: ['restore_note'] },
		listTrash: { kind: 'read', tools: ['list_trashed_notes'] },
		deleteForever: { kind: 'mutation', tools: ['delete_note_forever'] },
		emptyTrash: { kind: 'mutation', tools: ['empty_note_trash'] },
		listRevisions: { kind: 'read', tools: ['list_note_versions'] },
		getRevision: {
			kind: 'excluded',
			reason: 'Diff rendering detail; the agent reads note content with get_note.'
		},
		readRevision: {
			kind: 'excluded',
			reason: 'Published version bodies are mounted under the note versions directory for sed.'
		},
		compareRevisions: { kind: 'read', tools: ['diff_note_versions'] },
		restoreRevision: { kind: 'mutation', tools: ['restore_note_version'] },
		setSectionNumbering: {
			kind: 'excluded',
			reason: 'Section numbering is a visual editor preference; note content is unchanged.'
		},
		readDocument: { kind: 'read', tools: ['get_note'] }
	},
	todos: {
		synchronize: {
			kind: 'excluded',
			reason: 'Offline replay uses guarded browser mutation receipts.'
		},
		list: { kind: 'read', tools: ['list_todos'] },
		get: {
			kind: 'excluded',
			reason: 'Reading one todo adds nothing over list, which already returns the same fields.'
		},
		count: {
			kind: 'excluded',
			reason: 'Counts serve the context bar; the agent reads todos through list.'
		},
		listCategories: {
			kind: 'excluded',
			reason: 'Category names serve the filter menu; the agent reads todos through list.'
		},
		exportBoardPdf: {
			kind: 'excluded',
			reason: 'Board export is a user download; the agent reads todos through list.'
		},
		create: { kind: 'mutation', tools: ['create_todo'] },
		createBatch: { kind: 'mutation', tools: ['create_todos'] },
		update: { kind: 'mutation', tools: ['update_todo'] },
		remove: {
			kind: 'excluded',
			reason: 'Deleting todos stays a deliberate user action in the detail panel.'
		},
		extractPromises: { kind: 'proposal', tools: ['extract_promises'] },
		executePromiseRun: {
			kind: 'excluded',
			reason: 'The application executes persisted promise extraction requests.'
		},
		resumeQueuedPromiseRun: {
			kind: 'excluded',
			reason: 'The application resumes queued promise extraction requests after startup.'
		},
		startExtractPromises: {
			kind: 'excluded',
			reason:
				'The editor starts this as a cancellable run; the agent calls the synchronous method instead.'
		}
	},
	relationships: {
		suggestFromSelection: { kind: 'proposal', tools: ['relate_selection'] },
		executeRelatedNoteRun: {
			kind: 'excluded',
			reason: 'The Relationships controller executes a saved related-note request.'
		},
		resumeQueuedRelatedNoteRun: {
			kind: 'excluded',
			reason: 'Startup resumes queued related-note searches.'
		},
		startSuggestFromSelection: {
			kind: 'excluded',
			reason:
				'The editor starts this as a cancellable run; the agent calls the synchronous method instead.'
		}
	},
	references: {
		suggestFromSelection: { kind: 'proposal', tools: ['find_references'] },
		executeReferenceRun: {
			kind: 'excluded',
			reason: 'The References controller executes a stored editor request.'
		},
		resumeQueuedReferenceRun: {
			kind: 'excluded',
			reason: 'Startup recovers committed reference searches.'
		},
		startSuggestFromSelection: {
			kind: 'excluded',
			reason:
				'The editor starts this as a cancellable run; the agent calls the synchronous method instead.'
		}
	},
	diagrams: {
		generateMermaid: {
			kind: 'excluded',
			reason:
				'Mermaid generation is the inline note editor flow; the agent presents a canvas diagram with create_diagram.'
		},
		reviseMermaid: { kind: 'mutation', tools: ['revise_mermaid_diagram'] },
		reviseInlineMermaid: {
			kind: 'excluded',
			reason: 'Inline diagram revision is scoped to the editor workflow.'
		},
		convertInlineMermaid: {
			kind: 'excluded',
			reason: 'Inline draw.io conversion is scoped to the note editor review workflow.'
		},
		promote: { kind: 'proposal', tools: ['promote_diagram'] },
		startGenerateMermaid: {
			kind: 'excluded',
			reason:
				'The editor starts this as a cancellable run; the agent calls the synchronous method instead.'
		},
		startReviseInlineMermaid: {
			kind: 'excluded',
			reason:
				'The editor starts this as a cancellable run; the agent calls the synchronous method instead.'
		},
		startConvertInlineMermaid: {
			kind: 'excluded',
			reason:
				'The editor starts this as a cancellable run; the agent calls the synchronous method instead.'
		},
		executeDiagramRun: {
			kind: 'excluded',
			reason: 'Executes a saved diagram action after its durable claim.'
		},
		resumeQueuedDiagramRun: {
			kind: 'excluded',
			reason: 'Startup recovery resumes saved diagram actions.'
		}
	},
	previews: {
		previewDiagram: { kind: 'read', tools: ['preview_diagram'] },
		previewNote: { kind: 'read', tools: ['preview_note'] }
	},
	diagramStudio: {
		synchronize: {
			kind: 'excluded',
			reason: 'Deliver version-guarded device mutations through the shared outbox.'
		},
		createDiagram: { kind: 'mutation', tools: ['create_diagram'] },
		createDiagrams: { kind: 'mutation', tools: ['create_diagrams'] },
		editDiagram: { kind: 'mutation', tools: ['edit_diagram'] },
		readCanvasDiagram: { kind: 'read', tools: ['read_canvas_diagram'] },
		readProjectDiagram: { kind: 'read', tools: ['read_project_diagram'] },
		searchDiagramIcons: { kind: 'read', tools: ['search_icons'] },
		archiveProjectDiagram: { kind: 'excluded', reason: STUDIO_GESTURE },
		restoreProjectDiagram: { kind: 'excluded', reason: STUDIO_GESTURE },
		listTrashedProjectDiagrams: {
			kind: 'excluded',
			reason:
				'The trash is a place the user looks, not a source the agent reads: a diagram in it has been taken out of the project on purpose.'
		},
		findConversationDiagram: { kind: 'excluded', reason: STUDIO_GESTURE },
		renameProjectDiagram: { kind: 'excluded', reason: STUDIO_GESTURE },
		saveProjectDiagramDraft: { kind: 'excluded', reason: STUDIO_GESTURE },
		publishProjectDiagram: { kind: 'excluded', reason: STUDIO_GESTURE },
		listDiagramRevisions: { kind: 'excluded', reason: STUDIO_GESTURE },
		getDiagramRevision: { kind: 'excluded', reason: STUDIO_GESTURE },
		restoreDiagramRevision: { kind: 'excluded', reason: STUDIO_GESTURE },
		deleteProjectDiagram: {
			kind: 'excluded',
			reason: 'Deleting a diagram can break notes that render it; it stays a confirmed user action.'
		},
		countDiagramReferences: {
			kind: 'excluded',
			reason: 'The reference count exists to word the delete confirmation.'
		},
		getProjectDiagram: {
			kind: 'excluded',
			reason: 'The studio canvas loads its own diagram; agent source is mounted for sed.'
		},
		listProjectDiagrams: {
			kind: 'excluded',
			reason:
				'The project diagram gallery is a UI surface; the agent finds diagrams with search_knowledge.'
		},
		countProjectDiagrams: {
			kind: 'excluded',
			reason: 'The count exists to fill in a number on the project overview.'
		}
	},
	suggestions: {
		list: { kind: 'read', tools: ['list_suggestions'] },
		listPendingMemory: {
			kind: 'excluded',
			reason: 'Pending memory review is scoped to the notification and memory UI.'
		},
		acceptReviewed: { kind: 'mutation', tools: ['accept_suggestion'] },
		accept: {
			kind: 'excluded',
			reason:
				'Acceptance goes through acceptReviewed, which refuses a draw.io diagram that has no review to draw its preview.'
		},
		reject: { kind: 'mutation', tools: ['reject_suggestion'] },
		revert: { kind: 'mutation', tools: ['revert_suggestion'] }
	},
	skills: {
		synchronize: {
			kind: 'excluded',
			reason: 'Offline replay uses guarded browser mutation receipts.'
		},
		list: { kind: 'read', tools: ['list_skills'] },
		get: {
			kind: 'excluded',
			reason:
				'Skill reads go through load_skill; the controller method still serves the UI and the skill write tools.'
		},
		create: { kind: 'mutation', tools: ['create_skill'] },
		createFromSelection: { kind: 'mutation', tools: ['create_skill_from_selection'] },
		listVersions: { kind: 'read', tools: ['list_skill_versions'] },
		restoreVersion: { kind: 'mutation', tools: ['restore_skill_version'] },
		update: { kind: 'mutation', tools: ['update_skill'] },
		setPinned: { kind: 'mutation', tools: ['set_skill_pinned'] },
		use: { kind: 'read', tools: ['load_skill'] }
	},
	attachments: {
		initiate: { kind: 'excluded', reason: 'The agent cannot upload local user files.' },
		complete: { kind: 'excluded', reason: 'The agent cannot commit upload intents.' },
		completeForTodo: { kind: 'excluded', reason: 'The agent cannot commit upload intents.' },
		list: { kind: 'read', tools: ['list_attachments'] },
		listForProject: {
			kind: 'excluded',
			reason: 'Project attachments enter agent context through semantic retrieval.'
		},
		listForTodo: {
			kind: 'excluded',
			reason:
				'Todo screenshots enter agent context through the description text and semantic retrieval.'
		},
		download: { kind: 'excluded', reason: 'Signed URLs are only returned to the user interface.' },
		downloadById: {
			kind: 'excluded',
			reason: 'Signed URLs are only returned to the user interface.'
		},
		retry: { kind: 'excluded', reason: 'Attachment processing is managed by the user.' },
		removeById: { kind: 'excluded', reason: 'Project attachments are managed by the user.' },
		read: {
			kind: 'excluded',
			reason: 'Extracted attachment text is mounted under the project attachments directory.'
		},
		remove: { kind: 'excluded', reason: 'Bundle resources are managed by the user.' }
	},
	deliverables: {
		synchronize: { kind: 'excluded', reason: 'Version-guarded device outbox submission.' },
		initiateTemplateUpload: {
			kind: 'excluded',
			reason: 'The agent cannot upload local user files.'
		},
		completeTemplateUpload: { kind: 'excluded', reason: 'The agent cannot commit upload intents.' },
		listTemplates: { kind: 'read', tools: ['list_templates'] },
		deleteTemplate: {
			kind: 'excluded',
			reason: 'Template management is a deliberate user action.'
		},
		generateDocument: { kind: 'mutation', tools: ['export_document'] },
		generateBundle: {
			kind: 'excluded',
			reason:
				'A zip download URL is only useful to a browser; the agent generates documents one at a time.'
		},
		previewDocument: {
			kind: 'excluded',
			reason: 'Preview is an interactive UI flow; the agent generates documents directly.'
		},
		getExportSettings: { kind: 'read', tools: ['get_export_settings'] },
		updateExportSettings: { kind: 'mutation', tools: ['update_export_settings'] },
		listArtifacts: { kind: 'read', tools: ['list_artifacts'] },
		getArtifact: { kind: 'read', tools: ['get_artifact'] },
		downloadArtifact: { kind: 'read', tools: ['download_artifact'] },
		deleteArtifact: { kind: 'mutation', tools: ['delete_artifact'] },
		regenerateArtifact: { kind: 'mutation', tools: ['regenerate_artifact'] }
	},
	trustPolicies: {
		synchronize: { kind: 'excluded', reason: 'Version-guarded device outbox submission.' },
		list: { kind: 'read', tools: ['list_trust_policies'] },
		update: { kind: 'mutation', tools: ['update_trust_policy'] }
	},
	toolPreferences: {
		synchronize: { kind: 'excluded', reason: 'Version-guarded device outbox submission.' },
		list: { kind: 'read', tools: ['list_tool_preferences'] },
		setEnabled: { kind: 'mutation', tools: ['set_tool_enabled'] },
		clearOverride: {
			kind: 'excluded',
			reason:
				'Resetting a project override to the workspace default is a settings-page affordance; the agent turns a tool on or off outright.'
		}
	},
	memory: {
		synchronize: { kind: 'excluded', reason: 'Device mutations use the shared versioned outbox.' },
		list: { kind: 'read', tools: ['list_project_memory', 'list_user_memory'] },
		propose: { kind: 'proposal', tools: ['propose_memory_change'] },
		create: {
			kind: 'excluded',
			reason: 'Memory changes must flow through propose_memory_change review.'
		},
		update: {
			kind: 'excluded',
			reason: 'Memory changes must flow through propose_memory_change review.'
		},
		remove: {
			kind: 'excluded',
			reason: 'Memory changes must flow through propose_memory_change review.'
		}
	},
	widgets: {
		synchronize: { kind: 'excluded', reason: 'Device mutations use the shared versioned outbox.' },
		get: { kind: 'read', tools: ['read_widget'] },
		catalog: { kind: 'read', tools: ['read_widget_catalog'] },
		list: { kind: 'read', tools: ['list_widgets'] },
		create: { kind: 'mutation', tools: ['create_widget'] },
		edit: { kind: 'mutation', tools: ['edit_widget_data', 'edit_widget_layout'] },
		archive: { kind: 'excluded', reason: WIDGET_GESTURE },
		restore: { kind: 'excluded', reason: WIDGET_GESTURE },
		delete: { kind: 'excluded', reason: WIDGET_GESTURE }
	},
	agentSettings: {
		synchronize: { kind: 'excluded', reason: 'Version-guarded device outbox submission.' },
		bootstrap: {
			kind: 'excluded',
			reason:
				'Deployment metadata for the offline app bootstrap; user overrides are synchronized separately.'
		},
		getPreferences: { kind: 'read', tools: ['get_agent_preferences'] },
		updatePreferences: {
			kind: 'excluded',
			reason:
				'The agent updates preferences with changePreferences, which also reports the values it replaced.'
		},
		listModels: { kind: 'read', tools: ['list_agent_models'] },
		resolveDefaults: {
			kind: 'excluded',
			reason:
				'The deployment fallback the composer names on screen; the agent already runs on a model resolved for it.'
		},
		changePreferences: { kind: 'mutation', tools: ['update_agent_preferences'] }
	},
	mcpConnections: {
		list: { kind: 'read', tools: ['list_mcp_connections'] },
		revoke: { kind: 'mutation', tools: ['revoke_mcp_connection'] }
	},
	signedInBrowsers: {
		list: { kind: 'excluded', reason: SIGN_IN_GESTURE },
		signOut: { kind: 'excluded', reason: SIGN_IN_GESTURE },
		signOutOthers: { kind: 'excluded', reason: SIGN_IN_GESTURE }
	},
	retrieval: {
		search: { kind: 'read', tools: ['search', 'search_note'] }
	},
	contextUsage: {
		forProject: {
			kind: 'excluded',
			reason: "The usage summary is the project page's view of the agent, not context for it."
		},
		connectionsFor: {
			kind: 'excluded',
			reason:
				'Reaches the agent as an attached context resource: a pinned connections chip puts the node and edge tables in the run context.'
		}
	},
	connectors: {
		catalog: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		list: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		get: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		connect: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		reconnect: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		completeAuthorization: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		refreshTools: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		setToolPolicy: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		disconnect: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		icon: { kind: 'excluded', reason: CONNECTOR_GESTURE },
		callTool: {
			kind: 'connector_tools',
			reason: 'Each connector tool in a run calls this operation with its own server tool name.'
		}
	},
	schedules: {
		list: { kind: 'read', tools: ['list_schedules'] },
		get: { kind: 'read', tools: ['get_schedule'] },
		listRuns: { kind: 'read', tools: ['list_schedule_runs'] },
		create: { kind: 'mutation', tools: ['create_schedule'] },
		update: { kind: 'mutation', tools: ['update_schedule'] },
		pause: { kind: 'mutation', tools: ['pause_schedule'] },
		resume: { kind: 'mutation', tools: ['resume_schedule'] },
		remove: { kind: 'mutation', tools: ['delete_schedule'] },
		setExecutionMode: {
			kind: 'excluded',
			reason:
				"Letting a schedule act without asking is the user's decision in the application (ADR 0052)."
		},
		markRunOpened: {
			kind: 'excluded',
			reason: "Opening a run's chat is the user's own gesture; the agent reading one is not."
		}
	},
	telemetry: {
		reportClientError: {
			kind: 'excluded',
			reason: "The browser reports its own failures; the agent's failures are already its feedback."
		}
	}
} as const satisfies AgentToolCoverage;

/**
 * Every tool name some controller method claims a contract for.
 *
 * `agentToolCoverage` is `as const satisfies`, so each `tools` entry keeps its
 * literals and this union is real rather than a restatement of `ToolName`.
 */
type BoundToolName = {
	[Controller in keyof typeof agentToolCoverage]: {
		[
			Method in keyof (typeof agentToolCoverage)[Controller]
		]: (typeof agentToolCoverage)[Controller][Method] extends {
			readonly tools: readonly (infer Name)[];
		}
			? Name
			: never;
	}[keyof (typeof agentToolCoverage)[Controller]];
}[keyof typeof agentToolCoverage];

/**
 * Registry and catalog name each other exactly, proved by the compiler.
 *
 * This replaced two runtime specs. A catalog name nobody bound was a tool the
 * factory could describe and never build; a bound name the catalog did not
 * carry was a tool with no description, which `toolDescription` only discovered
 * when someone constructed it. Both are now `pnpm check` failures at the
 * declaration rather than assertions in a suite that has to be run first.
 *
 * What stays runtime, and why: a union cannot see a name bound by two different
 * controller methods, and the *constructed* definition set is a function of run
 * context — `agentOnlyDefinitions` builds the selection-bound tools only when a
 * selection is present, and `McpTools` composes a different pair — so no type
 * can hold it total. `agent-tool-factory.spec.ts` covers both.
 */
type _CoverageCoversCatalog = Total<Exclude<ToolName, BoundToolName>>;
type _CoverageNamesNothingElse = Total<Exclude<BoundToolName, ToolName>>;

type Total<T extends never> = T;
