import { z } from 'zod';
export type AgentRunExecutionOutcome = 'completed' | 'awaiting_approval' | 'cancelled';
import type { PersistedSessionItem } from './session-item';
import { TOOL_DESCRIPTIONS, type AgentToolName, type ToolName } from './tool-catalog';
import {
	agentPayloadSchema,
	agentPayloadObjectSchema,
	type AgentPayload,
	type AgentPayloadObject
} from './payload';
import {
	connectorCallLabelSchema,
	connectorToolNameSchema,
	type ConnectorCallLabel,
	type ConnectorToolName
} from '$lib/models/connectors';

type Brand<T, Name extends string> = T & { readonly __brand: Name };

type UserId = Brand<string, 'UserId'>;

type ProjectId = Brand<string, 'ProjectId'>;

type NoteId = Brand<string, 'NoteId'>;

type WidgetId = Brand<string, 'WidgetId'>;

type DiagramId = Brand<string, 'DiagramId'>;

type AttachmentId = Brand<string, 'AttachmentId'>;

type ProvenanceId = Brand<string, 'ProvenanceId'>;

export type ConversationId = Brand<string, 'ConversationId'>;

export type MessageId = Brand<string, 'MessageId'>;

export type AgentRunId = Brand<string, 'AgentRunId'>;

export type AgentSessionItemId = Brand<string, 'AgentSessionItemId'>;

type DateTime = Brand<string, 'DateTime'>;

type Confidence = Brand<number, 'Confidence'>;

interface ProseMirrorDocument {
	readonly type: 'doc';
	readonly content?: readonly ProseMirrorNodeView[];
}
interface ProseMirrorNodeView {
	readonly type: string;
	readonly text?: string;
	readonly content?: readonly ProseMirrorNodeView[];
}

interface TextSelection {
	readonly noteId: NoteId;
	readonly revision: number;
	readonly from: number;
	readonly to: number;
	readonly text: string;
}

type NoteKind = 'folder' | 'note' | 'skill';

export type PipelineKind = 'extract_promises' | 'relate' | 'reference' | 'agent' | 'memory';

/** Proposal workflows that currently apply the user's auto-accept policy. */
export const PROPOSAL_AUTO_ACCEPT_PIPELINES = ['extract_promises', 'memory'] as const;

export type ToolClassification = 'read' | 'proposal' | 'mutation';

/**
 * How one controller method participates in the agent tool surface.
 *
 * The generic map is model-owned, but its controller type argument is supplied
 * at the server registry seam. That keeps controller imports out of models
 * while making every controller method an explicit decision. A method may own
 * several wire contracts because aliases such as `search` / `search_note` and
 * `save_note` / `edit_note` deliberately adapt one capability in different
 * ways.
 */
export type AgentToolContractBinding =
	| {
			readonly kind: ToolClassification;
			readonly tools: readonly ToolName[];
	  }
	| { readonly kind: 'excluded'; readonly reason: string }
	/** The operation behind every connector tool; the snapshot, not the catalog, names them. */
	| { readonly kind: 'connector_tools'; readonly reason: string };

export type AgentToolContractMap<Controllers> = {
	readonly [Controller in keyof Controllers]: {
		readonly [Method in keyof Controllers[Controller]]: AgentToolContractBinding;
	};
};

