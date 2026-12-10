import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as agents from '@openai/agents';
import { context, trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
	InMemorySpanExporter,
	SimpleSpanProcessor,
	type ReadableSpan
} from '@opentelemetry/sdk-trace-base';
import { OpenAIAgentsInstrumentation } from '@arizeai/openinference-instrumentation-openai-agents';
import { SemanticConventions } from '@arizeai/openinference-semantic-conventions';
import type { InlineSuggestionRequest } from '$lib/models/agent';
import type { BoundaryScope } from '$lib/models/controller-boundary';
import { Diagrams, type DiagramsDependencies } from '$lib/server/controllers/diagrams/controller';
import {
	EmbeddingBacklog,
	KnowledgeIndexing
} from '$lib/server/controllers/knowledge-indexing/controller';
import { instrumentedController } from '$lib/server/factories/controller-instrumentation';
import { controllerSurfaces } from '$lib/server/factories/controller-surfaces';
import { createInlineCompletion } from '$lib/server/factories/inline-completion';
import {
	agentTurnTracer,
	operationObserver,
	traceContextReader,
	traceWorkflow,
	workflowObserver
} from '$lib/server/infrastructure/telemetry/tracing';
import { PromiseClassification } from '$lib/server/repositories/todos/classification';
import { DiagramGenerationRuleService } from '$lib/server/services/diagrams/generation-rules';
import { AgentTurnService } from '$lib/server/services/agent/runs/turns';
import { IndexBacklogService } from '$lib/server/services/knowledge-search/backlog';
import { PromiseDiscovery } from '$lib/server/services/todos/promise-discovery';
import { AgentRunStatusService } from '$lib/services/agent/run-status';
import {
	InMemoryModelProvider,
	InMemoryTextModel
} from '$lib/testing/agent/fakes/in-memory-model-provider';
import { agentSubmissionFixture } from '$lib/testing/agent/fixtures/submission';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import { diagramGenerationFixture } from '$lib/testing/diagrams/fixtures/generation';
import { inlineCompletionProvider } from '$lib/testing/inline-suggestions/fixtures/provider';
import { inlineSuggestionFixture } from '$lib/testing/inline-suggestions/fixtures/context';
import { InMemoryRetrievalProvider } from '$lib/testing/knowledge-search/fakes/in-memory-retrieval-provider';
import { InMemorySearchRepository } from '$lib/testing/knowledge-search/fakes/in-memory-search';
import { createTestContentIndex } from '$lib/testing/knowledge-search/fixtures/content-index';
import { InMemoryMaintenanceProgress } from '$lib/testing/maintenance/fakes/in-memory-maintenance-progress';
import { InMemoryNoteContent } from '$lib/testing/notes/fakes/in-memory-content';
import { InMemorySelectionOrigins } from '$lib/testing/notes/fakes/in-memory-selection-origins';
import { InMemoryProvenanceRecorder } from '$lib/testing/relationships/fakes/in-memory-pipelines';
import { scheduleBuilder } from '$lib/testing/schedules/fixtures/schedules';
import { scheduledRunsFixture } from '$lib/testing/schedules/fixtures/runs';
import { InMemorySuggestions } from '$lib/testing/suggestions/fakes/in-memory-automation';
import {
	promiseExtractionFixture,
	promiseSelection
} from '$lib/testing/todos/fixtures/promise-extraction';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import { InMemoryTransactionRunner } from '$lib/testing/workspace/fakes/in-memory-transaction';
import {
	noteBuilder,
	testActor,
	testNoteId
} from '$lib/testing/workspace/fixtures/domain-builders';
import type { DateTime } from '$lib/models/workspace';
import { embeddingBackfill } from '../../../../worker-tasks';

