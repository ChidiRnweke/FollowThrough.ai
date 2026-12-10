import { testClock } from '$lib/testing/workspace/fixtures/domain-builders';
import { AgentSessionRecords } from '$lib/server/repositories/agent/postgres/agent-settings';
import { AgentRunHarnessRecords } from '$lib/server/services/agent/runs/records';
import { RunTransitions } from '$lib/server/services/agent/runs/transitions';
import { RunSignalService } from '$lib/server/services/agent/runs/signals';
import { AgentRunNotificationRecords } from '$lib/server/repositories/agent/postgres/run-notifications';
import { InMemoryRetrievalProvider } from '$lib/testing/knowledge-search/fakes/in-memory-retrieval-provider';
import { type AgentRunId } from '$lib/models/agent';
import {
	AgentSdkHarness,
	type AgentHarnessDependencies
} from '$lib/server/controllers/agent/controller';
import {
	Relationships,
	type RelationshipsDependencies
} from '$lib/server/controllers/relationships/controller';
import * as schema from '$lib/server/db/schema';
import { createTransactionContext } from '$lib/server/db/transaction-context';
import { createNotesCapability } from '$lib/server/factories/capabilities/notes-capability-factory';
import { createSuggestionsCapability } from '$lib/server/factories/capabilities/suggestions-capability-factory';
import {
	AgentRunDecisionRecords,
	AgentRunEventRecords
} from '$lib/server/repositories/agent/postgres/agent-runs';
import { AgentRunRecords } from '$lib/server/repositories/agent/postgres/agent-settings';
import { ConversationRecords } from '$lib/server/repositories/agent/postgres/conversations';
import { KnowledgeIndexRecords } from '$lib/server/repositories/knowledge-search/postgres/search';
import { ProjectRecords } from '$lib/server/repositories/projects/postgres/projects';
import { NoteActionRequests } from '$lib/server/services/agent/runs/note-action-requests';
import { RunSettlements } from '$lib/server/services/agent/runs/settlement';
import { createTestContentIndex } from '$lib/testing/knowledge-search/fixtures/content-index';
import { RelationshipDiscovery } from '$lib/server/services/relationships/discovery';
import { RelationshipRules } from '$lib/server/services/relationships/rules';
import { AgentRunStatusService } from '$lib/services/agent/run-status';
import { RelationshipCandidatesService } from '$lib/services/relationships/candidates';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { agentRulesFixture } from '$lib/testing/agent/fixtures/rules';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import { searchDocumentBuilder } from '$lib/testing/knowledge-search/fixtures/documents';
import { saveNoteDraft } from '$lib/testing/notes/fixtures/saved-draft';
import { storedNote } from '$lib/testing/notes/fixtures/stored-note';
import { InMemoryStructuredRelationshipClient } from '$lib/testing/relationships/fakes/in-memory-pipelines';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, expect, it, vi } from 'vitest';
import { context, seedNote, notifications } from '../database-harness';
const runStatus = new AgentRunStatusService();

const clients: ReturnType<typeof postgres>[] = [];
afterAll(async () => {
	await Promise.all(clients.map((client) => client.end()));
});

const setup = async (suffix: string) => {
	const seeded = await seedNote(suffix);
	const client = postgres(context.url, { max: 4 });
	clients.push(client);
	const { database, transactionRunner } = createTransactionContext(drizzle(client, { schema }));
	const projects = new ProjectRecords(seeded.owner, database);
	const notes = createNotesCapability(seeded.owner, { now: testClock, db: database, projects });
	const suggestions = createSuggestionsCapability(seeded.owner, {
		now: testClock,
		db: database,
		notes: notes.repository,
		anchors: notes.anchors,
		provenance: notes.provenanceRepository
	});
	const text = 'Use OAuth';
	const note = await saveNoteDraft(notes.services.authoring, transactionRunner, seeded.owner, {
		...seeded.note,
		plainText: text,
		document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
	});
	const selection = {
		noteId: note.id,
		revision: note.currentRevision,
		from: 0,
		to: text.length,
		text
	};
	const runs = new AgentRunRecords(seeded.owner, database);
	const events = new AgentRunEventRecords(seeded.owner, database);
	const requests = new NoteActionRequests(
		seeded.owner,
		runs,
		events,
		new ConversationRecords(seeded.owner, database)
	);
	const settlements = new RunSettlements(runs, events);
	const classifier = new InMemoryStructuredRelationshipClient();
	classifier.result = {
		kind: 'prior_decision',
		justification: 'An earlier project decision',
		confidence: 95
	};
	const targetText = 'The team chose OAuth.';
	const target = await storedNote(notes.services.creator, seeded.owner, {
		kind: 'note',
		projectId: seeded.project.id,
		title: 'Earlier decision'
	});
	const savedTarget = await saveNoteDraft(
		notes.services.authoring,
		transactionRunner,
		seeded.owner,
		{
			...target,
			plainText: targetText,
			document: {
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: targetText }] }]
			}
		}
	);
	const vector = Array.from({ length: 3072 }, (_, index) => (index === 0 ? 1 : 0));
	const index = new KnowledgeIndexRecords(seeded.owner, database);
	await index.replaceForNote(target.id, [
		searchDocumentBuilder({
			noteId: target.id,
			projectId: seeded.project.id,
			content: targetText,
			sourceRevision: savedTarget.currentRevision,
			embedding: vector,
			embeddingModel: 'contract-model'
		})
	]);
	const embeddings = new InMemoryRetrievalProvider();
	embeddings.model = 'contract-model';
	embeddings.vectorsByContent.set(text, vector);
	const dependencies: RelationshipsDependencies = {
		...agentToolResultsFixture(),
		workflow: { run: (_name, _context, body) => body() },
		transactionRunner,
		noteActionRequests: requests,
		knowledge: createTestContentIndex(index, 'contract-model', undefined, false, embeddings),
		relationshipClassifier: new RelationshipDiscovery(classifier),
		relationshipRules: new RelationshipRules(),
		relationshipGeneration: { kind: 'model', model: 'test/model' },
		runSettlements: settlements,
		runSignals: new RunSignalService(new AgentRunNotificationRecords(notifications), runs),
		selectionOrigins: notes.selectionOrigins,
		suggestionCreator: suggestions.creator
	};
	const agent = new AgentSdkHarness(
		seeded.owner,
		new WorkspaceCommandRulesService(),
		capabilityDependencies<AgentHarnessDependencies>({
			now: testClock,
			...agentRulesFixture(),
			records: new AgentRunHarnessRecords(
				runs,
				events,
				new AgentRunDecisionRecords(seeded.owner, database),
				new AgentSessionRecords(seeded.owner, database)
			),
			transitions: new RunTransitions(runs, 'web'),
			settlements,
			transactionRunner,
			runSignals: new RunSignalService(new AgentRunNotificationRecords(notifications), runs)
		})
	);
	const controller = new Relationships(new RelationshipCandidatesService(), dependencies);
	const input = { requestId: crypto.randomUUID(), selection };
	const prepare = () =>
		transactionRunner.run(() =>
			requests.prepare({
				requestId: input.requestId,
				context: {
					kind: 'related_notes',
					selection: input.selection,
					generation: dependencies.relationshipGeneration
				}
			})
		);
	const finished = async (runId: AgentRunId) => {
		await vi.waitFor(async () => {
			const run = await runs.findById(runId);
			if (!run || !runStatus.isTerminal(run.status)) throw new Error('Run has not settled');
		});
	};
	return {
		...seeded,
		note,
		input,
		runs,
		events,
		requests,
		classifier,
		agent,
		dependencies,
		controller,
		prepare,
		finished
	};
};