interface Project {
	readonly id: ProjectId;
	readonly userId: UserId;
	readonly name: string;
	readonly description?: string;
	readonly archivedAt?: DateTime;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

interface Note {
	readonly id: NoteId;
	readonly userId: UserId;
	readonly projectId: ProjectId;
	readonly parentId?: NoteId;
	readonly kind: NoteKind;
	readonly position: number;
	readonly title: string;
	readonly builtInKey?: string;
	readonly document: ProseMirrorDocument;
	readonly plainText: string;
	readonly currentRevision: number;
	readonly publishedRevision: number;
	readonly isPinned: boolean;
	readonly publishedAt?: DateTime;
	readonly archivedAt?: DateTime;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

/** Whether a pipeline's suggestions auto-accept or wait for review. The `reference` pipeline never auto-accepts regardless of what is stored here. */
export interface TrustPolicy {
	readonly userId: UserId;
	readonly pipeline: PipelineKind;
	readonly autoAcceptEnabled: boolean;
	readonly minimumConfidence?: Confidence;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

/** A chat thread. Its context (project or note) is fixed on the first turn and never changes afterward. */
export interface Conversation {
	readonly id: ConversationId;
	readonly userId: UserId;
	readonly kind: 'chat' | 'workflow';
	readonly contextProjectId?: ProjectId;
	readonly contextNoteId?: NoteId;
	readonly title?: string;
	readonly modelOverride?: string;
	readonly visionModelOverride?: string;
	readonly executionModeOverride?: AgentExecutionMode;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

export interface Message {
	readonly id: MessageId;
	readonly conversationId: ConversationId;
	readonly runId?: AgentRunId;
	readonly eventCursor?: string;
	readonly role: 'user' | 'assistant' | 'tool';
	readonly content: AgentPayloadObject;
	readonly model?: string;
	readonly createdAt: DateTime;
}

/**
 * One journalled message as it comes back off the database.
 *
 * `messages.content` is a `jsonb` column that was handed out under
 * `$type<AgentPayloadObject>()` with nothing checking it, and `listMessages`
 * maps every row of a conversation — the shape that took `/today` down in
 * TN-14. So the read is a union and the write type stays {@link Message}.
 *
 * The union hangs off `content` alone, because `content` is the only column
 * that can fail to read. `id`, `role`, `runId` and `eventCursor` are ordinary
 * columns and are present on both arms, so ordering, run grouping and
 * truncation are total over a stored message without narrowing first.
 *
 * An unreadable row stays in the transcript rather than being dropped: the
 * work was attempted, and a turn that silently loses a row reports doing less
 * than it did. `ChatPart` already has the `unreadable` arm that renders it.
 */
export type StoredMessage = Omit<Message, 'content'> &
	(
		| { readonly kind: 'readable'; readonly content: AgentPayloadObject }
		| { readonly kind: 'unreadable'; readonly reason: string }
	);

/** What every tool call carries, whatever became of it. */
/**
 * Which tool a call names: one of FollowThrough's own, or one on a user's
 * connector (ADR 0049), with the connector's label frozen at call time. Rows
 * written before connectors existed have no `source` and read as `catalog`.
 */
export type ToolSubject =
	| { readonly source: 'catalog'; readonly name: AgentToolName }
	| {
			readonly source: 'connector';
			readonly name: ConnectorToolName;
			readonly connector: ConnectorCallLabel;
	  };

/** A name a run can call: a catalog tool, `search_tools`, or a connector tool. */
export type RunToolName = AgentToolName | ConnectorToolName;

interface ToolActivityBase {
	/**
	 * Absent on an outcome the provider reported without an identifier that the
	 * run could not correlate either. The client settles such a row by name and
	 * recency, which it can only do if the absence survives the journal.
	 */
	readonly callId?: string;
	readonly input: AgentPayloadObject;
}

/**
 * One tool call, in the state the run left it.
 *
 * `status` is the discriminant, and the payload belongs to the arm that can
 * have it. As three independent optionals beside a status it was possible —
 * and, in `DiagramAuthoring`, actual — to write a `succeeded` row carrying a
 * `failure` and a `failed` row carrying an `output`, because nothing tied the
 * fields to the state they described. Readers then rediscovered the pairing by
 * hand, down to a `tool is ToolActivity & { failure: string }` predicate.
 *
 * `failure` is required on `failed`: a failure with nothing to say is a row
 * that reports something went wrong and refuses to say what. `output` stays
 * optional on `succeeded`, because a tool may legitimately return nothing —
 * and that is a different fact from having failed.
 *
 * `reported_failure` is the third outcome and not a variety of the other two: a
 * tool that returns its failure as a value (ADR 0035) has both a failure and the
 * detail it came from, and journalling it as `failed` threw that detail away on
 * one row in five. Both fields are required there for the same reason `failure`
 * is required on `failed` — neither is producible without the other.
 *
 * There is no `rejected` arm and no `decision` field. Nothing on this side of
 * the wire ever produced either; a rejection is a client-side state that lives
 * on `ChatToolActivity`, and `decision` was set by no writer at all while
 * `archive` faithfully persisted its `null` on every row.
 */
export type ToolActivity =
	| (ToolActivityBase & ToolSubject & { readonly status: 'running' })
	| (ToolActivityBase &
			ToolSubject & { readonly status: 'approval_required'; readonly review?: AgentReview })
	| (ToolActivityBase &
			ToolSubject & { readonly status: 'succeeded'; readonly output?: AgentPayload })
	| (ToolActivityBase &
			ToolSubject & {
				readonly status: 'reported_failure';
				readonly failure: string;
				readonly output: AgentPayload;
			})
	| (ToolActivityBase & {
			readonly name: string;
			readonly status: 'failed';
			readonly failure: string;
	  });

export type AgentExecutionMode = 'approval_required' | 'auto_accept';

export type AgentRunStatus =
	'queued' | 'running' | 'awaiting_approval' | 'cancelling' | 'completed' | 'failed' | 'cancelled';

/**
 * The chat runs that execute now: queued, running or cancelling (ADR 0053). A run parked for
 * approval executes nothing until its owner decides, so it is not counted.
 */
export interface ExecutingRunCounts {
	/** The acting account's runs. */
	readonly account: number;
	/** Every account's runs on this deployment. */
	readonly total: number;
}

/** How many chat runs may execute at once, for one account and in total (ADR 0053). */
export interface RunAdmissionLimits {
	readonly perAccount: number;
	readonly total: number;
}

/** Whether one more run may start. A refusal names the limit it met and the count that met it. */
export type RunAdmission =
	| { readonly kind: 'admitted' }
	| {
			readonly kind: 'refused';
			readonly limit: 'account' | 'total';
			readonly executing: number;
	  };

/** A run that startup recovery acts on, with the account it acts for. */
export interface OwnedRun {
	readonly owner: { readonly userId: UserId };
	readonly runId: AgentRunId;
}
export interface InterruptedRun extends OwnedRun {
	readonly status: AgentRunStatus;
}

/**
 * Which provider fulfils the agent's web searches. Declared here rather than in
 * the server's web-research module because the settings picker renders the list
 * and the stored preference is validated against it.
 */
export const webSearchEngines = [
	'auto',
	'native',
	'exa',
	'firecrawl',
	'parallel',
	'perplexity'
] as const;

export type WebSearchEngine = (typeof webSearchEngines)[number];

export interface WebResearchOptions {
	readonly engine?: WebSearchEngine;
	readonly maxResults?: number;
	readonly maxTotalResults?: number;
}

export interface WebResearchSettings {
	readonly engine: WebSearchEngine;
	readonly maxResults: number;
	readonly maxTotalResults: number;
}

/**
 * `auto`, not Exa: with OpenRouter's Exa engine attached, OpenAI reasoning models stream no
 * reasoning summary at all (GPT-6 Luna: 0 characters in 8 of 8 runs; `auto` and `native`: every
 * run). `auto` also gives each provider with a native search its own. The cost is that native
 * search returns snippets where Exa returned page content.
 */
export const CHAT_WEB_SEARCH_DEFAULTS: WebResearchSettings = {
	engine: 'auto',
	maxResults: 20,
	maxTotalResults: 40
};

export const DEFAULT_AGENT_MAX_TURNS = 20;

export const REFERENCE_WEB_SEARCH_DEFAULTS: WebResearchSettings = {
	engine: 'exa',
	maxResults: 8,
	maxTotalResults: 16
};

export interface WebResearchTool {
	readonly type: 'openrouter:web_search';
	readonly parameters: {
		readonly engine: WebSearchEngine;
		readonly max_results: number;
		readonly max_total_results: number;
	};
}

/**
 * The user's agent defaults. Every optional field is absent rather than null
 * when unset, and absent means "use the deployment default" — see the
 * `agent_preferences` table for why that distinction is load-bearing.
 */
export interface AgentPreferences {
	readonly userId: UserId;
	readonly defaultModel?: string;
	readonly defaultVisionModel?: string;
	/** Model behind inline ghost text. Never calls tools, so it need not support them. */
	readonly inlineModel?: string;
	/** Model that reads attachment images and OCRs documents. */
	readonly attachmentVisionModel?: string;
	readonly webSearchEngine?: WebSearchEngine;
	readonly webSearchMaxResults?: number;
	readonly webSearchMaxTotalResults?: number;
	/** Tool-calling turns one chat run may take before it is cut off. */
	readonly agentMaxTurns?: number;
	readonly executionMode: AgentExecutionMode;
	readonly inlineSuggestionsEnabled: boolean;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

/** Resolved settings have no database timestamps when the account uses defaults. */
export type AgentPreferenceValues = Omit<AgentPreferences, 'createdAt' | 'updatedAt'>;

/**
 * One agent tool as the settings surface sees it: its identity from the code,
 * its resolved on/off state, and which layer decided that state.
 *
 * `source` is what lets the UI distinguish "off everywhere" from "off just for
 * this project", which is the only way a per-project override can be reset.
 */
export interface ToolPreference {
	readonly name: string;
	readonly description: string;
	readonly classification: ToolClassification;
	readonly enabled: boolean;
	/** Locked tools are always enabled; turning them off would strand the agent. */
	readonly locked: boolean;
	readonly source: 'default' | 'user' | 'project';
}

/** Domain-owned review serialized for the agent checkpoint and transcript. */
export const agentReviewSchema = z
	.object({ kind: z.literal('note_change'), content: z.string() })
	.strict();
export type AgentReview = z.infer<typeof agentReviewSchema>;

/**
 * A tool call parked at an approval checkpoint, waiting for `decide`/`decideMany`.
 *
 * `toolName` is a {@link ToolName}, not a string: a park on a name no tool
 * answers can never be approved, so the value is read where it is produced —
 * `parkedCall` for a provider interruption, the repository decision reader for a
 * stored row. `search_tools` is deliberately not admitted here; it is a read
 * and never parks.
 */
export type PendingAgentDecision =
	| {
			readonly source: 'catalog';
			readonly review?: AgentReview;
			readonly callId: string;
			readonly toolName: ToolName;
			readonly arguments: AgentPayloadObject;
	  }
	/**
	 * A connector tool's call, bound to the snapshot the user approved: a resume
	 * whose tool no longer has this checksum runs nothing (ADR 0049).
	 */
	| {
			readonly source: 'connector';
			readonly callId: string;
			readonly toolName: ConnectorToolName;
			readonly connector: ConnectorCallLabel;
			readonly checksum: string;
			readonly arguments: AgentPayloadObject;
	  };

/** Context available before retrieval-backed grounding is assembled. */
export interface BaseAgentContextData {
	readonly projectId?: ProjectId;
	readonly noteId?: NoteId;
	readonly noteTitle?: string;
	readonly selections?: readonly ContextSelection[];
}

export interface AgentSkillCatalogItem {
	readonly noteId: string;
	readonly name: string;
	readonly description: string;
}

export interface AgentSkillCatalog {
	readonly items: readonly AgentSkillCatalogItem[];
	readonly truncated?: true;
}

/** Fully assembled context consumed by an executable agent run. */
export interface AgentRunContext extends BaseAgentContextData {
	readonly appContext?: ResolvedAgentAppContextV1;
	readonly userMemory?: readonly string[];
	readonly contextNotes: readonly ContextNote[];
	readonly contextResources: readonly ContextResource[];
	readonly skills: AgentSkillCatalog;
}

export type SelectionGeneration =
	{ readonly kind: 'rules' } | { readonly kind: 'model'; readonly model: string };

export const selectionGenerationSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('rules') }).strict(),
	z.object({ kind: z.literal('model'), model: z.string().min(1) }).strict()
]) satisfies z.ZodType<SelectionGeneration>;

export interface PromiseExtractionRunContext {
	readonly kind: 'promise_extraction';
	readonly generation: SelectionGeneration;
	readonly selection: TextSelection;
	readonly responsibility?: 'mine' | 'waiting_on';
}

export interface ReferenceSearchRunContext {
	readonly kind: 'reference_search';
	readonly model: string;
	readonly selection: TextSelection;
}

export interface RelatedNoteRunContext {
	readonly kind: 'related_notes';
	readonly generation: SelectionGeneration;
	readonly selection: TextSelection;
}

export type DiagramActionInput =
	| {
			readonly operation: 'generate';
			readonly selection: TextSelection;
			readonly instruction?: string;
	  }
	| {
			readonly operation: 'revise';
			readonly noteId: NoteId;
			readonly source: string;
			readonly instruction: string;
			readonly renderedPngDataUrl?: string;
	  }
	| {
			readonly operation: 'convert';
			readonly noteId: NoteId;
			readonly source: string;
			readonly instruction?: string;
	  };

export interface DiagramActionRunContext {
	readonly kind: 'diagram_action';
	readonly model: string;
	readonly input: DiagramActionInput;
	readonly prepared?: { readonly context: AgentRunContext; readonly provenanceId: ProvenanceId };
}

export type NoteActionRunContext =
	| PromiseExtractionRunContext
	| ReferenceSearchRunContext
	| RelatedNoteRunContext
	| DiagramActionRunContext;

export interface NoteActionRequest {
	readonly requestId: string;
	readonly context: NoteActionRunContext;
}

export type NoteActionIntent =
	| Omit<PromiseExtractionRunContext, 'generation'>
	| Omit<ReferenceSearchRunContext, 'model'>
	| Omit<RelatedNoteRunContext, 'generation'>
	| Pick<DiagramActionRunContext, 'kind' | 'input'>;

export interface NoteActionIdentity {
	readonly requestId: string;
	readonly context: NoteActionIntent;
}

export type WorkflowRunContext =
	| NoteActionRunContext
	| { readonly kind: 'note_action'; readonly action: NoteActionKind; readonly noteId: NoteId }
	| {
			readonly kind: 'diagram';
			readonly state: 'unprepared';
			readonly operation: 'generate' | 'revise' | 'convert';
			readonly noteId?: NoteId;
	  }
	| {
			readonly kind: 'diagram';
			readonly state: 'prepared';
			readonly context: AgentRunContext;
			readonly conversationId: ConversationId;
			readonly effectiveModel: string;
			readonly executionMode: 'auto_accept';
			readonly provenanceId: ProvenanceId;
			readonly diagramOperation: 'generate' | 'revise' | 'convert';
	  };

/**
 * A durable run. `serializedState` is what lets an `awaiting_approval` run survive a
 * process restart, and `inputSnapshot` freezes the preferences a retry replays under,
 * not whatever the user's settings have since become.
 */
interface AgentRunBase {
	readonly id: AgentRunId;
	readonly userId: UserId;
	readonly conversationId: ConversationId;
	readonly model: string;
	readonly executionMode: AgentExecutionMode;
	readonly status: AgentRunStatus;
	readonly requestId: string;
	readonly cancelRequestedAt?: DateTime;
	readonly startedAt?: DateTime;
	readonly finishedAt?: DateTime;
	readonly provenanceId?: ProvenanceId;
	readonly serializedState?: string;
	/**
	 * W3C traceparent of the span the next turn of this run follows. Seeded at
	 * submit or retry with the requesting operation's span, and replaced with the
	 * turn's own span whenever the run parks for approval. Every turn is the root
	 * of its own trace; it records this span as a link, never as its parent. A run
	 * parked before turns became roots holds its submission's span here, which the
	 * resumed turn links to in the same way.
	 */
	readonly traceparent?: string;
	readonly pendingDecisions: readonly PendingAgentDecision[];
	readonly failure?: string;
	readonly providerErrorCode?: string;
	readonly retryOfRunId?: AgentRunId;
	readonly definitionVersion?: number;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
}

export interface UnpreparedAgentRun extends AgentRunBase {
	readonly kind: 'agent';
	readonly inputSnapshot: RunAgentInput;
	readonly contextSnapshot?: never;
}

export interface PreparedAgentRun extends AgentRunBase {
	readonly kind: 'agent';
	readonly inputSnapshot: RunAgentInput;
	readonly contextSnapshot: AgentRunContext;
}

export type ResolvedAgentRun = UnpreparedAgentRun | PreparedAgentRun;

export interface WorkflowAgentRun extends AgentRunBase {
	readonly kind: 'workflow';
	readonly inputSnapshot?: never;
	readonly contextSnapshot: WorkflowRunContext;
}

export type AgentRun = ResolvedAgentRun | WorkflowAgentRun;
export interface RunClaimWrite {
	readonly expected: 'queued';
	readonly status: 'running';
	readonly startedAt: DateTime;
	readonly updatedAt: DateTime;
}

/**
 * The kind of process that executes a run (ADR 0052). A process settles only its own kind's
 * interrupted runs when it starts, so a restart of one never fails a run the other is executing.
 */
export type RunExecutor = 'web' | 'worker';

/** A chat run's claim also names the process that claimed it. */
export interface AgentRunClaimWrite extends RunClaimWrite {
	readonly executor: RunExecutor;
}

export interface AgentCheckpointWrite {
	readonly expected: 'running';
	readonly status: 'awaiting_approval';
	readonly serializedState: string;
	readonly pendingDecisions: readonly PendingAgentDecision[];
	readonly traceparent: string | null;
	readonly updatedAt: DateTime;
}

export interface AgentProvenanceWrite {
	readonly provenanceId: ProvenanceId;
	readonly updatedAt: DateTime;
}
export interface AgentContextWrite {
	readonly contextSnapshot: AgentRunContext;
	readonly updatedAt: DateTime;
}

export type WorkflowSettlementWrite = {
	readonly finishedAt: DateTime;
	readonly updatedAt: DateTime;
	readonly pendingDecisions: readonly [];
} & (
	| { readonly status: 'completed'; readonly serializedState: null }
	| { readonly status: 'failed'; readonly failure: string }
);

export interface WorkflowContextWrite {
	readonly contextSnapshot: WorkflowRunContext;
	readonly updatedAt: DateTime;
}

export interface RunApprovalWrite {
	readonly status: 'queued';
	readonly updatedAt: DateTime;
}

/** Resolved cancellation fields. An immediate cancellation also fixes its completion time. */
export type RunCancellationWrite = {
	readonly cancelRequestedAt: DateTime;
	readonly updatedAt: DateTime;
} & (
	| { readonly status: 'cancelled'; readonly finishedAt: DateTime }
	| { readonly status: 'cancelling' }
);

export interface AgentRunReceipt {
	readonly runId: AgentRunId;
	readonly conversationId: ConversationId;
	readonly status: AgentRunStatus;
	readonly latestCursor: string;
}

/** A run plus its pending decisions and event cursor, the shape both the submit receipt and a resumed poll return. */
export interface AgentRunSnapshot {
	readonly run: AgentRun;
	readonly latestCursor: string;
	readonly pendingDecisions: readonly PendingAgentDecision[];
}

export interface AgentSessionItem {
	readonly id: AgentSessionItemId;
	readonly conversationId: ConversationId;
	readonly position: number;
	readonly item: PersistedSessionItem;
	readonly createdAt: DateTime;
}

export interface AgentModel {
	readonly id: string;
	readonly name: string;
	readonly provider: string;
	readonly contextLength?: number;
	readonly supportsTools: boolean;
	readonly supportsVision: boolean;
	readonly recommended: boolean;
	readonly capabilities: readonly string[];
}

/**
 * One explicitly attached context note as assembled for a run. At or under the
 * token limit the full content rides inside the user message; a larger note
 * carries no content and the prompt points the model at search_note instead.
 */
export interface ContextNote {
	readonly noteId: NoteId;
	readonly title: string;
	readonly content?: string;
	readonly tokenCount: number;
}

/**
 * One pinned passage as assembled for a run: the selection itself, plus the title of the
 * note it came from when that note is already loaded for this run. The title is optional
 * because resolving one per passage would cost a read apiece to name something the model can
 * ask for with get_note.
 */
export interface ContextSelection extends TextSelection {
	readonly title?: string;
}

/**
 * A widget, diagram, file or project connection map the user attached to a message: by `@`
 * mention, because it was open in the focused pane, or pinned by an "ask the agent" action.
 * Notes keep their own `contextNoteIds`; these are the resources that are not notes.
 */
export type ContextResourceRef =
	| { readonly kind: 'widget'; readonly id: WidgetId }
	| { readonly kind: 'diagram'; readonly id: DiagramId }
	| { readonly kind: 'attachment'; readonly id: AttachmentId }
	| { readonly kind: 'connections'; readonly id: ProjectId };

/**
 * The text of one attached resource as it reaches the model. At or under the context token
 * limit it rides inline; above it the model is told where to read it instead.
 */
export type ContextResourceText =
	| { readonly inclusion: 'inline'; readonly text: string; readonly tokenCount: number }
	| { readonly inclusion: 'too_large'; readonly tokenCount: number };

/** An attachment's processing state, reported when it has no extracted text to show. */
export type UnextractedAttachmentStatus =
	'queued' | 'processing' | 'ready' | 'partial' | 'unsupported' | 'failed';

/**
 * One attached resource as assembled for a run. `filePath` is the resource's path in the agent
 * file namespace (ADR 0035); a widget has none, so the model reads it with read_widget. An
 * attachment whose text was never extracted has no file and says why.
 */
export type ContextResource =
	| {
			readonly kind: 'widget';
			readonly widgetId: WidgetId;
			readonly title: string;
			readonly text: ContextResourceText;
	  }
	| {
			readonly kind: 'diagram';
			readonly diagramId: DiagramId;
			readonly diagramKind: 'mermaid' | 'drawio';
			readonly title: string;
			readonly filePath: string;
			readonly text: ContextResourceText;
	  }
	| {
			readonly kind: 'attachment';
			readonly attachmentId: AttachmentId;
			readonly name: string;
			readonly content:
				| {
						readonly kind: 'extracted';
						readonly filePath: string;
						readonly text: ContextResourceText;
				  }
				| {
						readonly kind: 'not_extracted';
						readonly processingStatus: UnextractedAttachmentStatus;
				  };
	  }
	| {
			readonly kind: 'connections';
			readonly projectId: ProjectId;
			readonly projectName: string;
			readonly text: ContextResourceText;
	  };

/** Image input resolved by the controller before provider execution. */
export type AgentRunImages =
	| { readonly kind: 'none' }
	| { readonly kind: 'native'; readonly images: readonly ConversationImageInput[] }
	| {
			readonly kind: 'describe';
			readonly images: readonly ConversationImageInput[];
			readonly model: string;
	  };

/**
 * The schedule a run was started for (ADR 0052). Nobody is present at such a run, and its time
 * zone is the only clock it has: no browser reported one.
 */
export interface ScheduledRunOrigin {
	readonly scheduleId: Brand<string, 'ScheduleId'>;
	readonly title: string;
	/** The occurrence this run answers. */
	readonly scheduledFor: DateTime;
	readonly timeZone: string;
}

export interface StagedAgentRunInput {
	readonly requestId?: string;
	/** Present when a schedule started the run, absent when a person sent the message. */
	readonly schedule?: ScheduledRunOrigin;
	readonly conversationId?: ConversationId;
	readonly projectId?: ProjectId;
	readonly noteId?: NoteId;
	/**
	 * The first of `selections`, and only ever that. It is kept as its own field because the
	 * selection-bound tools are offered to the model on the strength of a run having one.
	 */
	readonly selection?: TextSelection;
	/** Every passage the user pinned to this message, in the order they pinned them. */
	readonly selections?: readonly TextSelection[];
	readonly contextNoteIds?: readonly NoteId[];
	readonly contextResources?: readonly ContextResourceRef[];
	readonly requestedSkillNames?: readonly string[];
	readonly requestedSkillNoteIds?: readonly NoteId[];
	readonly modelOverride?: string | null;
	readonly visionModelOverride?: string | null;
	readonly executionModeOverride?: AgentExecutionMode | null; /**
	 * Limits resolved from the user's preferences when the run was staged, not
	 * chosen per message. They travel on the request because the services that
	 * honour them are constructed once for the process and never see an actor.
	 */
	readonly maxTurns?: number;
	readonly webSearch?: {
		readonly engine?: WebSearchEngine;
		readonly maxResults?: number;
		readonly maxTotalResults?: number;
	};
	readonly prompt: string;
	readonly images?: readonly ConversationImageInput[];
	/**
	 * Images the model should see that the user did not attach.
	 *
	 * A render of what the agent just drew belongs here rather than in `images`:
	 * the transcript shows what was said, and a picture nobody attached appearing
	 * in someone's own message is a lie about who sent it.
	 */
	readonly contextImages?: readonly ConversationImageInput[];
	readonly appContext?: AppContextSnapshotV1;
	/**
	 * Scope the request was staged with, kept only when the live snapshot
	 * overrode it. The snapshot still wins; this is carried so the agent can be
	 * told what the user was pointing at when they asked.
	 */
	readonly requestedScope?: {
		readonly projectId?: ProjectId;
		readonly noteId?: NoteId;
	};
}

/** A frozen run after its conversation has been resolved. */
export type RunAgentInput = Omit<StagedAgentRunInput, 'conversationId'> & {
	readonly conversationId: ConversationId;
};

export interface ConversationImageInput {
	readonly id: string;
	readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
	readonly dataUrl: string;
	readonly name: string;
}

/**
 * One request for proactive ghost text at the caret. The window around the
 * caret is plain text: the editor serialises the document, so the model never
 * sees ProseMirror JSON on this path.
 */
export interface InlineSuggestionRequest {
	readonly requestId: string;
	readonly noteId: NoteId;
	/** Authoritative project scope, populated by the server controller. */
	readonly projectId?: ProjectId;
	readonly revision: number;
	readonly blockType: string;
	readonly headingPath: readonly string[];
	readonly currentSection: string;
	readonly prefix: string;
	readonly suffix: string;
	readonly heading?: string;
	/**
	 * Whether the section's stored grounding may serve this request. A caret
	 * rest reuses it; an explicit ask from the writer rebuilds it.
	 */
	readonly grounding: 'reuse' | 'rebuild';
}

export interface InlineCompletionPassage {
	readonly sourceTitle: string;
	readonly sourceType: 'note' | 'attachment' | 'diagram' | 'widget' | 'project-memory';
	readonly sectionPath?: string;
	readonly content: string;
}

/**
 * What the inline model answers with: text for the caret, and the characters
 * on either side of the caret that the text replaces. Both anchors empty is a
 * plain continuation. Parsed from the provider's JSON by the completion service.
 */
export interface InlineEditProposal {
	readonly replaceBefore: string;
	readonly replaceAfter: string;
	readonly text: string;
}

export const inlineEditProposalSchema = z
	.object({ replaceBefore: z.string(), replaceAfter: z.string(), text: z.string() })
	.strict() satisfies z.ZodType<InlineEditProposal>;

/**
 * What a suggestion asks the editor to do. An insert appends at the caret. A
 * replace swaps the anchored characters before and after the caret for the
 * text; the server has verified the anchors against the request's window.
 */
export type InlineEdit =
	| { readonly kind: 'insert'; readonly text: string }
	| {
			readonly kind: 'replace';
			readonly replaceBefore: string;
			readonly replaceAfter: string;
			readonly text: string;
	  };

export const inlineEditSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('insert'), text: z.string().min(1) }).strict(),
	z
		.object({
			kind: z.literal('replace'),
			replaceBefore: z.string(),
			replaceAfter: z.string(),
			text: z.string()
		})
		.strict()
]) satisfies z.ZodType<InlineEdit>;