const exporter = new InMemorySpanExporter();
const sdk = new NodeSDK({
	autoDetectResources: false,
	spanProcessors: [new SimpleSpanProcessor(exporter)],
	logRecordProcessors: [],
	instrumentations: []
});
beforeAll(() => {
	sdk.start();
	// What scripts/otel-instrumentation.js registers: the OpenInference processor for the SDK's
	// own trace. Tracing is on, as in production; the SDK turns it off under NODE_ENV=test.
	new OpenAIAgentsInstrumentation().manuallyInstrument(agents, { exclusiveProcessor: true });
	agents.setTracingDisabled(false);
});
beforeEach(() => exporter.reset());
afterAll(async () => {
	agents.setTracingDisabled(true);
	await sdk.shutdown();
	trace.disable();
	context.disable();
});

const scope: BoundaryScope = { kind: 'actor', userId: testActor().userId };
const quiet = { info() {}, debug() {}, warn() {}, error() {} };
const runStatus = new AgentRunStatusService();

interface PhoenixNode {
	readonly name: string;
	/** `none` for a real root; `missing` for a span whose parent Phoenix never receives. */
	readonly parent: 'none' | 'missing';
	readonly children: readonly Omit<PhoenixNode, 'parent'>[];
}

/**
 * What Phoenix receives of everything exported: the collector keeps only spans that carry an
 * OpenInference kind (`filter/openinference` in otel-collector-config.yaml). Each kept span is
 * placed under its parent when that parent was kept too; a span whose parent was dropped is
 * listed at the top with `parent: 'missing'`, which Phoenix shows as a trace without a root.
 */
const phoenixView = (spans: readonly ReadableSpan[]): readonly PhoenixNode[] => {
	const kept = spans.filter((span) =>
		Boolean(span.attributes[SemanticConventions.OPENINFERENCE_SPAN_KIND])
	);
	const ids = new Set(kept.map((span) => span.spanContext().spanId));
	const ordered = (list: readonly ReadableSpan[]) =>
		[...list].sort(
			(left, right) =>
				left.name.localeCompare(right.name) ||
				left.startTime[0] - right.startTime[0] ||
				left.startTime[1] - right.startTime[1]
		);
	const children = (span: ReadableSpan): PhoenixNode['children'] =>
		ordered(
			kept.filter((child) => child.parentSpanContext?.spanId === span.spanContext().spanId)
		).map((child) => ({ name: child.name, children: children(child) }));
	return ordered(
		kept.filter((span) => !span.parentSpanContext || !ids.has(span.parentSpanContext.spanId))
	).map((span) => ({
		name: span.name,
		parent: span.parentSpanContext ? 'missing' : 'none',
		children: children(span)
	}));
};

const finished = (name: string) => exporter.getFinishedSpans().filter((span) => span.name === name);

/** An agent harness over the agents SDK, with a model that answers in text. */
const sdkHarness = (phase: Parameters<typeof agentSubmissionFixture>[0] = 'running') => {
	const fixture = agentSubmissionFixture(
		phase,
		{},
		{
			turns: new AgentTurnService({
				models: () => new InMemoryModelProvider(new InMemoryTextModel('The memo is drafted.')),
				images: capabilityDependencies({}),
				traceContent: true
			}),
			observeTurn: agentTurnTracer(true),
			traceContext: traceContextReader
		}
	);
	return {
		...fixture,
		controller: instrumentedController(
			'agentHarness',
			fixture.controller,
			controllerSurfaces.agentHarness,
			scope,
			quiet
		)
	};
};

const settled = async (fixture: ReturnType<typeof agentSubmissionFixture>) =>
	vi.waitFor(() => {
		if (fixture.runs.runs.some((run) => !runStatus.isTerminal(run.status)))
			throw new Error('The run has not settled');
		if (finished('Agent workflow').length === 0) throw new Error('The SDK trace has not ended');
	});

