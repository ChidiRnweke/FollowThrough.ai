import type { DateTime } from '$lib/models/workspace';
import type { ActorContext } from '$lib/models/identity';
import type { TokenCodec } from '$lib/models/tokenization';
import type { RetrievalProvider } from './factories/retrieval-providers';
import type {
	ConnectorToolEmbedding,
	ToolRanking,
	ToolSeeding
} from './services/agent/tools/tool-search';
import type { WebReferenceClient } from '$lib/server/services/references/web-research';
import type { ControllerFactory } from '$lib/server/factories/controller-factory';
import {
	ProductionControllerFactory,
	type ProductionControllerDependencies
} from '$lib/server/factories/production-controller-factory';
import type { TransactionRunner } from '$lib/server/repositories/workspace';
import {
	DEFAULT_GENERATION_MODEL,
	DEFAULT_LANGUAGE_MODEL_BASE_URL,
	optionalProperty
} from './config';
import type { Database } from './db';
import type { McpSurfaceFactory } from './factories/agent/mcp-tool-factory';
import { createAgentCapability } from './factories/capabilities/agent-capability-factory';
import { createAgentFilesCapability } from './factories/capabilities/agent-files-capability-factory';
import { createAttachmentsCapability } from './factories/capabilities/attachments-capability-factory';
import { createDeliverablesCapability } from './factories/capabilities/deliverables-capability-factory';
import { createDiagramsCapability } from './factories/capabilities/diagrams-capability-factory';
import { createFeedbackCapability } from './factories/capabilities/feedback-capability-factory';
import { createTelemetryCapability } from './factories/capabilities/telemetry-capability-factory';
import { createContextUsageCapability } from './factories/capabilities/context-usage-capability-factory';
import {
	createConnectorsCapability,
	type ConnectorConfiguration
} from './factories/capabilities/connectors-capability-factory';
import { createSchedulesCapability } from './factories/capabilities/schedules-capability-factory';
import { createIdentityCapability } from './factories/capabilities/identity-capability-factory';
import { createKnowledgeSearchCapability } from './factories/capabilities/knowledge-search-capability-factory';
import { createMemoryCapability } from './factories/capabilities/memory-capability-factory';
import { createNotesCapability } from './factories/capabilities/notes-capability-factory';
import { createProjectsCapability } from './factories/capabilities/projects-capability-factory';
import { createReferencesCapability } from './factories/capabilities/references-capability-factory';
import { createRelationshipsCapability } from './factories/capabilities/relationships-capability-factory';
import { createSkillsCapability } from './factories/capabilities/skills-capability-factory';
import { createSuggestionsCapability } from './factories/capabilities/suggestions-capability-factory';
import { createSyncCapability } from './factories/capabilities/sync-capability-factory';
import { createTodosCapability } from './factories/capabilities/todos-capability-factory';
import { createWidgetsCapability } from './factories/capabilities/widgets-capability-factory';
import type {
	IAttachmentStorage,
	ObjectStorageConfig
} from './services/attachments/object-storage';
import type { AgentModelCatalog } from './services/agent/runs/preferences';
import type { AttachmentClaims } from './repositories/attachments/claims';
import type { ProvenanceRecorder } from './services/notes/provenance';
import type { NotificationChannel } from './db';
import type { RunAdmissionLimits, RunExecutor } from '$lib/models/agent';

/**
 * Collaborators that reach outside the process and are therefore worth
 * replacing in an isolated run (evals, integration tests). Everything else —
 * repositories, services, the agent loop — is constructed identically to
 * production so that an isolated run exercises the real code paths.
 */
export interface ApplicationOverrides {
	readonly retrievalProvider?: RetrievalProvider;
	readonly toolSearch?: ToolSeeding & ToolRanking & ConnectorToolEmbedding;
	readonly attachmentStorage?: IAttachmentStorage;
	readonly referenceClient?: WebReferenceClient;
	readonly modelCatalog?: AgentModelCatalog;
}