export const inlineCompletionPassageSchema = z
	.object({
		sourceTitle: z.string(),
		sourceType: z.enum(['note', 'attachment', 'diagram', 'widget', 'project-memory']),
		sectionPath: z.string().optional(),
		content: z.string()
	})
	.strict() satisfies z.ZodType<InlineCompletionPassage>;

/**
 * The grounding one caret rest retrieved for a section of a note, stamped with
 * fingerprints of the corpus it was retrieved from, so a later rest in the
 * section can tell whether that corpus has changed since.
 */
export interface InlineGroundingSnapshot {
	readonly projectPassages: readonly InlineCompletionPassage[];
	readonly userMemory: readonly string[];
	readonly knowledgeMarker: string;
	readonly memoryMarker: string;
}

export const inlineGroundingSnapshotSchema = z
	.object({
		projectPassages: z.array(inlineCompletionPassageSchema),
		userMemory: z.array(z.string()),
		knowledgeMarker: z.string(),
		memoryMarker: z.string()
	})
	.strict() satisfies z.ZodType<InlineGroundingSnapshot>;

/** Raw workspace context assembled deterministically for one caret completion. */
export interface InlineCompletionContext {
	readonly noteTitle: string;
	readonly noteText: string;
	readonly userMemory: readonly string[];
	readonly projectPassages: readonly InlineCompletionPassage[];
}

