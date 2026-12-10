import { testClock } from '$lib/testing/workspace/fixtures/domain-builders';
import { AgentSessionRecords } from '$lib/server/repositories/agent/postgres/agent-settings';
import { AgentRunHarnessRecords } from '$lib/server/services/agent/runs/records';
import { RunTransitions } from '$lib/server/services/agent/runs/transitions';
import { RunSignalService } from '$lib/server/services/agent/runs/signals';
import { AgentRunNotificationRecords } from '$lib/server/repositories/agent/postgres/run-notifications';
import { ReferenceDiscovery } from '$lib/server/services/references/discovery';
import { AgentRunSettingsService } from '$lib/services/agent/run-settings';
import { type AgentRunId } from '$lib/models/agent';
import type { Url } from '$lib/models/references';
import {
	AgentSdkHarness,
	type AgentHarnessDependencies
} from '$lib/server/controllers/agent/controller';
import {
	References,
	type ReferencesDependencies
} from '$lib/server/controllers/references/controller';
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
import { ProjectRecords } from '$lib/server/repositories/projects/postgres/projects';
import { NoteActionRequests } from '$lib/server/services/agent/runs/note-action-requests';
import { RunSettlements } from '$lib/server/services/agent/runs/settlement';
import { AgentRunStatusService } from '$lib/services/agent/run-status';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { agentRulesFixture } from '$lib/testing/agent/fixtures/rules';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import { saveNoteDraft } from '$lib/testing/notes/fixtures/saved-draft';
import { InMemoryReferencePipeline } from '$lib/testing/relationships/fakes/in-memory-pipelines';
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
	const finder = new InMemoryReferencePipeline();
	finder.candidates = [
		{
			url: 'https://www.rfc-editor.org/rfc/rfc6749' as Url,
			title: 'OAuth standard',
			tier: 'standard',
			relevanceNote: 'Defines OAuth',
			confidence: 95
		}
	];
	const dependencies: ReferencesDependencies = {
		...agentToolResultsFixture(),
		workflow: { run: (_name, _context, body) => body() },
		transactionRunner,
		noteActionRequests: requests,
		referenceClient: finder,
		referenceCandidates: new ReferenceDiscovery(),
		researchSettings: new AgentRunSettingsService(),
		researchOverrides: {},
		referenceModel: 'test/model',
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
	const controller = new References(dependencies);
	const input = { requestId: crypto.randomUUID(), selection };
	const prepare = () =>
		transactionRunner.run(() =>
			requests.prepare({
				requestId: input.requestId,
				context: {
					kind: 'reference_search',
					selection: input.selection,
					model: dependencies.referenceModel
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
		finder,
		agent,
		dependencies,
		controller,
		prepare,
		finished
	};
};

it('commits one reference search for simultaneous duplicate submissions on separate connections', async () => {
	const state = await setup('12901');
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

it('keeps the database free of proposals when cancellation beats the finder result', async () => {
	const state = await setup('12902');
	const receipt = await state.prepare();
	const gate = Promise.withResolvers<void>();
	state.finder.completion = gate.promise;
	const execution = state.controller.executeReferenceRun(receipt.runId);
	try {
		await state.finder.started.promise;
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

it('rolls back reference proposals and anchors when the result event fails', async () => {
	const state = await setup('12903');
	const receipt = await state.prepare();
	await context.client`alter table agent_run_events add constraint reference_result_failure check (not (event->>'type' = 'workflow_result' and event->>'action' = 'reference')) not valid`;
	try {
		await state.controller.executeReferenceRun(receipt.runId);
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
		await context.client`alter table agent_run_events drop constraint reference_result_failure`;
	}
});

it('reconstructs a queued reference search after its submitting controller has been discarded', async () => {
	const state = await setup('12904');
	const receipt = await state.prepare();
	await new References(state.dependencies).resumeQueuedReferenceRun(receipt.runId);
	await state.finished(receipt.runId);
	expect(
		(await state.events.replay(receipt.runId, '0')).flatMap((record) =>
			record.kind === 'readable' && record.event.type === 'workflow_result'
				? [record.event.action]
				: []
		)
	).toEqual(['reference']);
});