describe('an agent turn', () => {
	it('reaches Phoenix as one trace whose root is the turn, with the SDK trace below it', async () => {
		const fixture = sdkHarness();
		await fixture.controller.submit({ requestId: crypto.randomUUID(), input: 'Draft the memo' });
		await settled(fixture);

		expect(phoenixView(exporter.getFinishedSpans())).toEqual([
			{
				name: 'agent.turn',
				parent: 'none',
				children: [
					{
						name: 'Agent workflow',
						children: [{ name: 'FollowThrough Workbench Agent', children: [] }]
					}
				]
			}
		]);
	});

	it('gives the SDK spans the conversation session and the user of the turn', async () => {
		const fixture = sdkHarness();
		await fixture.controller.submit({ requestId: crypto.randomUUID(), input: 'Draft the memo' });
		await settled(fixture);

		const [turn] = finished('agent.turn');
		const [workflow] = finished('Agent workflow');
		expect({
			parent: workflow?.parentSpanContext?.spanId,
			session: workflow?.attributes[SemanticConventions.SESSION_ID],
			user: workflow?.attributes[SemanticConventions.USER_ID]
		}).toEqual({
			parent: turn?.spanContext().spanId,
			session: fixture.runs.runs[0]?.conversationId,
			user: testActor().userId
		});
	});
});

describe('an agent run that parks for approval', () => {
	it('records each turn as its own root in the same session, the resumed one linked to the parked one', async () => {
		const fixture = agentSubmissionFixture(
			'approval',
			{},
			{ observeTurn: agentTurnTracer(true), traceContext: traceContextReader }
		);
		const controller = instrumentedController(
			'agentHarness',
			fixture.controller,
			controllerSurfaces.agentHarness,
			scope,
			quiet
		);
		const receipt = await controller.submit({
			requestId: crypto.randomUUID(),
			input: 'Archive the old note'
		});
		await vi.waitFor(() => {
			if (fixture.runs.runs[0]?.status !== 'awaiting_approval') throw new Error('Not parked');
		});
		fixture.turns.outcome = { type: 'completed', sessionItems: [] };
		await controller.decide({ runId: receipt.runId, callId: 'call-1', decision: 'approve' });
		await vi.waitFor(() => {
			if (fixture.runs.runs[0]?.status !== 'completed') throw new Error('Not resumed');
		});

		const [parked, resumed] = [...finished('agent.turn')].sort(
			(left, right) =>
				left.startTime[0] - right.startTime[0] || left.startTime[1] - right.startTime[1]
		);
		const turn = (span: ReadableSpan | undefined) => ({
			root: span?.parentSpanContext === undefined,
			session: span?.attributes[SemanticConventions.SESSION_ID],
			run: JSON.parse(String(span?.attributes[SemanticConventions.METADATA])).runId,
			input: span?.attributes[SemanticConventions.INPUT_VALUE],
			tags: span?.attributes[SemanticConventions.TAG_TAGS]
		});
		expect({
			parked: turn(parked),
			resumed: turn(resumed),
			separateTraces: parked?.spanContext().traceId !== resumed?.spanContext().traceId,
			resumedFollowsParked: resumed?.links.some(
				(link) => link.context.spanId === parked?.spanContext().spanId
			)
		}).toEqual({
			parked: {
				root: true,
				session: fixture.runs.runs[0]?.conversationId,
				run: receipt.runId,
				input: 'Archive the old note',
				tags: ['agent', 'turn', 'prompt']
			},
			resumed: {
				root: true,
				session: fixture.runs.runs[0]?.conversationId,
				run: receipt.runId,
				input: 'Approved archive_note.',
				tags: ['agent', 'turn', 'approval']
			},
			separateTraces: true,
			resumedFollowsParked: true
		});
	});
});

describe('a scheduled run', () => {
	it('reaches Phoenix as a turn rooted in its own trace', async () => {
		const schedule = scheduleBuilder({ executionMode: 'auto_accept' });
		const fixture = scheduledRunsFixture(
			[schedule],
			'2026-11-17T07:00:20.000Z' as DateTime,
			'running',
			{ observeTurn: agentTurnTracer(true), traceContext: traceContextReader }
		);
		const controller = instrumentedController(
			'agentHarness',
			fixture.controller,
			controllerSurfaces.agentHarness,
			scope,
			quiet
		);
		await controller.runDueSchedule(schedule.id);
		fixture.release();
		await vi.waitFor(() => {
			if (fixture.runs.runs[0]?.status !== 'completed') throw new Error('Not completed');
		});

		expect(phoenixView(exporter.getFinishedSpans())).toEqual([
			{ name: 'agent.turn', parent: 'none', children: [] }
		]);
	});
});

