import type {
	TodoSuggestion,
	SuggestionLifecycle,
	MemorySuggestion
} from '$lib/models/suggestions';
import type { ActorContext, User, UserId } from '$lib/models/identity';
import type { ShellContext } from '$lib/models/workspace-views';
import type {
	AgentPreferences,
	AgentRunId,
	AgentRunSnapshot,
	ConversationId,
	RunAgentInput,
	UnpreparedAgentRun
} from '$lib/models/agent';
import type { AppContextSnapshotV1, DateTime } from '$lib/models/workspace';
import type { MemoryEntry, MemoryEntryId } from '$lib/models/memory';
import type { Note, NoteId, NoteRevision, NoteRevisionId } from '$lib/models/notes';
import type { DiagramId, DrawioDiagram, MermaidDiagram } from '$lib/models/diagrams';
import type { Project, ProjectId } from '$lib/models/projects';
import type { ProvenanceId, SourceAnchor, SourceAnchorId } from '$lib/models/provenance';
import type { SuggestionId } from '$lib/models/suggestions';
import type { Todo, TodoId } from '$lib/models/todos';

const id = (kind: number, value: number): string =>
	`00000000-0000-4000-8${String(kind).padStart(3, '0')}-${String(value).padStart(12, '0')}`;

export const testNow = '2026-07-11T09:00:00.000Z' as DateTime;
/** The fixed clock tests inject wherever production passes the process clock. */
export const testClock = (): DateTime => testNow;

export const testActor = (value = 1): ActorContext => ({ userId: id(1, value) as UserId });
export const testProjectId = (value = 1): ProjectId => id(2, value) as ProjectId;
export const testNoteId = (value = 1): NoteId => id(3, value) as NoteId;
export const testSuggestionId = (value = 1): SuggestionId => id(4, value) as SuggestionId;
export const testTodoId = (value = 1): TodoId => id(5, value) as TodoId;
export const testProvenanceId = (value = 1): ProvenanceId => id(6, value) as ProvenanceId;
export const testAnchorId = (value = 1): SourceAnchorId => id(7, value) as SourceAnchorId;
export const testMemoryEntryId = (value = 1): MemoryEntryId => id(8, value) as MemoryEntryId;
export const testNoteRevisionId = (value = 1): NoteRevisionId => id(9, value) as NoteRevisionId;
export const testDiagramId = (value = 1): DiagramId => id(10, value) as DiagramId;
export const testConversationId = (value = 1): ConversationId => id(11, value) as ConversationId;
export const testAgentRunId = (value = 1): AgentRunId => id(12, value) as AgentRunId;

export const runAgentInputBuilder = (
	overrides: Omit<Partial<RunAgentInput>, 'conversationId'> & {
		readonly conversationId?: ConversationId;
	} = {}
): RunAgentInput => {
	const { conversationId = testConversationId(), ...rest } = overrides;
	return { conversationId, prompt: 'Help', ...rest };
};

