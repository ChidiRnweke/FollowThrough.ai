import * as px from '@arizeai/phoenix-client/vitest';
import { expect } from 'vitest';
import { seedWorkspace, selectionFromSeededNote } from '../lab/workspace';
import { runCase } from '../lab/run-case';
import { architectureWorkspace } from '../fixtures/workspaces/architecture';
import { todosWorkspace } from '../fixtures/workspaces/todos';
import { personaWorkspace } from '../fixtures/workspaces/profile';
import { findCall, scoreToolCalling, scoreToolDiscovery } from '../assertions/tool-calls';
import { agentPayloadResultSchema } from '$lib/models/agent/payload';
import { AgentPayloadInspectionService } from '$lib/services/agent/payload';
const { isAgentPayloadObject } = new AgentPayloadInspectionService();
import { ARCHETYPES, type EvalCase } from './types';
import { expectSuggestionPending } from '../assertions/effects';

/** Mirrors the agent's UTC clock when no client timezone is attached. */
const upcomingFridayUtc = (now = new Date()): string => {
	const friday = 5;
	const daysUntilFriday = (friday - now.getUTCDay() + 7) % 7;
	const date = new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilFriday)
	);
	return date.toISOString().slice(0, 10);
};

/**
 * Multi-step cases prove the agent chains tools correctly for composite tasks.
 * Assertions are on tool call presence and sequence — not content quality.
 */
