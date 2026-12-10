import { NotFoundError } from '$lib/errors';
import type { WidgetReport } from '$lib/models/widgets';
import type { MemoryEntry } from '$lib/models/memory';
import type { NoteDocumentFile } from '$lib/server/controllers/notes/controller';
import type { SkillInstructions } from '$lib/server/controllers/skills/controller';
import type { Note, NoteId, NoteRevision, NoteSummary } from '$lib/models/notes';
import type { Project, ProjectId } from '$lib/models/projects';
import type { SkillView } from '$lib/models/skills';
import type { Suggestion } from '$lib/models/suggestions';
import type { Todo } from '$lib/models/todos';
import type { User } from '$lib/models/identity';
import type { AgentFileWindow } from '$lib/models/agent-files';
import type {
	CreateDiagramsOutput,
	DiagramWriteOutput,
	ReadProjectDiagramOutput
} from '$lib/models/diagrams';
import type {
	DiagramPreview,
	DiagramPreviewOutcome,
	NotePreview,
	NotePreviewEntry,
	PreviewImage
} from '$lib/models/previews';
import type { RenderedResult } from '$lib/models/agent-tool-protocol';
import type { AgentPayloadObject } from '$lib/models/agent/payload';
import type { WorkspaceMemoryCounts } from '$lib/server/controllers/workspace/controller';

/**
 * Agent-facing projections of domain models.
 *
 * Controllers return DTOs shaped for the UI, which carries fields the model can
 * never use: `userId` is always the acting user, audit timestamps are noise, and
 * internal foreign keys (`provenanceId`, `replacesEntryId`) name rows the agent
 * cannot address. Every one of those tokens is paid for on each call and dilutes
 * the fields that do matter.
 *
 * Two rules decide what survives:
 *  - Keep an `id` whenever the agent can act on the thing later; drop ids it can
 *    only echo back.
 *  - Keep a timestamp only where it carries meaning the agent reasons about
 *    (a due date), never as provenance.
 *
 * These are applied at the tool boundary only. Controllers and the UI are
 * untouched, so slimming a tool cannot change what the app renders.
 */

import type {
	MemoryProjection,
	ProjectProjection,
	NoteSummaryProjection,
	NoteWriteProjection,
	TodoWriteProjection,
	NoteRevisionProjection,
	TodoProjection,
	UserProjection,
	SuggestionProjection,
	NoteViewProjection,
	NoteTreeNodeProjection,
	WorkspaceProjectProjection,
	SkillViewProjection,
	ResolvedNoteView
} from '$lib/models/agent-tool-views';

export const projectMemory = (entry: MemoryEntry): MemoryProjection => {
	return {
		id: entry.id,
		content: entry.content,
		// Only meaningful when listing across scopes; user-scope entries omit it.
		...(entry.projectId ? { projectId: entry.projectId } : {}),
		createdAt: entry.createdAt
	};
};
export const projectProject = (project: Project): ProjectProjection => {
	return {
		id: project.id,
		name: project.name,
		createdAt: project.createdAt
	};
};
/**
 * Structure only. The tree is for navigation — the agent picks an id and calls
 * `get_note` for content.
 *
 * Worth stating plainly: the declared type here is already `NoteSummary`, a
 * `Pick<Note, …>` that excludes `document` and `plainText`. The repository still
 * returns whole rows, and TypeScript only narrows the static type — it does not
 * strip fields at runtime, and `JSON.stringify` serialises whatever is actually
 * there. So every note body was being shipped twice on every call despite a type
 * that said otherwise. Constructing the object explicitly is what makes the
 * declared shape true on the wire.
 */

export const projectNoteSummary = (note: NoteSummary): NoteSummaryProjection => {
	return {
		id: note.id,
		title: note.title,
		kind: note.kind,
		projectId: note.projectId,
		...(note.parentId ? { parentId: note.parentId } : {}),
		...(note.isPinned ? { isPinned: true as const } : {}),
		createdAt: note.createdAt
	};
};
export const projectNoteWrite = (
	note: Pick<Note, 'id' | 'title' | 'currentRevision'>
): NoteWriteProjection => {
	return {
		noteId: note.id,
		title: note.title,
		currentRevision: note.currentRevision
	};
};
export const projectTodoWrite = (todo: Todo): TodoWriteProjection => {
	return {
		todoId: todo.id,
		title: todo.title,
		status: todo.status
	};
};
export const projectNoteRevision = (revision: NoteRevision): NoteRevisionProjection => {
	return {
		revisionId: revision.id,
		noteId: revision.noteId,
		revision: revision.revision,
		title: revision.title,
		createdAt: revision.createdAt
	};
};
export const projectTodo = (todo: Todo): TodoProjection => {
	return {
		id: todo.id,
		title: todo.title,
		status: todo.status,
		// Whether this is the user's own commitment or one they are waiting on is
		// exactly the distinction the agent is asked about; it stays.
		responsibility: todo.responsibility,
		...(todo.description ? { description: todo.description } : {}),
		...(todo.waitingOn ? { waitingOn: todo.waitingOn } : {}),
		// A due date is something the agent reasons about; audit stamps are not.
		...(todo.dueDate ? { dueDate: todo.dueDate } : {}),
		projectId: todo.projectId,
		...(todo.linkedNoteId ? { linkedNoteId: todo.linkedNoteId } : {}),
		createdAt: todo.createdAt
	};
};
/** The agent never addresses the user by id, only refers to them. */

