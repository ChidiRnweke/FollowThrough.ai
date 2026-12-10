import { tracedService } from '$lib/server/infrastructure/telemetry/service-boundary';
import type { ActorContext } from '$lib/models/identity';
import type { OperationObserver, WorkflowObserver } from '$lib/models/telemetry';
import type { InlineCompletionService } from '$lib/server/services/inline-suggestions/completion';
import { normalizeLanguageModelId } from '$lib/models/agent';
import type { TokenCodec } from '$lib/models/tokenization';
import {
	EmbeddingBacklog,
	KnowledgeIndexing,
	type EmbeddingBacklogController,
	type KnowledgeIndexingController
} from '$lib/server/controllers/knowledge-indexing/controller';
import {
	ToolDiscovery,
	type ToolDiscoveryController
} from '$lib/server/controllers/tool-discovery/controller';
import type { Database } from '$lib/server/db';
import {
	createRetrievalProvider,
	type RetrievalProvider
} from '$lib/server/factories/retrieval-providers';
import {
	KnowledgeRetrieval,
	type KnowledgeRetrievalCapabilities
} from '$lib/server/services/knowledge-search/retrieval';
import {
	ToolSearch,
	type ConnectorToolEmbedding,
	type ToolRanking,
	type ToolSeeding
} from '$lib/server/services/agent/tools/tool-search';
import { DEFAULT_EMBEDDING_MODEL } from '$lib/models/knowledge-search/embeddings';
import { DEFAULT_SEARCH_QUERY_MODEL } from '$lib/models/knowledge-search/query-generation';
import {
	KnowledgeBacklogRecords,
	KnowledgeIndexRecords
} from '$lib/server/repositories/knowledge-search/postgres/search';
import {
	InlineContextService,
	type IInlineContextService
} from '$lib/server/services/inline-suggestions/inline-context';
import { MaintenanceProgressService } from '$lib/server/services/maintenance/progress';
import { IndexBacklogService } from '$lib/server/services/knowledge-search/backlog';
import { MaintenanceCursorRecords } from '$lib/server/repositories/maintenance/postgres/cursors';
import { AgentToolCatalogService } from '$lib/services/agent/tool-catalog';

import {
	InlineAdmissionService,
	type InlineAdmission
} from '$lib/server/services/inline-suggestions/inline-admission';
import { InlineAttemptRecords } from '$lib/server/repositories/inline-suggestions/postgres/attempts';
import { InlineGroundingRecords } from '$lib/server/repositories/inline-suggestions/postgres/grounding';
import {
	InlineGroundingService,
	type InlineGrounding
} from '$lib/server/services/inline-suggestions/inline-grounding';
import { ToolEmbeddingRecords } from '$lib/server/repositories/agent/postgres/tool-embeddings';
import type { TransactionRunner } from '$lib/server/repositories/workspace';
import type { AgentPreferenceEditor } from '$lib/server/services/agent/runs/preferences';
import { createInlineCompletion } from '$lib/server/factories/inline-completion';
import { operationObserver, workflowObserver } from '$lib/server/infrastructure/telemetry/tracing';

export interface KnowledgeSearchCapabilityInput {
	readonly db: Database;
	readonly transactionRunner: TransactionRunner;
	readonly tokenizer: TokenCodec;
	readonly openRouterApiKey: string;
	readonly openRouterBaseURL: string;
	readonly appURL: string;
	/** Replaces the provider client, e.g. with one that replays recorded responses. */
	readonly retrievalProvider?: RetrievalProvider;
	readonly toolSearch?: ToolSeeding & ToolRanking & ConnectorToolEmbedding;
	readonly deferEmbedding: boolean;
	/** Whether embedding spans record the embedded text (`AGENT_TRACE_CONTENT`). */
	readonly traceContent: boolean;
}

export interface KnowledgeSearchCapability {
	readonly tokenizer: TokenCodec;
	/** Indexing, backfill and search over knowledge: one capability behind its interfaces. */
	readonly knowledge: KnowledgeRetrievalCapabilities;
	readonly indexing: KnowledgeIndexingController;
	readonly toolDiscovery: ToolRanking;
	/** The same embedding provider and model, for connector tool snapshots (ADR 0049). */
	readonly connectorToolEmbedding: ConnectorToolEmbedding;
	readonly finalize: (input: KnowledgeSearchFinalizeInput) => KnowledgeSearchFinalized;
}

export interface KnowledgeSearchFinalizeInput {
	readonly preferences: AgentPreferenceEditor;
}