/** Where a suggestion's passages and memory came from: fresh retrieval, or the section's stored grounding. */
export type InlineGroundingSource = 'retrieval' | 'snapshot';

export interface InlineSuggestionGrounding {
	readonly currentNote: true;
	readonly userMemoryCount: number;
	readonly projectPassageCount: number;
	readonly source: InlineGroundingSource;
}

export type InlineSuggestionDecline =
	| 'ineligible'
	| 'empty_model'
	/** The model's answer was not the JSON edit it was asked for. */
	| 'unparseable_model'
	/** The model named anchors that are not the characters around the caret. */
	| 'unanchored_edit';

export type InlineSuggestion =
	| {
			readonly outcome: 'suggested';
			readonly edit: InlineEdit;
			readonly grounding: InlineSuggestionGrounding;
	  }
	| { readonly outcome: 'no_suggestion'; readonly reason: InlineSuggestionDecline }
	| { readonly outcome: 'rate_limited'; readonly retryAfterMs: number };

export const inlineSuggestionSchema = z.discriminatedUnion('outcome', [
	z
		.object({
			outcome: z.literal('suggested'),
			edit: inlineEditSchema,
			grounding: z
				.object({
					currentNote: z.literal(true),
					userMemoryCount: z.number().int().nonnegative(),
					projectPassageCount: z.number().int().nonnegative(),
					source: z.enum(['retrieval', 'snapshot'])
				})
				.strict()
		})
		.strict(),
	z
		.object({
			outcome: z.literal('no_suggestion'),
			reason: z.enum(['ineligible', 'empty_model', 'unparseable_model', 'unanchored_edit'])
		})
		.strict(),
	z
		.object({
			outcome: z.literal('rate_limited'),
			retryAfterMs: z.number().int().nonnegative()
		})
		.strict()
]) satisfies z.ZodType<InlineSuggestion>;

export interface SubmitAgentRunInput {
	readonly requestId: string;
	readonly conversationId?: ConversationId;
	readonly input: string;
	readonly images?: readonly ConversationImageInput[];
	/**
	 * Images the model should see that the user did not attach.
	 *
	 * A render of what the agent just drew belongs here rather than in `images`:
	 * the transcript shows what was said, and a picture nobody attached appearing
	 * in someone's own message is a lie about who sent it.
	 */
	readonly contextImages?: readonly ConversationImageInput[];
	readonly model?: string | null;
	readonly visionModel?: string | null;
	readonly mode?: AgentExecutionMode | null;
	readonly projectId?: ProjectId;
	readonly noteId?: NoteId;
	/** The first of `selections`; see the note on `RunAgentInput`. */
	readonly selection?: TextSelection;
	readonly selections?: readonly TextSelection[];
	readonly contextNoteIds?: readonly NoteId[];
	readonly contextResources?: readonly ContextResourceRef[];
	readonly requestedSkillNames?: readonly string[];
	readonly requestedSkillNoteIds?: readonly NoteId[];
	readonly appContext?: AppContextSnapshotV1;
	/**
	 * One-based position of the user message this submission replaces, counted
	 * among user messages only. Set when a question is edited or asked again: the
	 * conversation is rewound to just before that turn before the new run starts.
	 * Control flag, not part of the frozen input — a retry of the resulting run
	 * must not rewind a second time.
	 */
	readonly retryUserOrdinal?: number;
}

/** The selection-driven note actions that run as their own cancellable workflow run. */
export type NoteActionKind = 'promises' | 'relate' | 'reference' | 'diagram' | 'revise' | 'convert';

export type AgentEvent =
	| {
			readonly type: 'run_queued';
			readonly runId: AgentRunId;
			readonly attempt: number;
			readonly reason: 'submitted' | 'retry' | 'resumed';
	  }
	| { readonly type: 'run_started'; readonly runId: AgentRunId; readonly attempt: number }
	| { readonly type: 'text_delta'; readonly text: string }
	| { readonly type: 'reasoning_delta'; readonly text: string }
	| ({
			readonly type: 'tool_started';
			readonly callId: string;
			readonly arguments: AgentPayloadObject;
	  } & ToolSubject)
	/**
	 * The three tool outcomes. `callId` is optional on all of them and absent when
	 * the provider reported the outcome without an identifier and the run could
	 * not correlate one either — several calls were in flight, or none was. The
	 * client settles such a row by name and recency (`matchToolActivity`), which
	 * it can only do if the server says the id is missing rather than spelling
	 * it `''`.
	 *
	 * The call ran and returned. `output` is absent only when the tool returned
	 * nothing at all — `ProviderToolOutput`'s `none` kind — which is a normal
	 * outcome for a mutation whose receipt is the mutation.
	 *
	 * The value is already read into the wire type by the factory before the call
	 * left it. It was `unknown`, so the journal, the replay and every client
	 * surface narrowed the same JSON again for itself.
	 */
	| ({
			readonly type: 'tool_succeeded';
			readonly callId?: string;
			readonly output?: AgentPayload;
	  } & ToolSubject)
	/**
	 * The call ran, returned, and the value it returned says it failed.
	 *
	 * `edit_note` is why this exists: a thrown error is stringified to a bare
	 * message and strips the occurrence counts and nearest matches the model needs
	 * to correct itself, so the failure comes back as a value instead (ADR 0035).
	 * Both fields are required because the failure is *read out of* the output —
	 * neither can be present without the other, and the pair used to be two
	 * optionals on one arm, which made `{ failure }` with no detail sayable and
	 * made both consumers drop the detail on the floor. 30 of the 147 stored
	 * `tool_completed` rows are this case.
	 */
	| ({
			readonly type: 'tool_reported_failure';
			readonly callId?: string;
			readonly failure: string;
			readonly output: AgentPayload;
	  } & ToolSubject)
	/** The call did not produce a usable result: it threw, or its result was unreadable. */
	| {
			readonly type: 'tool_failed';
			readonly callId?: string;
			readonly name: string;
			readonly failure: string;
	  }
	| ({
			readonly type: 'approval_required';
			readonly review?: AgentReview;
			readonly runId: AgentRunId;
			readonly callId: string;
			readonly arguments: AgentPayloadObject;
	  } & ToolSubject)
	/**
	 * The whole outcome of a note action, carried in the event log so a client
	 * that reconnects after a refresh finishes the action from the replay alone.
	 * Suggestion-backed actions could be re-read from their tables, but a Mermaid
	 * revision is only ever a value in flight — this is what makes it resumable.
	 */
	| {
			readonly type: 'workflow_result';
			readonly action: NoteActionKind;
			readonly result: AgentPayload;
	  }
	| {
			readonly type: 'failed';
			readonly runId?: AgentRunId;
			readonly code: string;
			readonly message: string;
			readonly retryable: boolean;
	  }
	| { readonly type: 'cancelled'; readonly runId: AgentRunId; readonly message: string }
	| {
			readonly type: 'completed';
			readonly conversationId: ConversationId;
			readonly runId?: AgentRunId;
			readonly model?: string;
	  }
	| { readonly type: 'resources_stale'; readonly resources: readonly string[] };