export const projectUser = (user: User): UserProjection => {
	return {
		displayName: user.displayName,
		email: user.email
	};
};
export const projectSuggestion = (suggestion: Suggestion): SuggestionProjection => {
	return {
		...(suggestion.noteId ? { noteId: suggestion.noteId } : {}),
		id: suggestion.id,
		kind: suggestion.kind,
		status: suggestion.status,
		...(suggestion.confidence === undefined ? {} : { confidence: suggestion.confidence }),
		payload: suggestion.payload,
		createdAt: suggestion.createdAt
	};
};
/**
 * The agent's read surface for a note. Its body points at the same Markdown the
 * write tools anchor against; the ProseMirror `document` and the redundant
 * `plainText` are storage formats the model never uses, so they stay off the
 * wire. Constructed explicitly (see {@link projectNoteSummary}) so the
 * declared shape is true on the wire.
 */

export const projectNoteView = (
	view: ResolvedNoteView,
	body: AgentFileWindow
): NoteViewProjection => {
	return {
		noteId: view.note.id,
		title: view.note.title,
		body,
		etag: view.etag,
		backlinks: view.backlinks,
		references: view.references,
		// Only the diagrams made from this note, not every diagram it embeds: the body already names
		// each embed, `preview_note` reports how each one renders, and a full record per figure
		// (source and SVG) would grow this result with every figure the note shows.
		diagrams: view.diagrams.filter((diagram) => diagram.sourceNoteId === view.note.id),
		todos: view.todos,
		pendingSuggestions: view.pendingSuggestions
	};
};
/**
 * The agent's read surface for a skill. The body is Markdown, matching the
 * write tools' anchor text; `isEnabled` already filtered the finder, so it is
 * never returned. The underlying `note` (ProseMirror `document`, revisions)
 * and `usages` telemetry stay off the wire.
 */

export const projectSkillView = (
	view: SkillView<Note>,
	instructions: string
): SkillViewProjection => {
	return {
		noteId: view.skill.note.id,
		name: view.skill.note.title,
		description: view.skill.description,
		triggerHints: view.skill.triggerHints,
		instructions
	};
};

/**
 * A project's notes as a tree, siblings in their visible order (`position`), so a reader never
 * rebuilds the hierarchy from `parentId` links. An entry whose parent is not in the list (never
 * expected: the reader returns whole active projects) stays visible at the root rather than
 * disappearing with its missing parent.
 */
const noteTree = (notes: readonly NoteSummary[]): readonly NoteTreeNodeProjection[] => {
	const present = new Set(notes.map((note) => note.id));
	const children = new Map<NoteId | undefined, NoteSummary[]>();
	for (const note of [...notes].sort((left, right) => left.position - right.position)) {
		const parent =
			note.parentId !== undefined && present.has(note.parentId) ? note.parentId : undefined;
		children.set(parent, [...(children.get(parent) ?? []), note]);
	}
	const level = (parent: NoteId | undefined): readonly NoteTreeNodeProjection[] =>
		(children.get(parent) ?? []).map((note) => {
			const node = {
				id: note.id,
				title: note.title,
				...(note.isPinned ? { isPinned: true as const } : {}),
				createdAt: note.createdAt
			};
			return note.kind === 'folder'
				? { kind: 'folder', ...node, children: level(note.id) }
				: { kind: 'note', ...node };
		});
	return level(undefined);
};

/** The controller counts every project it lists, so a missing count is a defect, not zero. */
const memoryCountOf = (memory: WorkspaceMemoryCounts, projectId: ProjectId): number => {
	const count = memory.projects.get(projectId);
	if (count === undefined) throw new Error(`No memory count for project ${projectId}`);
	return count;
};

/**
 * The workspace at a glance: structure only, because the agent calls get_note for content.
 * Memory counts say up front which `list_*_memory` calls would come back empty.
 */