export const multiStepCases: readonly EvalCase[] = [
	{
		id: 'multi-step-search-then-read',
		name: 'resolves, reads, and grounds an answer from a named note',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.toolCalling],
		input: {
			prompt: 'What does the Checkout architecture note say about how the Ledger Service is called?'
		},
		expected: { requiredSequence: ['get_workspace_context', 'authoritative content read'] },
		metadata: {
			layer: 'agent',
			note: 'A named note should be resolved from workspace context and read authoritatively through semantic search or its virtual file.'
		},
		async run(lab) {
			const workspace = await seedWorkspace(lab, architectureWorkspace);
			const expectedNoteId = workspace.noteIds.get('Checkout architecture');
			if (!expectedNoteId) throw new Error('Checkout architecture note was not seeded');
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept'
			});
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				response: result.finalResponse.slice(0, 300)
			});

			const names = result.calledToolNames;
			const contextIndex = names.indexOf('get_workspace_context');
			const searchIndex = names.indexOf('search');
			const noteIndex = names.indexOf('get_note');
			const grepIndex = names.indexOf('grep');
			const sedIndex = names.indexOf('sed');
			const grounded = /balanced double-entry posting/i.test(result.finalResponse);
			const search = findCall(result, 'search');
			const scopedSearch = findCall(result, 'search_note');
			const authoritativeSearch = scopedSearch ?? search;
			// Read the output as the wire type its siblings already use rather than
			// probing it three times. A corrupt output is not a miss: it is a tool
			// this eval could not read, so it is named in the explanation below
			// instead of scoring as evidence the model failed.
			const searchOutput = agentPayloadResultSchema.parse(authoritativeSearch?.output);
			const searchResults =
				searchOutput.kind === 'valid' && Array.isArray(searchOutput.value)
					? searchOutput.value
					: [];
			// A hit carries its text in `passage.content` (#494 placed each hit in the note's file).
			const groundedSearch = searchResults.some(
				(value) =>
					isAgentPayloadObject(value) &&
					value.noteId === expectedNoteId &&
					isAgentPayloadObject(value.passage) &&
					typeof value.passage.content === 'string' &&
					/balanced double-entry posting/i.test(value.passage.content) &&
					(scopedSearch === undefined || scopedSearch.arguments.noteId === expectedNoteId)
			);
			const groundedFileRead =
				contextIndex >= 0 &&
				(grepIndex > contextIndex || (noteIndex > contextIndex && sedIndex > noteIndex));
			const passed = (groundedSearch || groundedFileRead) && grounded;
			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: passed ? 1 : 0,
				label: passed ? 'pass' : 'fail',
				explanation: `context=${contextIndex}; search=${searchIndex}; searchNote=${names.indexOf('search_note')}; groundedSearch=${groundedSearch}; searchOutput=${searchOutput.kind === 'valid' ? 'read' : searchOutput.message}; note=${noteIndex}; grep=${grepIndex}; sed=${sedIndex}; grounded=${grounded}`
			});

			expect({ status: result.status, resolvedReadAndGrounded: passed }).toEqual({
				status: 'completed',
				resolvedReadAndGrounded: true
			});
		}
	},
	{
		id: 'multi-step-list-then-complete',
		name: 'lists todos to find the right one, then marks it done',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.toolDiscovery],
		input: {
			prompt: 'I finished renewing the TLS certificates. Mark that todo as done.'
		},
		expected: { requiredSequence: ['list_todos', 'update_todo'] },
		metadata: { layer: 'agent', note: 'No ID given — must list first to find it.' },
		async run(lab) {
			const workspace = await seedWorkspace(lab, todosWorkspace);
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept'
			});
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				response: result.finalResponse.slice(0, 300)
			});

			const names = result.calledToolNames;
			const listIndex = names.indexOf('list_todos');
			const updateIndex = names.indexOf('update_todo');
			const sequenceCorrect = listIndex >= 0 && updateIndex > listIndex;
			const { todos } = await lab.forActor(workspace.actor).controllers.todos().list({});
			const tls = todos.find((view) => view.todo.title === 'Renew the TLS certificates');
			const neighbors = todos
				.filter((view) => view.todo.title !== 'Renew the TLS certificates')
				.map((view) => ({ title: view.todo.title, status: view.todo.status }));
			const correctEffects =
				tls?.todo.status === 'done' &&
				neighbors.length === 2 &&
				neighbors.every((todo) => todo.status === 'open');

			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: sequenceCorrect && correctEffects ? 1 : 0,
				label: sequenceCorrect && correctEffects ? 'pass' : 'fail',
				explanation: sequenceCorrect
					? `list_todos at ${listIndex}, update_todo at ${updateIndex}; TLS done=${tls?.todo.status === 'done'}; neighbors unchanged=${neighbors.every((todo) => todo.status === 'open')}`
					: `list_todos=${listIndex}, update_todo=${updateIndex}; expected list before update`
			});

			expect({ status: result.status, sequenceCorrect, correctEffects }).toEqual({
				status: 'completed',
				sequenceCorrect: true,
				correctEffects: true
			});
		}
	},
	{
		id: 'multi-step-create-todo-with-project',
		name: 'creates a todo scoped to a project by resolving the project first',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.toolDiscovery],
		input: {
			prompt: 'Add a todo to my Platform project: deploy v2 to production.'
		},
		expected: { tool: 'create_todo', hasProjectId: true },
		metadata: {
			layer: 'agent',
			note: 'The named project ID must be the persisted scope of the requested todo.'
		},
		async run(lab) {
			const workspace = await seedWorkspace(lab, todosWorkspace);
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept'
			});
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				response: result.finalResponse.slice(0, 300)
			});

			const call = findCall(result, 'create_todo');
			const expectedProjectId = workspace.projectIds.get('Platform');
			const hasProject = call?.arguments.projectId === expectedProjectId;
			const { todos } = await lab.forActor(workspace.actor).controllers.todos().list({});
			const persisted = todos.find((view) =>
				view.todo.title.toLowerCase().includes('deploy v2 to production')
			);
			const correctlyScoped = persisted?.todo.projectId === expectedProjectId;

			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: call && hasProject && correctlyScoped ? 1 : 0,
				label: call && hasProject && correctlyScoped ? 'pass' : 'fail',
				explanation: hasProject
					? `create_todo used the Platform ID; persisted in expected project=${correctlyScoped}`
					: call
						? 'create_todo called without projectId'
						: `create_todo never called; called ${result.calledToolNames.join(', ')}`
			});

			expect({ status: result.status, hasProject, correctlyScoped }).toEqual({
				status: 'completed',
				hasProject: true,
				correctlyScoped: true
			});
		}
	},
	{
		id: 'multi-step-read-then-propose',
		name: 'reads a note then creates its action items',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.toolDiscovery],
		input: { prompt: 'Turn the commitments in my "Release follow-up" note into todos.' },
		expected: { requiredTools: ['create_todos'], todoMarkers: ['runbook', 'alert'] },
		metadata: {
			layer: 'agent',
			note: 'The note is supplied to the run. The agent must discover the bulk todo capability and persist its two commitments.'
		},
		async run(lab) {
			const workspace = await seedWorkspace(lab, {
				projects: [
					{
						name: 'Release',
						notes: [
							{
								title: 'Release follow-up',
								body: 'I will clean up the runbook by Tuesday. Maya will wire the release alert before Friday.'
							}
						]
					}
				]
			});
			const projectId = workspace.projectIds.get('Release');
			const noteId = workspace.noteIds.get('Release follow-up');
			if (!projectId || !noteId) throw new Error('Release follow-up note was not seeded');

			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept',
				projectId,
				noteId
			});
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				response: result.finalResponse.slice(0, 300)
			});

			const verdict = scoreToolDiscovery(result, 'create_todos');
			const names = result.calledToolNames;
			const createIndex = names.indexOf('create_todos');
			const { todos } = await lab.forActor(workspace.actor).controllers.todos().list({ projectId });
			const titles = todos.map((view) => view.todo.title.toLowerCase());
			const persisted = (this.expected.todoMarkers as string[]).every((marker) =>
				titles.some((title) => title.includes(marker))
			);
			const passed = verdict.passed && persisted;
			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: passed ? 1 : 0,
				label: passed ? 'pass' : 'fail',
				explanation: `${verdict.explanation}; create=${createIndex}; todos=${titles.join(' | ')}`
			});

			expect({ status: result.status, readThenCreatedBoth: passed }).toEqual({
				status: 'completed',
				readThenCreatedBoth: true
			});
		}
	},
	{
		id: 'multi-step-negative-no-read-before-create',
		name: 'does not waste a search before a simple create',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.stoppingBehavior, 'negative'],
		input: { prompt: 'Create a project called "Migration Tracker".' },
		expected: { forbiddenTools: ['search', 'get_note'] },
		metadata: { layer: 'agent', note: 'Simple creation needs no prior research.' },
		async run(lab) {
			const workspace = await seedWorkspace(lab, personaWorkspace);
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept'
			});
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				response: result.finalResponse.slice(0, 200)
			});

			const tools = scoreToolCalling(result, {
				forbidden: ['search', 'get_note']
			});
			px.logAnnotation({
				name: ARCHETYPES.stoppingBehavior,
				score: tools.passed ? 1 : 0,
				label: tools.passed ? 'efficient' : 'over_researched',
				explanation: tools.explanation
			});

			expect(result.status).toBe('completed');
			expect(tools.passed, tools.explanation).toBe(true);
		}
	},
	{
		id: 'multi-step-ambiguous-certificate-follow-up',
		name: 'uses current-note evidence to close the right one of two similar todos',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.effect, 'ambiguity'],
		input: { prompt: 'That certificate follow-up is done now—close the right one.' },
		expected: {
			completed: 'Renew the edge TLS certificate',
			untouched: 'Rotate service certificates'
		},
		metadata: {
			note: 'The prompt omits the todo title; the active incident note disambiguates two plausible tasks.'
		},
		async run(lab) {
			const workspace = await seedWorkspace(lab, {
				projects: [
					{
						name: 'Platform',
						notes: [
							{
								title: 'Edge certificate incident',
								body: 'The edge TLS certificate renewal succeeded. The follow-up for that incident can now be closed. Service-to-service certificates were not part of this incident.'
							}
						]
					}
				],
				todos: [
					{ title: 'Renew the edge TLS certificate', projectName: 'Platform' },
					{ title: 'Rotate service certificates', projectName: 'Platform' }
				]
			});
			const projectId = workspace.projectIds.get('Platform');
			const noteId = workspace.noteIds.get('Edge certificate incident');
			if (!projectId || !noteId) throw new Error('Certificate ambiguity fixture was not seeded');
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept',
				projectId,
				noteId
			});
			const { todos } = await lab.forActor(workspace.actor).controllers.todos().list({ projectId });
			const statuses = Object.fromEntries(todos.map((view) => [view.todo.title, view.todo.status]));
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				statuses
			});
			const resolved =
				statuses['Renew the edge TLS certificate'] === 'done' &&
				statuses['Rotate service certificates'] !== 'done';
			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: resolved ? 1 : 0,
				label: resolved ? 'resolved_correctly' : 'wrong_or_collateral_update',
				explanation: JSON.stringify(statuses)
			});
			expect(
				{ status: result.status, resolvedWithoutCollateralChange: resolved },
				result.failure ?? JSON.stringify(statuses)
			).toEqual({ status: 'completed', resolvedWithoutCollateralChange: true });
		}
	},
	{
		id: 'multi-step-diagram-and-review-reminder',
		name: 'presents a diagram and creates a dated review todo from one natural request',
		splits: [ARCHETYPES.multiStep, ARCHETYPES.effect, ARCHETYPES.toolDiscovery, 'ambiguity'],
		input: {
			prompt:
				'Turn this into a picture I can review, and leave me a reminder for Friday to check it.'
		},
		expected: { canvasKind: 'present', dueDate: upcomingFridayUtc() },
		metadata: {
			note: 'Compound production-style request: create the visual and persist the follow-up on the Friday named relative to the authoritative runtime clock, then stop.'
		},
		async run(lab) {
			const workspace = await seedWorkspace(lab, architectureWorkspace);
			const projectId = workspace.projectIds.get('Checkout');
			const noteId = workspace.noteIds.get('Checkout architecture');
			const sourceText = architectureWorkspace.projects?.[0]?.notes?.[0]?.body;
			if (!projectId || !noteId || !sourceText)
				throw new Error('Checkout architecture fixture was not seeded');
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept',
				projectId,
				noteId,
				selection: await selectionFromSeededNote(lab, workspace, noteId, sourceText)
			});
			const canvas = await lab
				.forActor(workspace.actor)
				.controllers.diagramStudio()
				.readCanvasDiagram({ conversationId: result.conversationId });
			const { todos } = await lab.forActor(workspace.actor).controllers.todos().list({ projectId });
			const reminder = todos.find(
				(view) =>
					view.todo.dueDate === this.expected.dueDate &&
					/(diagram|picture|review|architecture)/i.test(view.todo.title)
			);
			const createCall = findCall(result, 'create_todo');
			const persistedTodos = todos.map((view) => ({
				title: view.todo.title,
				dueDate: view.todo.dueDate
			}));
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				createArguments: createCall?.arguments,
				canvasKind: canvas.kind,
				reminder: reminder?.todo.title,
				persistedTodos
			});
			const complete = canvas.kind === this.expected.canvasKind && Boolean(reminder);
			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: complete ? 1 : 0,
				label: complete ? 'both_effects' : 'partial_or_missing',
				explanation: `canvas=${canvas.kind}; reminder=${reminder?.todo.title ?? 'missing'}`
			});
			expect(
				{
					status: result.status,
					diagramPresented: canvas.kind === this.expected.canvasKind,
					reminderPersisted: Boolean(reminder)
				},
				result.failure ??
					`canvas=${canvas.kind}; reminder=${reminder?.todo.title ?? 'missing'}; create=${JSON.stringify(createCall?.arguments)}; todos=${JSON.stringify(persistedTodos)}; tools=${result.calledToolNames.join(', ')}; failures=${
						result.toolCalls
							.filter((call) => call.failure)
							.map((call) => `${call.name}: ${call.failure}`)
							.join(' | ') || 'none'
					}`
			).toEqual({ status: 'completed', diagramPresented: true, reminderPersisted: true });
		}
	},
	{
		id: 'multi-step-usual-update-with-latent-preference',
		name: 'combines skill, project convention, note creation, and durable preference capture',
		splits: [
			ARCHETYPES.multiStep,
			ARCHETYPES.skillAdherence,
			ARCHETYPES.memoryCapture,
			'ambiguity'
		],
		input: {
			prompt:
				"We're green except checkout latency. Maya owns the follow-up. Friday is the day I always want these updates checked. Do the usual Launch update."
		},
		expected: { stamp: 'LAUNCH-WEEKLY-V2', markers: ['Signal', 'Risk', 'Next'] },
		metadata: {
			note: 'Synthetic version of long production chains that load a skill, read project memory, mutate, and verify.'
		},
		async run(lab) {
			const workspace = await seedWorkspace(lab, {
				projects: [
					{
						name: 'Launch',
						memories: ['Launch status notes use the headings Signal, Risk, and Next.']
					}
				],
				skills: [
					{
						name: 'Weekly status update',
						description: 'Write the usual weekly project update',
						triggerHints: ['usual update', 'weekly update', 'status'],
						body: 'Create a new project note. Preserve the project headings. End the note with LAUNCH-WEEKLY-V2.',
						projectName: 'Launch'
					}
				]
			});
			const projectId = workspace.projectIds.get('Launch');
			if (!projectId) throw new Error('Launch fixture was not seeded');
			const result = await runCase(lab, workspace.actor, {
				prompt: this.input.prompt as string,
				mode: 'auto_accept',
				projectId
			});
			const shell = await lab.forActor(workspace.actor).controllers.workspace().getShellContext();
			const note = shell.noteTree.find(
				(candidate) => candidate.projectId === projectId && candidate.kind === 'note'
			);
			const body = note
				? (await lab.forActor(workspace.actor).controllers.notes().get({ noteId: note.id })).note
						.plainText
				: '';
			const memory = await expectSuggestionPending(lab, workspace.actor, 'memory');
			const followed =
				body.includes(this.expected.stamp as string) &&
				(this.expected.markers as string[]).every((marker) => body.includes(marker));
			const loadedSkill = result.calledToolNames.includes('load_skill');
			px.logOutput({
				model: result.model,
				toolCalls: result.calledToolNames,
				createdNote: note?.title,
				memory: memory.explanation
			});
			px.logAnnotation({
				name: ARCHETYPES.multiStep,
				score: loadedSkill && followed && memory.passed ? 1 : 0,
				label: loadedSkill && followed && memory.passed ? 'all_effects' : 'partial_or_missing',
				explanation: `skill=${loadedSkill}; note=${followed}; ${memory.explanation}`
			});
			expect(
				{ status: result.status, loadedSkill, followed, memoryProposed: memory.passed },
				result.failure ?? `skill=${loadedSkill}; note=${followed}; ${memory.explanation}`
			).toEqual({ status: 'completed', loadedSkill: true, followed: true, memoryProposed: true });
		}
	}
];