describe('an inline suggestion', () => {
	it('reaches Phoenix as one trace rooted at the suggestion', async () => {
		const provider = await inlineCompletionProvider(
			JSON.stringify({
				model: 'provider-model',
				choices: [
					{
						message: {
							content: JSON.stringify({ replaceBefore: '', replaceAfter: '', text: ' replicas.' })
						},
						finish_reason: 'stop'
					}
				]
			})
		);
		try {
			const fixture = inlineSuggestionFixture({
				observer: operationObserver,
				workflow: workflowObserver,
				completion: createInlineCompletion(
					{
						apiKey: 'local-key',
						baseURL: provider.baseURL,
						appURL: 'https://followthrough.example'
					},
					operationObserver
				)
			});
			fixture.notes.notes = [noteBuilder()];
			const controller = instrumentedController(
				'inlineSuggestions',
				fixture.controller,
				controllerSurfaces.inlineSuggestions,
				scope,
				quiet
			);
			const request: InlineSuggestionRequest = {
				requestId: '00000000-0000-4000-8000-000000000001',
				noteId: testNoteId(),
				revision: 1,
				grounding: 'reuse',
				blockType: 'paragraph',
				headingPath: [],
				currentSection: 'The migration needs more',
				prefix: 'The migration needs more',
				suffix: ''
			};
			await controller.suggest(request, new AbortController().signal);

			expect(phoenixView(exporter.getFinishedSpans())).toEqual([
				{
					name: 'inline.suggestion',
					parent: 'none',
					children: [
						{
							name: 'inline.context',
							children: [{ name: 'retrieval.vector-search', children: [] }]
						},
						{ name: 'inline.generate', children: [] }
					]
				}
			]);
		} finally {
			await provider.close();
		}
	});
});

describe('an indexing pass', () => {
	it('reaches Phoenix as one trace with a span per source and its embedding batches below it', async () => {
		const repository = new InMemorySearchRepository(testActor());
		const client = new InMemoryRetrievalProvider();
		const deferred = createTestContentIndex(repository, client.model, undefined, true, client);
		await deferred.indexNote(noteBuilder({ plainText: 'The keeper oils the lamp gears.' }));
		await deferred.indexNote(
			noteBuilder({
				id: '40000000-0000-4000-8000-000000000002' as never,
				plainText: 'Spare bulbs arrive on the ferry.'
			})
		);
		const transactions = { run: <T>(work: () => Promise<T>) => work() };
		const pass = embeddingBackfill(
			{
				backlog: () =>
					new EmbeddingBacklog(
						new IndexBacklogService(repository),
						new InMemoryMaintenanceProgress()
					),
				indexingFor: (owner) =>
					instrumentedController(
						'knowledgeIndexing',
						new KnowledgeIndexing(
							createTestContentIndex(
								repository,
								client.model,
								undefined,
								false,
								client,
								operationObserver
							),
							transactions
						),
						controllerSurfaces.knowledgeIndexing,
						{ kind: 'actor', userId: owner.userId },
						quiet
					)
			},
			{ intervalMs: 1, maxSourcesPerTick: 10 },
			workflowObserver,
			{ error: () => {}, log: () => {} }
		);
		await pass.run();

		const source = {
			name: 'knowledge_indexing.source',
			children: [{ name: 'embedding.batch', children: [] }]
		};
		expect(phoenixView(exporter.getFinishedSpans())).toEqual([
			{ name: 'knowledge_indexing.pass', parent: 'none', children: [source, source] }
		]);
	});
});