export interface ApplicationConfig {
	readonly attachmentClaims: AttachmentClaims;
	/** The one wall clock; every capability that stamps time receives it from here. */
	readonly now: () => DateTime;
	/** The kind of process this graph runs in: it claims runs as that kind and recovers only those. */
	readonly executor: RunExecutor;
	/** How many chat runs may execute at once, per account and in total (ADR 0053). */
	readonly runAdmission: RunAdmissionLimits;
	readonly db: Database;
	/** Postgres LISTEN, through which run changes reach every process. */
	readonly notifications: NotificationChannel;
	readonly transactionRunner: TransactionRunner;
	/** The cl100k token codec. Loading its tables is the costly part of composition, so the process builds it once. */
	readonly tokenizer: TokenCodec;
	readonly openRouterApiKey: string;
	readonly openRouterBaseURL?: string;
	readonly appURL?: string;
	readonly defaultAgentModel?: string;
	readonly defaultVisionModel?: string;
	/** Mistral Document AI, which serves attachment OCR. */
	readonly mistralApiKey: string;
	readonly mistralBaseURL?: string;
	readonly ocrModel?: string;
	readonly recommendedModels?: readonly string[];
	/** Whether agent traces carry prompts, answers and tool payloads (`AGENT_TRACE_CONTENT`). */
	readonly agentTraceContent: boolean;
	readonly s3?: ObjectStorageConfig;
	/** Whether this deployment can seal connector credentials, and how connectors reach out. */
	readonly connectors: ConnectorConfiguration;
	readonly overrides?: ApplicationOverrides;
	/**
	 * Stage chunks without vectors and let the background worker embed them,
	 * instead of paying for an embedding round-trip inside the write transaction.
	 * Defaults off, so runners without a worker (evals, tests) stay consistent
	 * the moment a write returns.
	 */
	readonly deferEmbedding?: boolean;
}

export interface ProductionApplication {
	readonly mcpSurface: McpSurfaceFactory;
	readonly controllers: ControllerFactory;
	/**
	 * Not reachable through `ControllerFactory`, but the MCP server needs to
	 * mint a provenance row per session so tool writes are attributable.
	 */
	readonly provenance: ProvenanceRecorder;
}

/**
 * Wires the whole application graph against an explicit database and set of
 * external collaborators. `createProductionFactory` supplies these from the
 * environment; isolated runners supply a testcontainer database and cached or
 * faked external edges.
 */