export const workspaceContext = <Skills>(shell: {
	readonly user: User;
	readonly projects: readonly Project[];
	readonly noteTree: readonly NoteSummary[];
	readonly skills: Skills;
	readonly pendingSuggestionCount: number;
	readonly memory: WorkspaceMemoryCounts;
}) => ({
	user: projectUser(shell.user),
	userMemoryCount: shell.memory.user,
	projects: shell.projects.map((project): WorkspaceProjectProjection => ({
		...projectProject(project),
		memoryCount: memoryCountOf(shell.memory, project.id),
		notes: noteTree(shell.noteTree.filter((note) => note.projectId === project.id))
	})),
	skills: shell.skills,
	pendingSuggestionCount: shell.pendingSuggestionCount
});

export const noteView = (read: NoteDocumentFile): NoteViewProjection =>
	projectNoteView(read.view, read.body);

/**
 * A written note with its ETag. The ETag survives the projection: publish_note takes it as an
 * argument, and restoring a version is the step most likely to be followed by publishing it.
 */
export const writtenWithEtag = (written: {
	readonly note: Pick<Note, 'id' | 'title' | 'currentRevision'>;
	readonly etag: string;
}) => ({ ...projectNoteWrite(written.note), etag: written.etag });

export const skillView = (loaded: SkillInstructions): SkillViewProjection =>
	projectSkillView(loaded.view, loaded.instructions);

/** A project diagram as the virtual file the agent reads its source from. */
/** A saved diagram as the model reads it: its labels, its file path and, for draw.io, its publication. */
export const diagramFile = (diagram: ReadProjectDiagramOutput) => ({
	id: diagram.id,
	kind: diagram.kind,
	...(diagram.title ? { title: diagram.title } : {}),
	labels: diagram.labels,
	path: `/projects/${diagram.projectId}/diagrams/${diagram.id}.${diagram.kind === 'mermaid' ? 'mmd' : 'drawio'}`,
	...(diagram.kind === 'drawio' ? { publication: diagram.publication } : {})
});

export const revokedConnection = (connection: {
	readonly id: string;
	readonly clientName: string;
}) => ({
	connectionId: connection.id,
	clientName: connection.clientName,
	revoked: true as const
});

export const foundArtifact = <Artifact>(artifact: Artifact | undefined): Artifact => {
	if (artifact === undefined) throw new NotFoundError('Artifact not found');
	return artifact;
};

export const deletedArtifact = (artifact: { readonly id: string; readonly title: string }) => ({
	artifactId: artifact.id,
	title: artifact.title,
	deleted: true as const
});

export const exportSettings = <Input extends { readonly projectId: ProjectId }>(
	input: Input
): Omit<Input, 'projectId'> => {
	const { projectId: _projectId, ...settings } = input;
	return settings;
};

/**
 * Creating saves the diagram in its project; only a reviewed note edit shows it in a note
 * (ADR 0003), so the result hands back the embed line and names that edit, as
 * {@link createdWidget} does.
 */
/**
 * What a widget shows, as an agent reads it after writing or reading one: a line per element a
 * person sees, and the faults a person would notice. An agent cannot open the widget, and a
 * widget whose reads find nothing looked "shown" to every check it could make before. When the
 * report cannot be read after a write, the widget is still saved, and the agent is told not to
 * make it again; after a read or a note preview, nothing was made, so it is only told why.
 */
export const widgetShows = (report: WidgetReport, after: 'write' | 'read'): AgentPayloadObject =>
	report.kind === 'failure'
		? {
				report:
					after === 'write'
						? `The widget is saved, but what it shows could not be read: ${report.reason}. Do not create it again; read it with read_widget.`
						: `What this widget shows could not be read: ${report.reason}.`
			}
		: {
				shows: report.shows.elements.map(
					(entry) => `${entry.element} (${entry.type}): ${entry.shows}`
				),
				...(report.shows.findings.length > 0
					? { problems: report.shows.findings.map((entry) => entry.says) }
					: {})
			};

/** The line that shows a diagram in a note. Single quotes, for the reason `createdWidget` gives. */
const drawioEmbed = (output: DiagramWriteOutput) =>
	`:::drawio {diagramId='${output.diagramId}'} :::`;

export const createdDiagram = (output: DiagramWriteOutput) => {
	return {
		...output,
		embed: drawioEmbed(output),
		nextActions: [
			{
				tool: 'edit_note' as const,
				reason:
					'If the user asked for the diagram in a note, insert the embed line on its own line in that note before you finish.'
			}
		]
	};
};

/** Several new diagrams, each with its embed line, in the order they were given. */
export const createdDiagrams = (output: CreateDiagramsOutput) => ({
	diagrams: output.diagrams.map((diagram) => ({ ...diagram, embed: drawioEmbed(diagram) })),
	nextActions: [
		{
			tool: 'edit_note' as const,
			reason:
				'If the user asked for these diagrams in a note, insert each embed line on its own line with one edit_note call that carries several edits.'
		}
	]
});