describe('a promise extraction', () => {
	/** Extracts promises through the production classifier against a local provider. */
	const extract = async () => {
		const provider = await inlineCompletionProvider(
			JSON.stringify({
				id: 'extraction-1',
				object: 'chat.completion',
				created: 1,
				model: 'test/model-served',
				choices: [
					{
						index: 0,
						finish_reason: 'stop',
						message: { role: 'assistant', content: JSON.stringify({ promises: [] }) }
					}
				],
				usage: {
					prompt_tokens: 12,
					completion_tokens: 3,
					total_tokens: 15,
					prompt_tokens_details: { cached_tokens: 4 },
					completion_tokens_details: { reasoning_tokens: 2 }
				}
			})
		);
		try {
			const fixture = promiseExtractionFixture();
			fixture.dependencies.workflow = workflowObserver;
			fixture.dependencies.promiseExtractor = new PromiseDiscovery(
				new PromiseClassification('local-key', {
					baseURL: provider.baseURL,
					appURL: 'https://followthrough.example',
					observer: operationObserver
				})
			);
			const controller = instrumentedController(
				'todos',
				fixture.controller,
				controllerSurfaces.todos,
				scope,
				quiet
			);
			await controller.extractPromises({ selection: promiseSelection });
		} finally {
			await provider.close();
		}
	};

	it('reaches Phoenix as one trace whose model call sits under the extraction', async () => {
		await extract();

		expect(phoenixView(exporter.getFinishedSpans())).toEqual([
			{
				name: 'promise.extraction',
				parent: 'none',
				children: [{ name: 'promise.extract', children: [] }]
			}
		]);
	});

	it('records the model call as an LLM span Phoenix can price', async () => {
		await extract();

		const attributes = finished('promise.extract')[0]?.attributes ?? {};
		expect(
			Object.fromEntries(
				[
					'openinference.span.kind',
					'llm.model_name',
					'llm.provider',
					'llm.token_count.prompt',
					'llm.token_count.completion',
					'llm.token_count.total',
					'llm.token_count.prompt_details.cache_read',
					'llm.token_count.completion_details.reasoning'
				].map((key) => [key, attributes[key]])
			)
		).toEqual({
			'openinference.span.kind': 'LLM',
			'llm.model_name': 'test/model-served',
			'llm.provider': 'openrouter',
			'llm.token_count.prompt': 12,
			'llm.token_count.completion': 3,
			'llm.token_count.total': 15,
			'llm.token_count.prompt_details.cache_read': 4,
			'llm.token_count.completion_details.reasoning': 2
		});
	});
});

describe('a diagram turn', () => {
	it('reaches Phoenix as a turn rooted in its own trace', async () => {
		const fixture = diagramGenerationFixture();
		const notes = new InMemoryNoteContent(testActor());
		notes.notes = [noteBuilder({ plainText: 'Service A calls Service B' })];
		const suggestions = new InMemorySuggestions(testActor());
		const provenance = new InMemoryProvenanceRecorder(testActor());
		const diagrams = new Diagrams(
			testActor(),
			capabilityDependencies<DiagramsDependencies>({
				...agentToolResultsFixture(),
				generationRules: new DiagramGenerationRuleService(),
				selectionOrigins: new InMemorySelectionOrigins(notes, provenance),
				...fixture,
				generation: { ...fixture.generation, observeWorkflow: traceWorkflow },
				suggestionCreator: suggestions,
				transactionRunner: new InMemoryTransactionRunner([
					notes,
					provenance,
					suggestions,
					fixture.persistence,
					fixture.conversations
				])
			})
		);
		const controller = instrumentedController(
			'diagrams',
			diagrams,
			controllerSurfaces.diagrams,
			scope,
			quiet
		);
		await controller.generateMermaid({
			selection: {
				noteId: testNoteId(),
				revision: 1,
				from: 0,
				to: 25,
				text: 'Service A calls Service B'
			},
			instruction: 'show dependencies'
		});

		expect(phoenixView(exporter.getFinishedSpans())).toEqual([
			{ name: 'diagram.agent-turn', parent: 'none', children: [] }
		]);
	});
});