/**
 * A run event as persisted and replayed. It carries the domain union directly:
 * the record was once a second, private copy of `AgentEvent` in a sibling file
 * that could not import this barrel — an outdated declaration that spread
 * `Readonly<Record<string, unknown>>` arguments and an `any` suggestion across
 * every replay, diverging from the type the repository wrote and the client
 * parsed.
 */
/**
 * A contiguous run of one kind of output, with the cursor it began at.
 *
 * A turn is not "some tools, then a paragraph": the agent thinks, acts, speaks, acts again.
 * Reconstructing it as one string threw that order away, so a reopened conversation showed
 * every tool call before everything the agent said, and its reasoning not at all. Segments
 * keep the shape of what happened, and the cursor is what lets the persisted messages be put
 * back in the order the events arrived.
 */
export interface OutputSegment {
	readonly kind: 'text' | 'reasoning';
	readonly text: string;
	readonly cursor: string;
}

interface AgentRunEventIdentity {
	readonly cursor: string;
	readonly runId: AgentRunId;
	readonly attempt: number;
	readonly createdAt: Date;
}

export interface AgentRunEventRecord extends AgentRunEventIdentity {
	readonly event: AgentEvent;
}

/**
 * A replayed row before anyone has decided what to do about an unreadable one.
 *
 * The identity survives either way, because the cursor is what a warning has to
 * name and what a client has to advance past.
 */
export type StoredAgentRunEventRecord =
	| ({ readonly kind: 'readable' } & AgentRunEventRecord)
	| (AgentRunEventIdentity & { readonly kind: 'unreadable'; readonly reason: string });

/**
 * A frame with an invalid identity cannot provide a trusted resume point.
 * Unknown event payloads retain their valid identity as unreadable records.
 */
export type ReadAgentRunEventRecord =
	StoredAgentRunEventRecord | { readonly kind: 'invalid'; readonly reason: string };

/**
 * A stored event row, read.
 *
 * A read-boundary union rather than a sixth `unrecognised` arm on `AgentEvent`,
 * for the reason `StoredSuggestion` is one: `AgentEvent` is the *write* type as
 * well, and an arm nothing can produce is a state a producer could nonetheless
 * say. The replay retains the row identity so consumers can report the missing
 * activity and advance their checkpoints.
 */
export type StoredAgentEvent =
	| { readonly kind: 'readable'; readonly event: AgentEvent }
	| { readonly kind: 'unreadable'; readonly reason: string };

const eventPayloadSchema = agentPayloadSchema;
const eventPayloadObjectSchema = agentPayloadObjectSchema;

const runIdSchema = z.string().transform((value) => value as AgentRunId);

/** A catalog tool name. `search_tools` is not one; see {@link agentToolNameSchema}. */
export const toolNameSchema = z.enum(TOOL_DESCRIPTIONS.map((entry) => entry.name));

/**
 * Every name the agent surface can produce, catalog or not.
 *
 * Stored events and journalled tool rows are parsed with this rather than
 * `z.string()`: across the 2554 run events and 129 tool messages in
 * `tests/corpus/`, the only name outside the catalog is `search_tools`, which
 * `AgentTools.agentTools()` assembles rather than defines.
 */
export const agentToolNameSchema = z.union([
	toolNameSchema,
	z.literal('search_tools'),
	z.literal('submit_mermaid_diagram'),
	z.literal('submit_drawio_diagram')
]);

export const pendingDecisionIdentitySchema = z.object({ callId: z.string() });

export type StoredPendingDecisions =
	| {
			readonly kind: 'readable';
			readonly decisions: readonly PendingAgentDecision[];
			readonly dropped: readonly string[];
	  }
	| {
			readonly kind: 'corrupt';
			readonly reason: string;
			readonly decisions: readonly [];
			readonly dropped: readonly [];
	  };

/** A row written before connectors existed has no `source`; it names a catalog tool. */
const catalogSource = z
	.literal('catalog')
	.optional()
	.transform((): 'catalog' => 'catalog');

/**
 * A connector row journalled before calls carried their label names its
 * connector by the slug in the tool name, and never as a catalog vendor: the
 * slug alone cannot say whether a vendor's mark belongs to it (ADR 0051).
 */
const legacyLabelSchema = connectorToolNameSchema.transform((name): ConnectorCallLabel => ({
	kind: 'custom',
	title: name.slice(0, name.indexOf('__'))
}));

export const pendingAgentDecisionSchema = z.discriminatedUnion('source', [
	z
		.object({
			source: catalogSource,
			callId: z.string().min(1),
			review: agentReviewSchema.optional(),
			toolName: toolNameSchema,
			arguments: eventPayloadObjectSchema
		})
		.strict(),
	z
		.object({
			source: z.literal('connector'),
			callId: z.string().min(1),
			toolName: connectorToolNameSchema,
			connector: connectorCallLabelSchema.optional(),
			checksum: z.string().min(1),
			arguments: eventPayloadObjectSchema
		})
		.strict()
		.transform(({ connector, ...decision }) => ({
			...decision,
			connector: connector ?? legacyLabelSchema.parse(decision.toolName)
		}))
]) satisfies z.ZodType<PendingAgentDecision>;

/**
 * The subject of a journalled tool row. A row written before connectors existed
 * has no `source` and names a catalog tool.
 */
export const toolSubjectSchema: z.ZodType<ToolSubject> = z.discriminatedUnion('source', [
	z.object({ source: catalogSource, name: agentToolNameSchema }),
	z
		.object({
			source: z.literal('connector'),
			name: connectorToolNameSchema,
			connector: connectorCallLabelSchema.optional()
		})
		.transform(({ connector, ...subject }) => ({
			...subject,
			connector: connector ?? legacyLabelSchema.parse(subject.name)
		}))
]);

/** One tool event shape for each source, so the name is a catalog name or a connector name. */
const subjectArms = <Shape extends z.core.$ZodLooseShape>(shape: Shape) =>
	z.discriminatedUnion('source', [
		z.object({ ...shape, source: catalogSource, name: agentToolNameSchema }),
		z.object({
			...shape,
			source: z.literal('connector'),
			name: connectorToolNameSchema,
			// Absent on rows journalled before calls carried a label; `labelled` settles it.
			connector: connectorCallLabelSchema.optional()
		})
	]);

const toolOutcomeSchemas = [
	subjectArms({
		type: z.literal('tool_succeeded'),
		callId: z.string().optional(),
		output: eventPayloadSchema.optional()
	}),
	subjectArms({
		type: z.literal('tool_reported_failure'),
		callId: z.string().optional(),
		failure: z.string(),
		output: eventPayloadSchema
	}),
	z.object({
		type: z.literal('tool_failed'),
		callId: z.string().optional(),
		name: z.string(),
		failure: z.string()
	})
] as const;

const eventArms = z.discriminatedUnion('type', [
	z.object({
		type: z.literal('run_queued'),
		runId: runIdSchema,
		attempt: z.number().int(),
		reason: z.enum(['submitted', 'retry', 'resumed'])
	}),
	z.object({ type: z.literal('run_started'), runId: runIdSchema, attempt: z.number().int() }),
	z.object({ type: z.literal('text_delta'), text: z.string() }),
	z.object({ type: z.literal('reasoning_delta'), text: z.string() }),
	subjectArms({
		type: z.literal('tool_started'),
		callId: z.string(),
		arguments: eventPayloadObjectSchema
	}),
	...toolOutcomeSchemas,
	subjectArms({
		type: z.literal('approval_required'),
		review: agentReviewSchema.optional(),
		runId: runIdSchema,
		callId: z.string(),
		arguments: eventPayloadObjectSchema
	}),
	z.object({
		type: z.literal('workflow_result'),
		action: z.enum(['promises', 'relate', 'reference', 'diagram', 'revise', 'convert']),
		result: eventPayloadSchema
	}),
	z.object({
		type: z.literal('failed'),
		runId: runIdSchema.optional(),
		code: z.string(),
		message: z.string(),
		retryable: z.boolean()
	}),
	z.object({ type: z.literal('cancelled'), runId: runIdSchema, message: z.string() }),
	z.object({
		type: z.literal('completed'),
		conversationId: z.string().transform((value) => value as ConversationId),
		runId: runIdSchema.optional(),
		model: z.string().optional()
	}),
	z.object({ type: z.literal('resources_stale'), resources: z.array(z.string()) })
]);

/** A connector event journalled before calls carried a label takes its slug's custom label. */
export const agentEventSchema = eventArms.transform((event): AgentEvent =>
	!('source' in event) || event.source !== 'connector'
		? event
		: { ...event, connector: event.connector ?? legacyLabelSchema.parse(event.name) }
) satisfies z.ZodType<AgentEvent>;

/** The three events that settle a call, for readers that treat them alike. */
export type ToolOutcomeEvent = Extract<
	AgentEvent,
	{ readonly type: 'tool_succeeded' | 'tool_reported_failure' | 'tool_failed' }
>;

export const agentRunCursorSchema = z.string().regex(/^\d+$/);

export interface NoteActionContext {
	readonly source?: string;
	readonly insertAt?: number;
}

export interface StoredNoteActionRun {
	readonly runId: AgentRunId;
	readonly action: NoteActionKind;
	readonly noteId: NoteId;
	readonly cursor: string;
	readonly context: NoteActionContext;
}

export const storedNoteActionRunSchema = z
	.object({
		runId: z
			.string()
			.min(1)
			.transform((value) => value as AgentRunId),
		action: z.enum(['promises', 'relate', 'reference', 'diagram', 'revise', 'convert']),
		noteId: z
			.string()
			.min(1)
			.transform((value) => value as NoteId),
		cursor: agentRunCursorSchema,
		context: z
			.object({ source: z.string().optional(), insertAt: z.number().int().optional() })
			.strict()
	})
	.strict() satisfies z.ZodType<StoredNoteActionRun>;

