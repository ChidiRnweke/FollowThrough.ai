import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import type { AgentPayloadObject } from '$lib/models/agent/payload';
import type { AgentToolName } from '$lib/models/agent/tool-catalog';
import type { NoteChangeReview, ProseMirrorDocument, ProseMirrorNode } from '$lib/models/notes';
import type { WorkspaceRecord } from '$lib/models/workspace-records';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import type { ChatToolActivity } from '$lib/stores/agent/chat-tools';
import {
	drawioDiagramBuilder,
	madeInStudio,
	noteBuilder,
	projectBuilder,
	testDiagramId,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import ToolApprovalCard from './tool-approval-card.svelte';

/**
 * A note's diagram in an approval. The agent proposes a change to a note, or a new note, whose
 * content embeds a draw.io diagram of the project; the card is the person's only view of what
 * they approve, so it draws the diagram where it sits, as the note does.
 */
const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

/** A diagram the MCP `create_diagram` tool leaves: made in the studio, published, with its SVG. */
const studio = drawioDiagramBuilder(madeInStudio);
const note = noteBuilder({ title: 'Ingest service design' });
const views = createWorkspaceViews(
	new Map(
		(
			[
				{ type: 'projects', value: projectBuilder() },
				{ type: 'notes', value: note },
				{ type: 'diagrams', value: studio }
			] satisfies WorkspaceRecord[]
		).map((record) => [workspaceResourceKey(workspaceRecordIdentity(record)), record])
	)
);

const paragraph = (text: string): ProseMirrorNode => ({
	type: 'paragraph',
	content: [{ type: 'text', text }]
});
const figure = (diagramId: string): ProseMirrorNode => ({ type: 'drawio', attrs: { diagramId } });
const doc = (...content: ProseMirrorNode[]): ProseMirrorDocument => ({ type: 'doc', content });

const reviewed = doc(
	paragraph('The request path.'),
	figure(studio.id),
	paragraph('Each hop retries.')
);

const pending = (
	name: AgentToolName,
	args: AgentPayloadObject,
	noteReview?: NoteChangeReview
): ChatToolActivity => ({
	callId: '00000000-0000-4000-8000-0000000000aa',
	source: 'catalog',
	name,
	arguments: args,
	status: 'approval_required',
	...(noteReview ? { noteReview } : {})
});

/** An `edit_note` whose saved review turns the reviewed note into `result`. */
const editing = (result: ProseMirrorDocument) =>
	pending(
		'edit_note',
		{ noteId: note.id },
		{
			kind: 'prepared',
			change: {
				noteId: note.id,
				base: { revision: note.currentRevision, title: note.title, document: reviewed },
				result: { document: result, plainText: '' },
				operation: { kind: 'replace' }
			}
		}
	);

const show = (tool: ChatToolActivity) =>
	render(ToolApprovalCard, {
		tool,
		drawioEmbeds: views,
		onapprove: () => {},
		onreject: () => {},
		onaskagain: () => {}
	});

describe('An approval of a note change that embeds a project diagram', () => {
	it('draws the diagram where it sits in the proposed note', async () => {
		const screen = show(
			editing(
				doc(
					paragraph('The request path.'),
					figure(studio.id),
					paragraph('A failed hop lands in the dead-letter queue.'),
					paragraph('Each hop retries.')
				)
			)
		);
		await expect
			.element(screen.getByRole('img', { name: 'Preview of Request flow' }).first())
			.toBeVisible();
	});

	it('says so when the proposed note embeds a diagram that does not exist', async () => {
		const screen = show(editing(doc(...reviewed.content!, figure(testDiagramId(9)))));
		await expect.element(screen.getByText('This diagram is not available.')).toBeVisible();
	});
});

describe('An approval of a new note that embeds a project diagram', () => {
	it('draws the diagram where it sits in the new note', async () => {
		const screen = show(
			pending('create_note', {
				projectId: testProjectId(),
				title: 'Ingest runbook',
				markdown: `When ingest backs up, check each hop.\n\n:::drawio {diagramId='${studio.id}'} :::\n\nThen drain the dead-letter queue.`
			})
		);
		await expect
			.element(screen.getByRole('img', { name: 'Preview of Request flow' }))
			.toBeVisible();
	});
});