export function createApplication(
	actor: ActorContext,
	config: ApplicationConfig
): ProductionApplication {
	const db = config.db;
	const now = config.now;
	const transactionRunner = config.transactionRunner;
	const overrides = config.overrides ?? {};
	const openRouterApiKey = config.openRouterApiKey;
	const openRouterBaseURL = config.openRouterBaseURL ?? DEFAULT_LANGUAGE_MODEL_BASE_URL;
	const appURL = config.appURL ?? 'http://localhost:5173';
	const defaultAgentModel = config.defaultAgentModel ?? DEFAULT_GENERATION_MODEL;
	const defaultVisionModel =
		config.defaultVisionModel ??
		process.env.OPENROUTER_ATTACHMENT_VISION_MODEL ??
		defaultAgentModel;
	const deferEmbedding = config.deferEmbedding ?? false;
	const identity = createIdentityCapability(actor, { db });
	const synchronization = createSyncCapability(actor, { db, deferEmbedding });
	const projectCapability = createProjectsCapability(actor, { db });
	const noteCapability = createNotesCapability(actor, {
		now,
		db,
		projects: projectCapability.repository
	});
	const todoCapability = createTodosCapability(actor, {
		now,
		db,
		projects: projectCapability.repository,
		notes: noteCapability.repository,
		anchors: noteCapability.anchors,
		provenance: noteCapability.provenanceRepository
	});
	const relationshipCapability = createRelationshipsCapability(actor, {
		now,
		db,
		notes: noteCapability.repository,
		anchors: noteCapability.anchors,
		provenance: noteCapability.provenanceRepository,
		openRouterApiKey,
		openRouterBaseURL,
		appURL,
		defaultModel: DEFAULT_GENERATION_MODEL
	});
	const referenceCapability = createReferencesCapability(actor, {
		now,
		db,
		notes: noteCapability.repository,
		anchors: noteCapability.anchors,
		provenance: noteCapability.provenanceRepository,
		openRouterApiKey,
		openRouterBaseURL,
		appURL,
		defaultModel: defaultAgentModel,
		client: overrides.referenceClient
	});
	const suggestionCapability = createSuggestionsCapability(actor, {
		now,
		db,
		notes: noteCapability.repository,
		anchors: noteCapability.anchors,
		provenance: noteCapability.provenanceRepository
	});
	const skillCapability = createSkillsCapability(actor, {
		now,
		db,
		projects: projectCapability.repository,
		notes: noteCapability.repository,
		provenance: noteCapability.provenanceRepository
	});

	const projectRepository = projectCapability.repository;
	const projects = projectCapability;
	const noteRepository = noteCapability.repository;
	const anchorRepository = noteCapability.anchors;
	const provenanceRepository = noteCapability.provenanceRepository;
	const notes = noteCapability.services;
	const provenance = noteCapability.provenance;
	const todos = todoCapability.catalog;
	const knowledgeSearch = createKnowledgeSearchCapability(actor, {
		db,
		transactionRunner,
		tokenizer: config.tokenizer,
		openRouterApiKey,
		openRouterBaseURL,
		appURL,
		...optionalProperty('retrievalProvider', overrides.retrievalProvider),
		...optionalProperty('toolSearch', overrides.toolSearch),
		deferEmbedding,
		traceContent: config.agentTraceContent
	});
	const knowledge = knowledgeSearch.knowledge;
	const connectorCapability = createConnectorsCapability(actor, {
		db,
		transactionRunner,
		now,
		configuration: config.connectors,
		embeddings: knowledgeSearch.connectorToolEmbedding
	});
	const schedules = createSchedulesCapability(actor, { db, transactionRunner, now });
	const noteIndexer = knowledge;
	const diagramIndexer = knowledge;
	const memoryIndexer = knowledge;
	const agentFilesCapability = createAgentFilesCapability(actor, {
		tokens: knowledgeSearch.tokenizer,
		db,
		projects: projectRepository,
		notes: noteRepository
	});
	const widgets = createWidgetsCapability(actor, {
		db,
		projects: projectRepository,
		notes: noteRepository
	});
	const memory = createMemoryCapability(actor, {
		now,
		db,
		projects: projectRepository,
		provenance: provenanceRepository
	});
	const agentCapability = createAgentCapability(actor, {
		now,
		executor: config.executor,
		runAdmission: config.runAdmission,
		tokens: knowledgeSearch.tokenizer,
		db,
		notifications: config.notifications,
		controllers: () => controllerFactory,
		toolRetriever: knowledgeSearch.toolDiscovery,
		files: agentFilesCapability.repository,
		openRouterApiKey,
		openRouterBaseURL,
		appURL,
		defaultModel: defaultAgentModel,
		defaultVisionModel,
		recommendedModels: config.recommendedModels ?? [],
		agentTraceContent: config.agentTraceContent,
		modelCatalog: overrides.modelCatalog
	});
	const {
		conversations: conversationSessions,
		conversationMessages,
		preferences,
		models: modelCatalog,
		toolPreferences,
		trust,
		runLedger: runStore,
		sessions: agentSessions,
		context: agentContext,
		settlements: runSettlements,
		runSignals
	} = agentCapability;
	const finalizedKnowledgeSearch = knowledgeSearch.finalize({ preferences });
	const feedback = createFeedbackCapability(actor, { db });
	const telemetry = createTelemetryCapability(actor, { db, now });
	const contextUsage = createContextUsageCapability(actor, { db, now });
	const attachmentCapability = createAttachmentsCapability(actor, {
		now,
		claims: config.attachmentClaims,
		transactionRunner,
		visionModel: defaultVisionModel,
		db,
		notes: noteRepository,
		preferences,
		indexer: knowledge,
		openRouterApiKey,
		openRouterBaseURL,
		appURL,
		mistralApiKey: config.mistralApiKey,
		mistralBaseURL: config.mistralBaseURL,
		ocrModel: config.ocrModel,
		s3: config.s3,
		storage: overrides.attachmentStorage
	});
	const attachmentStorage = attachmentCapability.storage;
	const deliverables = createDeliverablesCapability(actor, {
		db,
		now,
		storage: attachmentStorage
	});
	const templates = deliverables.templates;
	const artifacts = deliverables.artifacts;
	const relationships = relationshipCapability;
	const references = referenceCapability;

	const suggestions = suggestionCapability;
	const skills = skillCapability.services;
	const diagramCapability = createDiagramsCapability(actor, {
		now,
		contextNotes: notes.library,
		contextSkills: skills.finder,
		contextMemory: memory.library,
		apiKey: openRouterApiKey,
		baseURL: openRouterBaseURL,
		appURL,
		db,
		notes: noteRepository,
		anchors: anchorRepository,
		sessions: agentSessions,
		provenanceRepository,
		provenance,
		context: agentContext,
		conversations: conversationSessions,
		conversationMessages,
		preferences,
		models: modelCatalog,
		runs: runStore,
		builtInSkills: skillCapability.builtIns,
		defaultModel: defaultAgentModel,
		defaultVisionModel,
		projects: projectRepository
	});
	const { diagrams } = diagramCapability;
	const dependencies: ProductionControllerDependencies = {
		agentFiles: {
			reader: agentFilesCapability.reader
		},
		todos: {
			now,
			boardExport: todoCapability.boardExport,
			todoPresentation: todoCapability.presentation,
			todoEditingRules: todoCapability.editingRules,
			todoCreationRules: todoCapability.creationRules,
			todoBatchReceipts: todoCapability.batchReceipts,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			todoLibrary: todos,
			selectionOrigins: noteCapability.selectionOrigins,
			promiseExtractor: todoCapability.promiseExtractor,
			suggestionCreator: suggestions.creator,
			trustPolicyEvaluator: trust,
			suggestionAccepter: suggestions.accepter,
			suggestionEffects: suggestionCapability.effects,
			transactionRunner,
			projectLister: projects.catalog,
			markdownToContent: deliverables.markdownToContent,
			exportPreparer: deliverables.prepareExport,
			pdfGenerator: deliverables.pdfGenerator,
			noteActionRequests: agentCapability.noteActionRequests,
			runSettlements,
			runSignals,
			promiseGeneration: todoCapability.promiseGeneration,
			promiseRules: todoCapability.promiseRules,
			workflow: todoCapability.workflow
		},
		relationships: {
			selectionOrigins: noteCapability.selectionOrigins,
			knowledge,
			relationshipClassifier: relationshipCapability.classifier,
			suggestionCreator: suggestions.creator,
			transactionRunner,
			noteActionRequests: agentCapability.noteActionRequests,
			runSettlements,
			runSignals,
			relationshipGeneration: relationshipCapability.generation,
			relationshipRules: relationshipCapability.rules,
			workflow: relationshipCapability.workflow
		},
		references: {
			selectionOrigins: noteCapability.selectionOrigins,
			referenceClient: referenceCapability.client,
			referenceCandidates: referenceCapability.candidates,
			researchSettings: referenceCapability.settings,
			researchOverrides: referenceCapability.overrides,
			suggestionCreator: suggestions.creator,
			transactionRunner,
			noteActionRequests: agentCapability.noteActionRequests,
			runSettlements,
			runSignals,
			referenceModel: referenceCapability.model,
			workflow: referenceCapability.workflow
		},
		diagrams: {
			generationRules: diagramCapability.generationRules,
			diagramSourceNotes: notes.library,
			selectionOrigins: noteCapability.selectionOrigins,
			generation: diagramCapability.generation,
			suggestionCreator: suggestions.creator,
			transactionRunner,
			diagrams,
			mermaid: diagramCapability.mermaid,
			now,
			drawio: diagramCapability.drawio,
			diagramIndexer,
			noteActionRequests: agentCapability.noteActionRequests,
			runSettlements,
			runSignals
		},
		diagramStudio: {
			projectChoice: projects.choice,
			projectLister: projects.catalog,
			diagramRules: diagramCapability.rules,
			diagramSourceNotes: notes.library,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			transactionRunner,
			diagrams,
			diagramIndexer,
			drawio: diagramCapability.drawio,
			drawioRenderer: deliverables.diagramRenderer,
			diagramLabelPresentation: diagramCapability.labelPresentation,
			iconSearch: diagramCapability.iconSearch,
			canvasSource: diagramCapability.canvasSource,
			now
		},
		previews: {
			noteReader: notes.library,
			diagramReader: diagrams,
			widgetReader: widgets.reader,
			now,
			widgetEvaluation: widgets.widgetEvaluation,
			widgetInspection: widgets.widgetInspection,
			widgetSources: deliverables.widgetSources,
			todoLister: todos,
			noteLister: notes.library,
			embeds: noteCapability.embeds,
			drawioEmbeds: diagramCapability.embedRules,
			renderer: deliverables.diagramRenderer,
			mermaidThemes: deliverables.mermaidThemes
		},
		suggestions: {
			todoCreationRules: todoCapability.creationRules,
			suggestionPresentation: suggestionCapability.presentation,
			suggestionReader: suggestions.reader,
			suggestionExpirer: suggestions.expirer,
			suggestionFinder: suggestions.finder,
			suggestionAccepter: suggestions.accepter,
			suggestionEffects: suggestionCapability.effects,
			todoCreator: todos,
			relationshipCreator: relationships.creator,
			referenceCreator: references.creator,
			memoryChanges: memory.changes,
			sourceNotes: notes.library,
			memoryIndexer,
			diagramIndexer,
			diagramWriter: diagrams,
			drawio: diagramCapability.drawio,
			diagramLabelPresentation: diagramCapability.labelPresentation,
			now,
			transactionRunner,
			suggestionRejecter: suggestions.rejecter,
			suggestionReverter: suggestions.reverter
		},
		agentHarness: {
			now,
			runStatus: agentCapability.runStatus,
			streamPresentation: agentCapability.streamPresentation,
			conversationHistory: agentCapability.conversationHistory,
			imagePreparation: agentCapability.imagePreparation,
			modelSelection: agentCapability.modelSelection,
			modelChoices: agentCapability.modelChoices,
			runSettings: agentCapability.runSettings,
			webSearchOverrides: agentCapability.webSearchOverrides,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			conversationSessions,
			conversationMessages,
			toolActivity: agentCapability.toolActivity,
			traceContext: agentCapability.traceContext,
			preferences,
			models: modelCatalog,
			records: agentCapability.harnessRecords,
			runAdmission: agentCapability.runAdmission,
			transitions: agentCapability.transitions,
			transactionRunner,
			defaultModel: defaultAgentModel,
			defaultVisionModel,
			turns: agentCapability.turns,
			prompts: agentCapability.prompts,
			toolRecovery: agentCapability.toolRecovery,
			agentAvailable: agentCapability.agentAvailable,
			...agentCapability.toolConstruction,
			toolPreferences: agentCapability.toolPreferences,
			toolCatalog: agentCapability.toolCatalog,
			toolApproval: agentCapability.toolApproval,
			toolSearch: knowledgeSearch.toolDiscovery,
			connectors: connectorCapability.harness,
			...schedules.harness,
			observeTurn: agentCapability.observeTurn,
			settlements: runSettlements,
			runSignals,
			contextFormatter: agentContext,
			contextNotes: notes.library,
			contextSkills: skills.finder,
			contextWidgets: widgets.reader,
			contextDiagrams: diagrams,
			contextAttachments: attachmentCapability.reader,
			contextFiles: agentFilesCapability.references,
			contextProjectTree: projects.catalog,
			contextProjectAttachments: attachmentCapability.reader,
			contextConnections: contextUsage.usage,
			connectionTables: contextUsage.connections,
			builtInSkills: skillCapability.builtIns,
			contextMemory: memory.library,
			contextProjects: projects.catalog,
			provenance
		},
		agentSettings: {
			preferenceEditing: agentCapability.preferenceEditing,
			modelSelection: agentCapability.modelSelection,
			modelChoices: agentCapability.modelChoices,
			runSettings: agentCapability.runSettings,
			webSearchOverrides: agentCapability.webSearchOverrides,
			agentAvailable: agentCapability.agentAvailable,
			now,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			transactionRunner,
			preferences,
			models: modelCatalog,
			defaultModel: defaultAgentModel,
			defaultVisionModel
		},
		userSettings: {
			preferences: identity.userPreferences,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			transactionRunner
		},
		mcpConnections: {
			connections: identity.mcpConnections
		},
		signedInBrowsers: {
			browsers: identity.signedInBrowsers
		},
		toolPreferences: {
			preferences: toolPreferences,
			catalog: agentCapability.toolCatalog,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			transactionRunner
		},
		attachments: {
			uploads: attachmentCapability.uploads,
			reader: attachmentCapability.reader,
			storage: attachmentCapability.storage,
			lifecycle: attachmentCapability.lifecycle,
			todoReader: todos,
			transactionRunner,
			attachmentIndexer: knowledge
		},
		deliverables: {
			now,
			exportSettingsRules: deliverables.exportSettingsRules,
			artifactFiles: deliverables.artifactFiles,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			templateStore: templates,
			templateLimits: deliverables.templateLimits,
			templateStorage: deliverables.templateStorage,
			templateStyles: deliverables.templateStyles,
			noteReader: notes.library,
			provenanceRecorder: provenance,
			artifactStore: artifacts.artifactStore,
			artifactStorage: deliverables.artifactStorage,
			attachmentReader: attachmentCapability.reader,
			attachmentStorage: attachmentCapability.storage,
			fetchImage: deliverables.fetchImage,
			prepareExport: deliverables.prepareExport,
			widgetReader: widgets.reader,
			todoLister: todos,
			noteLister: notes.library,
			diagramReader: diagrams,
			drawioEmbeds: diagramCapability.embedRules,
			diagramRenderer: deliverables.diagramRenderer,
			mermaidThemes: deliverables.mermaidThemes,
			widgetExports: deliverables.widgetExports,
			widgetSources: deliverables.widgetSources,
			widgetEvaluation: deliverables.widgetEvaluation,
			docxGenerator: deliverables.docxGenerator,
			pdfGenerator: deliverables.pdfGenerator,
			zipPacker: deliverables.zipPacker,
			exportSettings: artifacts.exportSettings,
			transactionRunner
		},
		skills: {
			markdown: noteCapability.markdown,
			projectChoice: projects.choice,
			projectLister: projects.catalog,
			skillPortability: skillCapability.portability,
			skillMetadataEditing: skillCapability.metadataEditing,
			noteReferences: noteCapability.references,
			noteCreationRules: noteCapability.creationRules,
			noteEditingRules: noteCapability.editingRules,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			skillFinder: skills.finder,
			builtInSkills: skillCapability.builtIns,
			skillUsageLister: skills.usageLister,
			skillUsageRecorder: skills.usageRecorder,
			noteAuthoring: notes.authoring,
			revisionReader: notes.library,
			noteIndexer,
			noteLinkReconciler: relationships.reconciler,
			skillEditor: skills.editor,
			skillPinWriter: skillCapability.pins,
			selectionOrigins: noteCapability.selectionOrigins,
			skillCreator: skills.creator,
			noteCreation: notes.creator,
			transactionRunner
		},
		workspace: {
			todoPresentation: todoCapability.presentation,
			memoryPresentation: memory.presentation,
			syncReads: synchronization.reads,
			resourceKeys: synchronization.resourceKeys,
			writeRecovery: synchronization.mutations,
			userReader: identity.userReader,
			projectLister: projects.catalog,
			noteTreeReader: notes.library,
			memoryLister: memory.library,
			skillFinder: skills.finder,
			builtInSkills: skillCapability.builtIns,
			transactionRunner,
			suggestionLister: suggestions.reader,
			suggestionExpirer: suggestions.expirer,
			todoLister: todos,
			waitingOnFinder: todos,
			todoContextReader: todos
		},
		notes: {
			agentFiles: agentFilesCapability.references,
			projectChoice: projects.choice,
			projectLister: projects.catalog,
			todoPresentation: todoCapability.presentation,
			textSearch: noteCapability.textSearch,
			sections: noteCapability.sections,
			noteReferences: noteCapability.references,
			noteEmbeds: noteCapability.embeds,
			drawioEmbeds: diagramCapability.embedRules,
			noteCreationRules: noteCapability.creationRules,
			noteTrashRules: noteCapability.trashRules,
			notePublicationRules: noteCapability.publicationRules,
			noteEditingRules: noteCapability.editingRules,
			notePresentation: noteCapability.presentation,
			suggestionPresentation: suggestionCapability.presentation,
			markdown: noteCapability.markdown,
			archiveImport: noteCapability.archiveImport,
			patchPreparation: noteCapability.patchPreparation,
			revisionComparison: noteCapability.revisionComparison,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			noteLibrary: notes.library,
			noteCreation: notes.creator,
			projectReader: projects.catalog,
			userPreferences: identity.userPreferences,
			relationshipReader: relationships.reader,
			noteLinkReconciler: relationships.reconciler,
			referenceReader: references.reader,
			diagramReader: diagrams,
			todoLister: todos,
			todoContextReader: todos,
			suggestionReader: suggestions.reader,
			suggestionExpirer: suggestions.expirer,
			noteAuthoring: notes.authoring,
			noteLifecycle: notes.lifecycle,
			noteTrashReader: notes.trashReader,
			noteIndexer,
			transactionRunner
		},
		trustPolicies: {
			trustPolicyStore: trust,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			transactionRunner
		},
		memory: {
			editing: memory.editing,
			presentation: memory.presentation,
			memoryIndexer,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			memoryLibrary: memory.library,
			memoryChanges: memory.changes,
			suggestionCreator: suggestions.creator,
			suggestionAccepter: suggestions.accepter,
			suggestionEffects: suggestionCapability.effects,
			trustPolicyEvaluator: trust,
			transactionRunner
		},
		widgets: {
			now,
			projectChoice: projects.choice,
			projectLister: projects.catalog,
			catalogReader: widgets.catalogReader,
			widgetEditingRules: widgets.widgetEditingRules,
			widgetEvaluation: widgets.widgetEvaluation,
			widgetInspection: widgets.widgetInspection,
			widgetSources: deliverables.widgetSources,
			todoLister: todos,
			noteLister: notes.library,
			widgetPatches: widgets.widgetPatches,
			widgetCandidateReader: widgets.widgetCandidateReader,
			lifecycle: widgets.lifecycle,
			catalog: widgets.catalog,
			search: widgets.search,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			widgetReader: widgets.reader,
			widgetLister: widgets.lister,
			widgetWriter: widgets.writer,
			widgetIndexer: knowledge,
			transactionRunner
		},
		projects: {
			noteCreationRules: noteCapability.creationRules,
			syncMutations: synchronization.mutations,
			syncRetry: synchronization.mutationRetry,
			placement: projects.placement,
			details: projects.details,
			presentation: projects.presentation,
			projects: projects.catalog,
			noteCreation: notes.creator,
			transactionRunner
		},
		retrieval: {
			knowledge,
			conversations: conversationMessages,
			passages: agentFilesCapability.reader
		},
		inlineSuggestions: {
			context: finalizedKnowledgeSearch.inlineContext,
			noteReader: notes.library,
			preferences: finalizedKnowledgeSearch.preferences,
			completion: finalizedKnowledgeSearch.completion,
			defaultCompletionModel: finalizedKnowledgeSearch.defaultCompletionModel,
			knowledge,
			memory: memory.library,
			observer: finalizedKnowledgeSearch.observer,
			workflow: finalizedKnowledgeSearch.workflow,
			// Controllers are constructed per request, so the process-wide spend
			// guard is wired once here.
			admission: finalizedKnowledgeSearch.admission,
			grounding: finalizedKnowledgeSearch.grounding,
			now: Date.now
		},
		feedback,
		telemetry,
		contextUsage: {
			usage: contextUsage.usage,
			connections: contextUsage.connections,
			projectTree: projects.catalog,
			attachments: attachmentCapability.reader,
			memory: memory.library
		},
		attachmentProcessing: attachmentCapability.processing,
		knowledgeIndexing: knowledgeSearch.indexing,
		connectors: connectorCapability.controller,
		schedules: {
			...schedules.controller,
			models: modelCatalog,
			modelChoices: agentCapability.modelChoices,
			modelSelection: agentCapability.modelSelection,
			defaultModel: defaultAgentModel,
			defaultVisionModel,
			projects: projects.catalog,
			skills: skills.finder
		}
	};
	const controllerFactory = new ProductionControllerFactory(actor, dependencies);
	return {
		controllers: controllerFactory,
		mcpSurface: agentCapability.mcpSurface,
		provenance
	};
}