export const agentRunEventIdentitySchema = z.object({
	cursor: agentRunCursorSchema,
	runId: runIdSchema,
	attempt: z.number().int(),
	createdAt: z.iso.datetime().transform((value) => new Date(value))
});

export const agentRunEventFrameSchema = z.union([
	agentRunEventIdentitySchema.extend({
		kind: z.literal('readable').default('readable'),
		event: agentEventSchema
	}),
	agentRunEventIdentitySchema.extend({
		kind: z.literal('unreadable'),
		reason: z.string().min(1)
	})
]);

/**
 * What the provider streamed, as this application acts on it.
 *
 * The runner's events used to be read through a structural stand-in: a
 * `type: string` discriminant, an item whose only method was `toJSON(): unknown`,
 * nine `unknown` fields behind a schema of nine `z.json()` calls, and a
 * cast-probe onto `Record<string, unknown>` to reach reasoning text. None of it
 * checked anything.
 *
 * The call id was the expensive part. It was resolved as
 * `String(item?.callId ?? raw.callId ?? raw.call_id ?? raw.id ?? '')`, so a
 * provider that omitted the id and a provider that sent a number both reached
 * the approval matcher as a string — one as `''`, the other as `'[object
 * Object]'` — and the resume at an approval checkpoint decides which parked call
 * a user's decision applies to by comparing exactly that value. Two calls
 * missing an id compared equal.
 *
 * This union is the decision about what a stream event is. It is parsed once, at
 * the top of the run loop, and every mapper below it receives a total value.
 * `ignored` is an arm rather than `undefined` for the reason
 * {@link UnrecognisedSessionItem} is one: the SDK version is not pinned, and a
 * reader must not be able to mistake "there is nothing to do here" for "this
 * parsed".
 */
export type ProviderStreamEvent =
	| { readonly type: 'tool_called'; readonly call: ProviderToolCall }
	| { readonly type: 'tool_output'; readonly call: ProviderToolCall }
	/** One completed reasoning item, which providers that stream no deltas send instead. */
	| { readonly type: 'reasoning_item'; readonly text: string }
	| { readonly type: 'reasoning_delta'; readonly text: string }
	| { readonly type: 'text_delta'; readonly text: string }
	| { readonly type: 'ignored' };

/**
 * A tool's return value: absent, readable, or unreadable.
 *
 * Three arms rather than an optional payload because they are three different
 * facts, and "the tool returned nothing" reported when "the tool returned
 * something nobody here can read" happened is the case ADR 0015 exists for. The
 * mapper is the caller that knows what to do with each, so the disjunction stops
 * here rather than being resolved into a default.
 */
export type ProviderToolOutput =
	| { readonly kind: 'none' }
	| { readonly kind: 'value'; readonly value: AgentPayload }
	| { readonly kind: 'corrupt'; readonly message: string };

/**
 * A call's arguments: readable, or not.
 *
 * Unreadable is an arm rather than a throw. The Agents SDK answers malformed
 * arguments itself — it returns a correction to the model and the run goes on —
 * so the observer must record that call, not end the turn over it.
 */
export type ProviderToolArguments =
	| { readonly kind: 'value'; readonly value: AgentPayloadObject }
	| { readonly kind: 'corrupt'; readonly message: string };

/** One tool call as the provider described it, with the three id spellings resolved. */
export interface ProviderToolCall {
	/**
	 * Absent when the provider reported the call without one, which happens on
	 * outputs. Never `''`: the caller decides what to do about a call it cannot
	 * name, and it cannot decide that if absence is spelled as a value.
	 */
	readonly callId: string | undefined;
	readonly name: string;
	readonly arguments: ProviderToolArguments;
	readonly output: ProviderToolOutput;
}

/**
 * The value a tool returned, taken out of the item without validation so
 * {@link agentPayloadResultSchema} can classify it.
 *
 * A `z.record`-shaped JSON schema accepts a `Date` — which has no enumerable
 * keys — and parses it to `{}`. That is the silent wrong answer `payload.ts` is
 * hand-written to avoid, and it would land on the one input a type cannot warn
 * about, so the value has to reach that reader untouched.
 */
const providerOutputValue = z.custom<unknown>(() => true);

const providerTextPartSchema = z.object({ text: z.string() });

/**
 * `callId`, then `call_id`, then `id`. Each is a string or it is not there:
 * a number or an object in that position is an id this code cannot use, and
 * coercing it produced `'[object Object]'`, which matches nothing and says so
 * nowhere.
 */
const providerCallIdentity = {
	callId: z.string().optional(),
	call_id: z.string().optional(),
	id: z.string().optional()
};

const providerRawItemSchema = z.object({
	name: z.string().optional(),
	arguments: z.string().optional(),
	output: providerOutputValue.optional(),
	rawContent: z.array(providerTextPartSchema).optional(),
	content: z.array(providerTextPartSchema).optional(),
	summary: z.array(providerTextPartSchema).optional(),
	...providerCallIdentity
});

/**
 * The stream item, read off its declared fields.
 *
 * `z.object` strips what it does not name rather than rejecting it: providers
 * and the SDK both add fields, and the closed thing here is the arm set, not the
 * field set. `rawItem` is a declared property on every `RunItem` subclass and
 * `toJSON()` returns that same `rawItem`, so the serialised path the old reader
 * kept beside it was reading one field twice — and reading it meant calling a
 * method on a value nothing had parsed.
 */
export const providerItemSchema = z.object({
	rawItem: providerRawItemSchema.optional(),
	toolName: z.string().optional(),
	callId: z.string().optional(),
	arguments: z.string().optional(),
	output: providerOutputValue.optional()
});

export type ProviderItem = z.infer<typeof providerItemSchema>;

export const runItemStreamEventSchema = z.object({
	type: z.literal('run_item_stream_event'),
	name: z.string(),
	item: providerItemSchema
});

/** Recognized tool events must not fall through the unfamiliar-event fallback. */
export const providerToolEventHeaderSchema = z.object({
	type: z.literal('run_item_stream_event'),
	name: z.enum(['tool_called', 'tool_output'])
});

/** The OpenRouter chunk that carries token-level reasoning beside the visible text. */
const providerReasoningChunkSchema = z.object({
	choices: z
		.array(z.object({ delta: z.object({ reasoning: z.string().nullish() }).optional() }))
		.optional()
});

export const rawModelStreamEventSchema = z.object({
	type: z.literal('raw_model_stream_event'),
	data: z.union([
		z.object({ type: z.literal('output_text_delta'), delta: z.string() }),
		z.object({ type: z.literal('model'), event: providerReasoningChunkSchema })
	])
});

export interface DecideAgentRunInput {
	readonly runId: AgentRunId;
	readonly callId: string;
	readonly decision: 'approve' | 'reject';
	readonly message?: string;
}

/**
 * One turn can park on several tool calls at once, and the user answers them as a batch.
 * Deciding them one at a time would requeue the run between each, so they travel together.
 */
export interface DecideAgentRunBatchInput {
	readonly runId: AgentRunId;
	readonly callIds: readonly string[];
	readonly decision: 'approve' | 'reject';
	readonly message?: string;
}

/** A partial edit: omitted fields keep their stored value, `defaultModel: null` clears it. */
export interface UpdateAgentPreferencesInput {
	readonly defaultModel?: string | null;
	readonly defaultVisionModel?: string | null;
	readonly inlineModel?: string | null;
	readonly attachmentVisionModel?: string | null;
	readonly webSearchEngine?: WebSearchEngine | null;
	readonly webSearchMaxResults?: number | null;
	readonly webSearchMaxTotalResults?: number | null;
	readonly agentMaxTurns?: number | null;
	readonly executionMode?: AgentExecutionMode;
	readonly inlineSuggestionsEnabled?: boolean;
}

type NoteRef = Pick<Note, 'id' | 'title'>;

export interface ConversationSummary {
	readonly id: ConversationId;
	readonly title?: string;
	readonly contextProjectId?: ProjectId;
	readonly contextNoteId?: NoteId;
	readonly createdAt: DateTime;
	readonly updatedAt: DateTime;
	readonly project?: Pick<Project, 'id' | 'name'>;
	readonly note?: NoteRef;
}

export interface GetTrustPoliciesOutput {
	readonly policies: readonly TrustPolicy[];
}

export interface UpdateTrustPolicyInput {
	readonly pipeline: PipelineKind;
	readonly autoAcceptEnabled: boolean;
	readonly minimumConfidence?: Confidence;
}

export interface UpdateTrustPolicyOutput {
	readonly policy: TrustPolicy;
}

type AppSurfaceKind =
	| 'today'
	| 'todos'
	| 'project'
	| 'project_todos'
	| 'project_memory'
	| 'project_attachments'
	| 'artifacts'
	| 'note_workbench'
	| 'diagram_editor'
	| 'diagram_studio'
	| 'diagrams'
	| 'widget'
	| 'chats'
	| 'chat'
	| 'skills'
	| 'skill'
	| 'profile'
	| 'settings'
	| 'unknown';

interface NoteContext {
	readonly id: NoteId;
	readonly title: string;
	readonly projectId: ProjectId;
}

interface PaneContext extends NoteContext {
	readonly revision: number;
	readonly syncStatus: string;
	readonly dirty: boolean;
	readonly dirtyExcerpt?: string;
}

interface SemanticInteraction {
	readonly kind: 'focus' | 'select' | 'open' | 'edit';
	readonly resourceKind: 'note' | 'todo' | 'artifact' | 'diagram' | 'skill' | 'chat';
	readonly resourceId: string;
	readonly occurredAt: string;
}