export const projectBuilder = (overrides: Partial<Project> = {}): Project => ({
	id: testProjectId(),
	userId: testActor().userId,
	name: 'Project Alpha',
	role: 'workspace',
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

/** A queued chat run that has not yet resolved its context. */
export const agentRunBuilder = (
	overrides: Partial<UnpreparedAgentRun> = {}
): UnpreparedAgentRun => ({
	kind: 'agent',
	id: testAgentRunId(),
	userId: testActor().userId,
	conversationId: testConversationId(),
	model: 'openai/test-model',
	executionMode: 'approval_required',
	status: 'queued',
	requestId: 'request-1',
	pendingDecisions: [],
	inputSnapshot: runAgentInputBuilder(),
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

export const agentRunSnapshotBuilder = (
	run: Partial<UnpreparedAgentRun> = {}
): AgentRunSnapshot => ({ run: agentRunBuilder(run), latestCursor: '0', pendingDecisions: [] });

export const agentPreferencesBuilder = (
	overrides: Partial<AgentPreferences> = {}
): AgentPreferences => ({
	userId: testActor().userId,
	executionMode: 'approval_required',
	inlineSuggestionsEnabled: true,
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

export const userBuilder = (overrides: Partial<User> = {}): User => ({
	id: testActor().userId,
	email: 'ada@example.test',
	displayName: 'Ada',
	role: 'USER',
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

/** The app shell a signed-in user sees, empty unless a test gives it projects or notes. */
export const shellContextBuilder = (overrides: Partial<ShellContext> = {}): ShellContext => ({
	user: userBuilder(),
	projects: [],
	noteTree: [],
	skills: [],
	pendingSuggestionCount: 0,
	pendingMemoryNotifications: [],
	...overrides
});

export const noteBuilder = (overrides: Partial<Note> = {}): Note => ({
	id: testNoteId(),
	userId: testActor().userId,
	projectId: testProjectId(),
	kind: 'note',
	position: 0,
	title: 'Architecture note',
	document: { type: 'doc', content: [] },
	plainText: '',
	currentRevision: 1,
	publishedRevision: 0,
	isPinned: false,
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

export const noteRevisionBuilder = (overrides: Partial<NoteRevision> = {}): NoteRevision => ({
	id: testNoteRevisionId(),
	noteId: testNoteId(),
	revision: 1,
	title: 'Architecture note',
	document: { type: 'doc', content: [] },
	plainText: '',
	createdAt: testNow,
	...overrides
});

export const todoBuilder = (overrides: Partial<Todo> = {}): Todo => {
	const fields = {
		id: testTodoId(),
		userId: testActor().userId,
		projectId: testProjectId(),
		title: 'Send the design',
		responsibility: 'mine' as const,
		createdAt: testNow,
		updatedAt: testNow,
		...overrides
	};
	const status = overrides.status ?? 'open';
	return status === 'done'
		? { ...fields, status, completedAt: overrides.completedAt ?? testNow }
		: { ...fields, status, completedAt: undefined };
};

const suggestionLifecycle = (
	overrides: Partial<SuggestionLifecycle>,
	artifactId: string
): SuggestionLifecycle => {
	const status = overrides.status ?? 'proposed';
	switch (status) {
		case 'proposed':
			return { status };
		case 'accepted':
		case 'reverted':
			return {
				status,
				decidedAt: overrides.decidedAt ?? testNow,
				appliedArtifactId: overrides.appliedArtifactId ?? artifactId
			};
		case 'rejected':
		case 'expired':
			return { status, decidedAt: overrides.decidedAt ?? testNow };
	}
};

export const suggestionBuilder = (overrides: Partial<TodoSuggestion> = {}): TodoSuggestion => {
	const { status, decidedAt, appliedArtifactId, ...fields } = overrides;
	void status;
	void decidedAt;
	void appliedArtifactId;
	return {
		id: testSuggestionId(),
		userId: testActor().userId,
		noteId: testNoteId(),
		kind: 'todo',
		payload: {
			projectId: testProjectId(),
			title: 'Send the design',
			responsibility: 'mine'
		},
		provenanceId: testProvenanceId(),
		sourceAnchorId: testAnchorId(),
		isAutoAccepted: false,
		createdAt: testNow,
		updatedAt: testNow,
		...fields,
		...suggestionLifecycle(overrides, testTodoId())
	};
};

export const memorySuggestionBuilder = (
	overrides: Partial<MemorySuggestion> = {}
): MemorySuggestion => {
	const { status, decidedAt, appliedArtifactId, ...fields } = overrides;
	void status;
	void decidedAt;
	void appliedArtifactId;
	return {
		id: testSuggestionId(),
		userId: testActor().userId,
		kind: 'memory',
		payload: {
			scope: 'user',
			operation: 'add',
			content: 'Always answer in English.'
		},
		provenanceId: testProvenanceId(),
		isAutoAccepted: false,
		createdAt: testNow,
		updatedAt: testNow,
		...fields,
		...suggestionLifecycle(overrides, testMemoryEntryId())
	};
};

export const memoryEntryBuilder = (overrides: Partial<MemoryEntry> = {}): MemoryEntry => ({
	id: testMemoryEntryId(),
	userId: testActor().userId,
	projectId: testProjectId(),
	content: 'The staging environment uses the shared Postgres cluster.',
	shareWithAgents: true,
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

export const anchorBuilder = (overrides: Partial<SourceAnchor> = {}): SourceAnchor => ({
	id: testAnchorId(),
	noteId: testNoteId(),
	quote: 'Send',
	revision: 1,
	createdAt: testNow,
	...overrides,
	from: overrides.from ?? 0,
	to: overrides.to ?? 4
});

export const appContextBuilder = (
	overrides: Partial<AppContextSnapshotV1> = {}
): AppContextSnapshotV1 => ({
	version: 1,
	capturedAt: testNow,
	client: { locale: 'en-GB', timeZone: 'Europe/Brussels', localDate: '2026-07-11', layout: 'wide' },
	surface: { kind: 'project', presentation: 'full_page' },
	currentProject: { id: testProjectId(), name: 'Project Alpha' },
	recentInteractions: [],
	...overrides
});

/**
 * Where a diagram came from, which decides whether it names a note. A diagram made from a
 * note (generated from a selection, or accepted from a suggestion) records that note. A studio
 * diagram, written in a project conversation or by an MCP client, belongs to its project only:
 * a note shows it through an embed in its document, never through `sourceNoteId`. Both are
 * common, so every diagram fixture names its origin.
 */
export type DiagramFixtureOrigin =
	{ readonly kind: 'note'; readonly noteId: NoteId } | { readonly kind: 'studio' };
export const madeFromNote = (noteId: NoteId = testNoteId()): DiagramFixtureOrigin => ({
	kind: 'note',
	noteId
});
export const madeInStudio: DiagramFixtureOrigin = { kind: 'studio' };
const originFields = (origin: DiagramFixtureOrigin): { readonly sourceNoteId?: NoteId } =>
	origin.kind === 'note' ? { sourceNoteId: origin.noteId } : {};

export const diagramBuilder = (
	origin: DiagramFixtureOrigin,
	overrides: Partial<Omit<MermaidDiagram, 'sourceNoteId'>> = {}
): MermaidDiagram => ({
	id: testDiagramId(),
	userId: testActor().userId,
	projectId: testProjectId(),
	...originFields(origin),
	kind: 'mermaid',
	source: 'flowchart LR\nA --> B',
	searchableText: 'Service A calls Service B',
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});

/** A published draw.io diagram, with the preview its publication stored. */
export const drawioDiagramBuilder = (
	origin: DiagramFixtureOrigin,
	overrides: Partial<Omit<DrawioDiagram, 'sourceNoteId'>> = {}
): DrawioDiagram => ({
	id: testDiagramId(),
	userId: testActor().userId,
	projectId: testProjectId(),
	...originFields(origin),
	kind: 'drawio',
	title: 'Request flow',
	source: '<mxfile><diagram id="flow"><mxGraphModel><root /></mxGraphModel></diagram></mxfile>',
	renderedSvg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Request flow</text></svg>',
	searchableText: 'Gateway Queue Worker',
	currentRevision: 1,
	publishedRevision: 1,
	publishedAt: testNow,
	createdAt: testNow,
	updatedAt: testNow,
	...overrides
});