it('commits one related-note search for simultaneous duplicate submissions on separate connections', async () => {
	const state = await setup('13001');
	const [first, second] = await Promise.all([
		state.controller.startSuggestFromSelection(state.input),
		state.controller.startSuggestFromSelection(state.input)
	]);
	await state.finished(first.runId);
	const [counts] =
		await context.client`select (select count(*)::int from agent_runs where user_id = ${state.owner.userId}) as runs, (select count(*)::int from conversations where user_id = ${state.owner.userId}) as conversations, (select count(*)::int from suggestions where user_id = ${state.owner.userId}) as suggestions`;
	expect({ sameRun: first.runId === second.runId, counts }).toEqual({
		sameRun: true,
		counts: { runs: 1, conversations: 1, suggestions: 1 }
	});
});

it('keeps the database free of proposals when cancellation beats the classifier result', async () => {
	const state = await setup('13002');
	const receipt = await state.prepare();
	const gate = Promise.withResolvers<void>();
	state.classifier.completion = gate.promise;
	const execution = state.controller.executeRelatedNoteRun(receipt.runId);
	try {
		await state.classifier.started.promise;
		await state.agent.cancel(receipt.runId);
	} finally {
		gate.resolve();
	}
	await execution;
	const [counts] =
		await context.client`select (select count(*)::int from suggestions where user_id = ${state.owner.userId}) as suggestions, (select count(*)::int from source_anchors where note_id = ${state.note.id}) as anchors`;
	expect({
		status: (await state.runs.findById(receipt.runId))?.status,
		counts
	}).toEqual({ status: 'cancelled', counts: { suggestions: 0, anchors: 0 } });
});

it('rolls back backlink proposals and anchors when the result event fails', async () => {
	const state = await setup('13003');
	const receipt = await state.prepare();
	await context.client`alter table agent_run_events add constraint related_result_failure check (not (event->>'type' = 'workflow_result' and event->>'action' = 'relate')) not valid`;
	try {
		await state.controller.executeRelatedNoteRun(receipt.runId);
		const [counts] =
			await context.client`select (select count(*)::int from suggestions where user_id = ${state.owner.userId}) as suggestions, (select count(*)::int from source_anchors where note_id = ${state.note.id}) as anchors`;
		expect({
			status: (await state.runs.findById(receipt.runId))?.status,
			counts,
			events: (await state.events.replay(receipt.runId, '0')).map((record) =>
				record.kind === 'readable' ? record.event.type : record.kind
			)
		}).toEqual({
			status: 'failed',
			counts: { suggestions: 0, anchors: 0 },
			events: ['run_queued', 'run_started', 'failed']
		});
	} finally {
		await context.client`alter table agent_run_events drop constraint related_result_failure`;
	}
});

it('reconstructs a queued related-note search after its submitting controller has been discarded', async () => {
	const state = await setup('13004');
	const receipt = await state.prepare();
	await new Relationships(
		new RelationshipCandidatesService(),
		state.dependencies
	).resumeQueuedRelatedNoteRun(receipt.runId);
	await state.finished(receipt.runId);
	expect(
		(await state.events.replay(receipt.runId, '0')).flatMap((record) =>
			record.kind === 'readable' && record.event.type === 'workflow_result'
				? [record.event.action]
				: []
		)
	).toEqual(['relate']);
});