/**
 * Creating saves the widget in the project; only a reviewed note edit shows it in a note
 * (ADR 0003), so the result names that edit rather than performing it.
 */
export const createdWidget = (
	widget: { readonly id: string; readonly title: string },
	noteId: NoteId | undefined
) => {
	// Single quotes parse the same as double ones, and need no escaping inside the JSON
	// arguments of the edit_note call that inserts the line. An unescaped double quote
	// there fails the whole run as malformed tool arguments.
	const embed = `:::widgetNode {widgetId='${widget.id}'} :::`;
	return {
		widgetId: widget.id,
		title: widget.title,
		embed,
		nextActions: [
			noteId
				? {
						tool: 'edit_note' as const,
						noteId,
						reason: `The widget is not in the note yet. Call edit_note on note ${noteId} now and insert ${embed} on its own line where the user asked for it.`
					}
				: {
						tool: 'edit_note' as const,
						reason:
							'If the user asked for the widget in a note, insert the embed line on its own line in that note before you finish.'
					}
		]
	};
};

/** One drawing's place in a report: the image it became, by position, or why it did not. */
const drawing = (
	outcome: DiagramPreviewOutcome,
	images: PreviewImage[]
): { status: 'render_failed'; message: string } | { status: 'rendered'; image: number } => {
	if (outcome.kind === 'failure')
		return { status: 'render_failed' as const, message: outcome.message };
	images.push(outcome.image);
	return { status: 'rendered' as const, image: images.length };
};

/** A diagram preview as an MCP host reads it: the report, and the one image it names. */
export const diagramPreviewResult = (preview: DiagramPreview): RenderedResult => {
	const images: PreviewImage[] = [];
	return {
		report: {
			diagramId: preview.diagramId,
			kind: preview.kind,
			...(preview.title ? { title: preview.title } : {}),
			...(preview.kind === 'drawio' ? { published: preview.published } : {}),
			...drawing(preview.outcome, images)
		},
		images
	};
};

const EMBED_ADVICE = {
	unavailable:
		'Nothing shows here: the id names no diagram or widget in this note’s project. Replace the embed with one a create tool returned, using edit_note.',
	trashed:
		'Nothing shows here: the embedded item is in the trash. Ask the user before restoring it.',
	unidentified:
		'Nothing shows here: the embed names no valid id. Replace it with the embed line a create tool returned, using edit_note.',
	codeBlock:
		'This shows as code, not as a diagram. Pass the XML to create_diagram, then replace this code block with the embed line it returns, using edit_note.'
} as const;

const noteEntry = (entry: NotePreviewEntry, images: PreviewImage[]): AgentPayloadObject => {
	switch (entry.kind) {
		case 'drawio': {
			const { resolution } = entry;
			if (resolution.kind !== 'drawn')
				return {
					kind: 'drawio',
					diagramId: entry.diagramId,
					status: resolution.kind,
					advice: EMBED_ADVICE[resolution.kind]
				};
			return {
				kind: 'drawio',
				diagramId: entry.diagramId,
				...(resolution.title ? { title: resolution.title } : {}),
				published: resolution.published,
				...drawing(resolution.outcome, images)
			};
		}
		case 'mermaid':
			return { kind: 'mermaid', ...drawing(entry.outcome, images) };
		case 'widget':
			return entry.outcome.kind === 'resolved'
				? {
						kind: 'widget',
						widgetId: entry.widgetId,
						// A widget shows even with faults; its problems say what a person sees wrong.
						status:
							entry.outcome.report.kind === 'shows' &&
							entry.outcome.report.shows.findings.length === 0
								? 'shown'
								: 'shown_with_problems',
						title: entry.outcome.title,
						...widgetShows(entry.outcome.report, 'read')
					}
				: {
						kind: 'widget',
						widgetId: entry.widgetId,
						status: entry.outcome.kind,
						advice: EMBED_ADVICE[entry.outcome.kind]
					};
		case 'unidentified_embed':
			return { kind: entry.embed, status: 'unidentified', advice: EMBED_ADVICE.unidentified };
		case 'drawio_code_block':
			return {
				kind: 'code_block',
				...(entry.language ? { language: entry.language } : {}),
				status: 'shows_as_code',
				advice: EMBED_ADVICE.codeBlock
			};
	}
};

/** A note preview as an MCP host reads it: each embed in order, naming its image by position. */
export const notePreviewResult = (preview: NotePreview): RenderedResult => {
	const images: PreviewImage[] = [];
	const embeds = preview.entries.map((entry) => noteEntry(entry, images));
	return {
		report: {
			noteId: preview.noteId,
			title: preview.title,
			embeds,
			images: images.length
		},
		images
	};
};