export interface KnowledgeSearchFinalized {
	readonly preferences: AgentPreferenceEditor;
	readonly completion: InlineCompletionService;
	readonly defaultCompletionModel: string;
	readonly inlineContext: IInlineContextService;
	readonly observer: OperationObserver;
	readonly workflow: WorkflowObserver;
	readonly admission: InlineAdmission;
	readonly grounding: InlineGrounding;
}

export const createKnowledgeSearchCapability = (
	actor: ActorContext,
	input: KnowledgeSearchCapabilityInput
): KnowledgeSearchCapability => {
	const { tokenizer } = input;
	const provider =
		input.retrievalProvider ??
		createRetrievalProvider({
			apiKey: input.openRouterApiKey,
			baseURL: input.openRouterBaseURL,
			appURL: input.appURL
		});
	const knowledge = tracedService(
		'KnowledgeRetrieval',
		new KnowledgeRetrieval({
			repository: new KnowledgeIndexRecords(actor, input.db),
			provider: provider.client,
			rerank: provider.rerank,
			models: { embedding: DEFAULT_EMBEDDING_MODEL, query: DEFAULT_SEARCH_QUERY_MODEL },
			encoding: tokenizer,
			chunking: {
				targetTokens: Number(process.env.RETRIEVAL_CHUNK_TOKENS ?? 2400),
				overlapTokens: Number(process.env.RETRIEVAL_CHUNK_OVERLAP_TOKENS ?? 480)
			},
			defer: input.deferEmbedding,
			observer: operationObserver,
			traceContent: input.traceContent
		})
	);
	const toolSearch =
		input.toolSearch ??
		tracedService(
			'ToolSearch',
			new ToolSearch({
				repository: new ToolEmbeddingRecords(input.db),
				provider: provider.client,
				model: DEFAULT_EMBEDDING_MODEL,
				tokens: tokenizer,
				observer: operationObserver,
				traceContent: input.traceContent
			})
		);

	return {
		tokenizer,
		knowledge,
		toolDiscovery: toolSearch,
		connectorToolEmbedding: toolSearch,
		finalize: ({ preferences }) => ({
			inlineContext: tracedService('InlineContextService', new InlineContextService(tokenizer)),
			preferences,
			defaultCompletionModel: normalizeLanguageModelId(
				process.env.OPENROUTER_INLINE_COMPLETION_MODEL ??
					process.env.OPENROUTER_INLINE_MODEL ??
					'deepseek/deepseek-v4-flash'
			),
			completion: createInlineCompletion(
				{
					apiKey: input.openRouterApiKey,
					baseURL: input.openRouterBaseURL,
					appURL: input.appURL
				},
				operationObserver
			),
			observer: operationObserver,
			workflow: workflowObserver,
			admission: tracedService(
				'InlineAdmissionService',
				new InlineAdmissionService(new InlineAttemptRecords(input.db))
			),
			grounding: tracedService(
				'InlineGroundingService',
				new InlineGroundingService(new InlineGroundingRecords(actor, input.db))
			)
		}),
		indexing: new KnowledgeIndexing(knowledge, input.transactionRunner)
	};
};

/** The embedding backlog across every user, which the worker drains as each source's owner. */
export const createEmbeddingBacklog = (db: Database): EmbeddingBacklogController =>
	new EmbeddingBacklog(
		tracedService('IndexBacklogService', new IndexBacklogService(new KnowledgeBacklogRecords(db))),
		tracedService(
			'MaintenanceProgressService',
			new MaintenanceProgressService(new MaintenanceCursorRecords(db))
		)
	);

/** Tool discovery over the catalog's stored embeddings, which belong to no user. */
export const createToolDiscovery = (input: {
	readonly db: Database;
	readonly transactionRunner: TransactionRunner;
	readonly tokenizer: TokenCodec;
	readonly openRouterApiKey: string;
	readonly openRouterBaseURL: string;
	readonly appURL: string;
	readonly traceContent: boolean;
	readonly toolSearch?: ToolSeeding & ToolRanking & ConnectorToolEmbedding;
}): ToolDiscoveryController =>
	new ToolDiscovery(
		input.toolSearch ??
			tracedService(
				'ToolSearch',
				new ToolSearch({
					repository: new ToolEmbeddingRecords(input.db),
					provider: createRetrievalProvider({
						apiKey: input.openRouterApiKey,
						baseURL: input.openRouterBaseURL,
						appURL: input.appURL
					}).client,
					model: DEFAULT_EMBEDDING_MODEL,
					tokens: input.tokenizer,
					observer: operationObserver,
					traceContent: input.traceContent
				})
			),
		input.transactionRunner,
		new AgentToolCatalogService()
	);