export interface AppContextSnapshotV1 {
	readonly version: 1;
	readonly capturedAt: string;
	readonly client: {
		readonly locale: string;
		readonly timeZone: string;
		readonly localDate: string;
		readonly layout: 'compact' | 'wide';
	};
	readonly surface: {
		readonly kind: AppSurfaceKind;
		readonly presentation: 'right_panel' | 'full_page';
		readonly filters?: Readonly<Record<string, string | number | boolean>>;
	};
	readonly currentProject?: { readonly id: ProjectId; readonly name: string };
	readonly activeResource?: {
		readonly kind:
			'project' | 'note' | 'todo' | 'artifact' | 'diagram' | 'widget' | 'skill' | 'chat';
		readonly id: string;
		readonly title: string;
		readonly projectId?: ProjectId;
	};
	readonly workbench?: {
		readonly openTabs: readonly NoteContext[];
		readonly visiblePanes: readonly PaneContext[];
		readonly focusedNoteId?: NoteId;
		readonly otherVisibleNoteId?: NoteId;
		readonly openChatTabs?: readonly {
			readonly sessionKey: string;
			readonly conversationId?: string;
			readonly title: string;
		}[];
	};
	readonly selection?: TextSelection;
	readonly recentInteractions: readonly SemanticInteraction[];
}

export type ProjectTransition =
	'same_project' | 'different_project' | 'origin_unscoped' | 'screen_unscoped';

export interface ResolvedAgentAppContextV1 extends AppContextSnapshotV1 {
	readonly conversationOrigin: {
		readonly projectId?: ProjectId;
		readonly projectName?: string;
		readonly noteId?: NoteId;
	};
	readonly projectTransition: ProjectTransition;
	readonly requestedScope?: {
		readonly projectId?: ProjectId;
		readonly projectName?: string;
		readonly noteId?: NoteId;
		readonly noteTitle?: string;
		readonly note: string;
	};
}

const brandedUuid = <T extends string>() => z.uuid().transform((value) => value as T);
const conversationIdSchema = brandedUuid<ConversationId>();
const projectIdSchema = brandedUuid<ProjectId>();
const noteIdSchema = brandedUuid<NoteId>();
const textSelectionSchema = z
	.object({
		noteId: noteIdSchema,
		revision: z.number().int().nonnegative(),
		from: z.number().int().nonnegative(),
		to: z.number().int().nonnegative(),
		text: z.string()
	})
	.strict();
const conversationImageSchema = z
	.object({
		/**
		 * A uuid, and both producers mint one deliberately because of it —
		 * `rememberCanvasRender` says so in as many words, having been changed from a
		 * readable `canvas-<key>` that this boundary rejected and that failed the
		 * whole message. Loosening this to a bare string left that comment describing
		 * a rule nothing enforced any more, so the next id to be minted readably
		 * would reach the server and fail somewhere further in.
		 */
		id: z.string().uuid(),
		mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
		dataUrl: z.string(),
		name: z.string()
	})
	.strict();
const ianaTimeZoneSchema = z.string().refine(
	(value) => {
		try {
			new Intl.DateTimeFormat('en', { timeZone: value });
			return true;
			// chisel-ignore fail-loudly:silent-catch -- Zod refine converts Intl's RangeError into an explicit validation failure.
		} catch {
			return false;
		}
	},
	{ message: 'Client timeZone must be a valid IANA time zone' }
);
const appContextSnapshotSchema = z
	.object({
		version: z.literal(1),
		capturedAt: z.iso.datetime(),
		client: z
			.object({
				locale: z.string(),
				timeZone: ianaTimeZoneSchema,
				localDate: z.string(),
				layout: z.enum(['compact', 'wide'])
			})
			.strict(),
		surface: z
			.object({
				kind: z.enum([
					'today',
					'todos',
					'project',
					'project_todos',
					'project_memory',
					'project_attachments',
					'artifacts',
					'note_workbench',
					'diagram_editor',
					'diagram_studio',
					'diagrams',
					'widget',
					'chats',
					'chat',
					'skills',
					'skill',
					'profile',
					'settings',
					'unknown'
				]),
				presentation: z.enum(['right_panel', 'full_page']),
				filters: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
			})
			.strict(),
		currentProject: z.object({ id: projectIdSchema, name: z.string() }).strict().optional(),
		activeResource: z
			.object({
				kind: z.enum(['project', 'note', 'todo', 'artifact', 'diagram', 'widget', 'skill', 'chat']),
				id: z.string(),
				title: z.string(),
				projectId: projectIdSchema.optional()
			})
			.strict()
			.optional(),
		workbench: z
			.object({
				openTabs: z.array(
					z.object({ id: noteIdSchema, title: z.string(), projectId: projectIdSchema }).strict()
				),
				visiblePanes: z.array(
					z
						.object({
							id: noteIdSchema,
							title: z.string(),
							projectId: projectIdSchema,
							revision: z.number().int().nonnegative(),
							syncStatus: z.string(),
							dirty: z.boolean(),
							dirtyExcerpt: z.string().optional()
						})
						.strict()
				),
				focusedNoteId: noteIdSchema.optional(),
				otherVisibleNoteId: noteIdSchema.optional(),
				openChatTabs: z
					.array(
						z
							.object({
								sessionKey: z.string(),
								conversationId: z.string().min(1).optional(),
								title: z.string()
							})
							.strict()
					)
					.optional()
			})
			.strict()
			.optional(),
		selection: textSelectionSchema.optional(),
		recentInteractions: z.array(
			z
				.object({
					kind: z.enum(['focus', 'select', 'open', 'edit']),
					resourceKind: z.enum(['note', 'todo', 'artifact', 'diagram', 'skill', 'chat']),
					resourceId: z.string(),
					occurredAt: z.iso.datetime()
				})
				.strict()
		)
	})
	.strict();

const resolvedAgentAppContextSchema: z.ZodType<ResolvedAgentAppContextV1> = appContextSnapshotSchema
	.extend({
		conversationOrigin: z
			.object({
				projectId: projectIdSchema.optional(),
				projectName: z.string().optional(),
				noteId: noteIdSchema.optional()
			})
			.strict(),
		projectTransition: z.enum([
			'same_project',
			'different_project',
			'origin_unscoped',
			'screen_unscoped'
		]),
		requestedScope: z
			.object({
				projectId: projectIdSchema.optional(),
				projectName: z.string().optional(),
				noteId: noteIdSchema.optional(),
				noteTitle: z.string().optional(),
				note: z.string()
			})
			.strict()
			.optional()
	})
	.strict();

const contextSelectionSchema = textSelectionSchema
	.extend({ title: z.string().optional() })
	.strict();
const contextNoteSchema = z
	.object({
		noteId: noteIdSchema,
		title: z.string(),
		content: z.string().optional(),
		tokenCount: z.number().int().nonnegative()
	})
	.strict();
const contextResourceTextSchema = z.discriminatedUnion('inclusion', [
	z
		.object({
			inclusion: z.literal('inline'),
			text: z.string(),
			tokenCount: z.number().int().nonnegative()
		})
		.strict(),
	z
		.object({ inclusion: z.literal('too_large'), tokenCount: z.number().int().nonnegative() })
		.strict()
]) satisfies z.ZodType<ContextResourceText>;
const contextResourceSchema = z.discriminatedUnion('kind', [
	z
		.object({
			kind: z.literal('widget'),
			widgetId: brandedUuid<WidgetId>(),
			title: z.string(),
			text: contextResourceTextSchema
		})
		.strict(),
	z
		.object({
			kind: z.literal('diagram'),
			diagramId: brandedUuid<DiagramId>(),
			diagramKind: z.enum(['mermaid', 'drawio']),
			title: z.string(),
			filePath: z.string(),
			text: contextResourceTextSchema
		})
		.strict(),
	z
		.object({
			kind: z.literal('attachment'),
			attachmentId: brandedUuid<AttachmentId>(),
			name: z.string(),
			content: z.discriminatedUnion('kind', [
				z
					.object({
						kind: z.literal('extracted'),
						filePath: z.string(),
						text: contextResourceTextSchema
					})
					.strict(),
				z
					.object({
						kind: z.literal('not_extracted'),
						processingStatus: z.enum([
							'queued',
							'processing',
							'ready',
							'partial',
							'unsupported',
							'failed'
						])
					})
					.strict()
			])
		})
		.strict(),
	z
		.object({
			kind: z.literal('connections'),
			projectId: projectIdSchema,
			projectName: z.string(),
			text: contextResourceTextSchema
		})
		.strict()
]) satisfies z.ZodType<ContextResource>;
const agentSkillCatalogItemSchema = z
	.object({ noteId: z.string(), name: z.string(), description: z.string() })
	.strict();

export const agentRunContextSchema: z.ZodType<AgentRunContext> = z
	.object({
		projectId: projectIdSchema.optional(),
		noteId: noteIdSchema.optional(),
		noteTitle: z.string().optional(),
		selections: z.array(contextSelectionSchema).optional(),
		appContext: resolvedAgentAppContextSchema.optional(),
		userMemory: z.array(z.string()).optional(),
		contextNotes: z.array(contextNoteSchema),
		// Required, but a run context persisted before resources could be attached has none.
		contextResources: z.array(contextResourceSchema).default([]),
		skills: z
			.object({
				items: z.array(agentSkillCatalogItemSchema),
				truncated: z.literal(true).optional()
			})
			.strict()
	})
	.strict();

const noteActionRunContextSchema = z
	.object({
		kind: z.literal('note_action'),
		action: z.enum(['promises', 'relate', 'reference', 'diagram', 'revise', 'convert']),
		noteId: noteIdSchema
	})
	.strict();
const unpreparedDiagramRunContextSchema = z
	.object({
		kind: z.literal('diagram'),
		state: z.literal('unprepared'),
		operation: z.enum(['generate', 'revise', 'convert']),
		noteId: noteIdSchema.optional()
	})
	.strict();
const preparedDiagramRunContextSchema = z
	.object({
		kind: z.literal('diagram'),
		state: z.literal('prepared'),
		context: agentRunContextSchema,
		conversationId: conversationIdSchema,
		effectiveModel: z.string(),
		executionMode: z.literal('auto_accept'),
		provenanceId: brandedUuid<ProvenanceId>(),
		diagramOperation: z.enum(['generate', 'revise', 'convert'])
	})
	.strict();

export const workflowRunContextSchema: z.ZodType<WorkflowRunContext> = z.union([
	z
		.object({
			kind: z.literal('diagram_action'),
			model: z.string().min(1),
			prepared: z
				.object({ context: agentRunContextSchema, provenanceId: brandedUuid<ProvenanceId>() })
				.strict()
				.optional(),
			input: z.discriminatedUnion('operation', [
				z
					.object({
						operation: z.literal('generate'),
						selection: textSelectionSchema,
						instruction: z.string().optional()
					})
					.strict(),
				z
					.object({
						operation: z.literal('revise'),
						noteId: noteIdSchema,
						source: z.string(),
						instruction: z.string(),
						renderedPngDataUrl: z.string().optional()
					})
					.strict(),
				z
					.object({
						operation: z.literal('convert'),
						noteId: noteIdSchema,
						source: z.string(),
						instruction: z.string().optional()
					})
					.strict()
			])
		})
		.strict(),
	z
		.object({
			kind: z.literal('related_notes'),
			generation: selectionGenerationSchema,
			selection: textSelectionSchema
		})
		.strict(),
	z
		.object({
			kind: z.literal('reference_search'),
			model: z.string().min(1),
			selection: textSelectionSchema
		})
		.strict(),
	z
		.object({
			kind: z.literal('promise_extraction'),
			generation: selectionGenerationSchema,
			selection: textSelectionSchema,
			responsibility: z.enum(['mine', 'waiting_on']).optional()
		})
		.strict(),
	noteActionRunContextSchema,
	unpreparedDiagramRunContextSchema,
	preparedDiagramRunContextSchema
]);

export const emptyAgentRunContextSchema = z.object({}).strict();

const submittedSelectionSchema = textSelectionSchema.extend({ text: z.string() });
export const contextResourceRefSchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('widget'), id: brandedUuid<WidgetId>() }).strict(),
	z.object({ kind: z.literal('diagram'), id: brandedUuid<DiagramId>() }).strict(),
	z.object({ kind: z.literal('attachment'), id: brandedUuid<AttachmentId>() }).strict(),
	z.object({ kind: z.literal('connections'), id: projectIdSchema }).strict()
]) satisfies z.ZodType<ContextResourceRef>;
const submittedImagesSchema = z.array(conversationImageSchema).optional();

export const agentRunIdInputSchema = z.object({
	runId: z
		.string()
		.uuid()
		.transform((value) => value as AgentRunId)
});

export const submitAgentRunInputSchema = z
	.object({
		requestId: z.string().uuid(),
		conversationId: conversationIdSchema.optional(),
		input: z.string().trim(),
		images: submittedImagesSchema,
		contextImages: submittedImagesSchema,
		model: z.string().nullable().optional(),
		visionModel: z.string().nullable().optional(),
		mode: z.enum(['approval_required', 'auto_accept']).nullable().optional(),
		projectId: projectIdSchema.optional(),
		noteId: noteIdSchema.optional(),
		selection: submittedSelectionSchema.optional(),
		selections: z.array(submittedSelectionSchema).optional(),
		contextNoteIds: z.array(noteIdSchema).optional(),
		contextResources: z.array(contextResourceRefSchema).optional(),
		requestedSkillNames: z.array(z.string()).optional(),
		requestedSkillNoteIds: z.array(noteIdSchema).optional(),
		appContext: appContextSnapshotSchema.optional(),
		retryUserOrdinal: z.number().int().min(1).optional()
	})
	.refine((input) => input.input.length > 0 || Boolean(input.images?.length), {
		message: 'A message or image is required.'
	}) satisfies z.ZodType<SubmitAgentRunInput>;

const scheduledRunOriginSchema = z
	.object({
		scheduleId: brandedUuid<ScheduledRunOrigin['scheduleId']>(),
		title: z.string(),
		scheduledFor: z.iso.datetime().transform((value) => value as DateTime),
		timeZone: z.string()
	})
	.strict();

export const stagedAgentRunInputSchema = z
	.object({
		requestId: z.string().optional(),
		schedule: scheduledRunOriginSchema.optional(),
		conversationId: conversationIdSchema.optional(),
		projectId: projectIdSchema.optional(),
		noteId: noteIdSchema.optional(),
		selection: textSelectionSchema.optional(),
		selections: z.array(textSelectionSchema).optional(),
		contextNoteIds: z.array(noteIdSchema).optional(),
		contextResources: z.array(contextResourceRefSchema).optional(),
		requestedSkillNames: z.array(z.string()).optional(),
		requestedSkillNoteIds: z.array(noteIdSchema).optional(),
		modelOverride: z.string().nullable().optional(),
		visionModelOverride: z.string().nullable().optional(),
		executionModeOverride: z.enum(['approval_required', 'auto_accept']).nullable().optional(),
		maxTurns: z.number().int().positive().optional(),
		webSearch: z
			.object({
				engine: z.enum(webSearchEngines).optional(),
				maxResults: z.number().int().positive().optional(),
				maxTotalResults: z.number().int().positive().optional()
			})
			.strict()
			.optional(),
		prompt: z.string(),
		images: z.array(conversationImageSchema).optional(),
		contextImages: z.array(conversationImageSchema).optional(),
		appContext: appContextSnapshotSchema.optional(),
		requestedScope: z
			.object({ projectId: projectIdSchema.optional(), noteId: noteIdSchema.optional() })
			.strict()
			.optional()
	})
	.strict() satisfies z.ZodType<StagedAgentRunInput>;

export const runAgentInputSchema = stagedAgentRunInputSchema.safeExtend({
	conversationId: conversationIdSchema
}) satisfies z.ZodType<RunAgentInput>;

/**
 * What one turn of a run reports back.
 *
 * It lives beside the session-item union rather than in `agent-runs.ts` because
 * it carries one: that file is a self-contained persistence projection that may
 * not import a sibling, and duplicating a six-arm union to satisfy the rule
 * would be worse than moving the one type that needs it.
 */
export type AgentExecutionUpdate =
	| { readonly type: 'event'; readonly event: AgentEvent }
	| {
			readonly type: 'approval_checkpoint';
			readonly serializedState: string;
			readonly traceparent?: string;
			readonly pendingDecisions: readonly PendingAgentDecision[];
			readonly sessionItems: readonly PersistedSessionItem[];
	  }
	| {
			readonly type: 'completed';
			readonly sessionItems: readonly PersistedSessionItem[];
	  };

export * from './agent-runs';
export * from './session-item';

export type RunSettlementOutcome =
	| { readonly kind: 'completed'; readonly conversationId: ConversationId; readonly model: string }
	| {
			readonly kind: 'workflow_completed';
			readonly conversationId: ConversationId;
			readonly model: string;
			readonly action: NoteActionKind;
			readonly result: AgentPayload;
	  }
	| { readonly kind: 'cancelled'; readonly message: string }
	| {
			readonly kind: 'failed';
			readonly code: string;
			readonly message: string;
			readonly retryable: boolean;
	  };
export type RunSettlementResult =
	{ readonly kind: 'settled'; readonly run: AgentRun } | { readonly kind: 'lost' };
export type RunSettlementWrite = {
	readonly finishedAt: DateTime;
	readonly updatedAt: DateTime;
} & (
	| {
			readonly expected: 'running';
			readonly status: 'completed';
			readonly serializedState: null;
			readonly pendingDecisions: readonly [];
	  }
	| { readonly expected: 'cancelling'; readonly status: 'cancelled'; readonly failure: string }
	| {
			readonly expected: 'running';
			readonly status: 'failed';
			readonly failure: string;
			readonly providerErrorCode: string;
	  }
);
export interface RunSettlementPlan {
	readonly change: RunSettlementWrite;
	readonly events: readonly AgentEvent[];
}
export type RunSettlementClaim =
	| { readonly kind: 'claimed'; readonly run: AgentRun; readonly events: readonly AgentEvent[] }
	| { readonly kind: 'lost' };

/** Provider metadata consumed when presenting the available model catalog. */
export interface AgentCatalogMetadata {
	readonly id: string;
	readonly name: string;
	readonly contextLength?: number | null;
	readonly supportedParameters: readonly string[];
	readonly architecture?: { readonly inputModalities: readonly string[] } | null;
}

export type InlineSuggestionAdmission =
	| { readonly allowed: true }
	| {
			readonly allowed: false;
			readonly reason: 'rate_limited';
			readonly retryAfterMs: number;
	  };

/** Whether a user's completion budget had room, and when its oldest counted attempt was made. */
export type InlineBudgetReservation =
	{ readonly kind: 'reserved' } | { readonly kind: 'exhausted'; readonly oldest: DateTime };

export type LanguageModelId = string & { readonly __brand: 'LanguageModelId' };

/** Construct the canonical identifier spelling without selecting a model or consulting a catalog. */
export const normalizeLanguageModelId = (modelId: string): LanguageModelId => {
	const separator = modelId.indexOf(':');
	if (separator <= 0 || modelId.includes('/')) return modelId as LanguageModelId;
	return `${modelId.slice(0, separator)}/${modelId.slice(separator + 1)}` as LanguageModelId;
};

/** A provider tool result after its structured failure envelope has been read. */
export type AgentToolOutcome =
	| Exclude<ProviderToolOutput, { readonly kind: 'value' }>
	| { readonly kind: 'succeeded'; readonly value: AgentPayload }
	| { readonly kind: 'reported_failure'; readonly value: AgentPayload; readonly failure: string }
	/** A value claiming the failure kind that does not match the envelope: still a failure. */
	| { readonly kind: 'unreadable_failure'; readonly message: string };

/** Prepared autocomplete messages, with no provider protocol or executable rules. */
export interface InlineCompletionPrompt {
	readonly system: string;
	readonly user: string;
}

/**
 * What identifies a rejected provider request, read off the provider client's error: the
 * upstream provider OpenRouter routed to, and the request id. Neither carries user content.
 * The upstream body in `error.metadata.raw` may echo the prompt and is deliberately not read.
 */
export const providerRejectionSchema = z.object({
	requestID: z.string().min(1).nullish(),
	error: z
		.object({ metadata: z.object({ provider_name: z.string().min(1).optional() }).nullish() })
		.nullish()
});
