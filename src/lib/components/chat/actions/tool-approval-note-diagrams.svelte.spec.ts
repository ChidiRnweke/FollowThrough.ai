import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import { recordingNoteBodies } from '$lib/testing/agent/fixtures/note-bodies';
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
import ToolApprovalGroup from './tool-approval-group.svelte';

/**
 * A note's diagram in an approval. The agent proposes a change to a note, or a new note, whose
 * content embeds a draw.io diagram of the project; the card is the person's only view of what
 * they approve, so it draws the diagram where it sits, as the note does.
 */
const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

/** A diagram the MCP `create_diagram` tool leaves: made in the studio, published, with its SVG. */
const studio = drawioDiagramBuilder(madeInStudio, {
	// Taller than any capped pane, as a real figure can be.
	renderedSvg:
		'<svg xmlns="http://www.w3.org/2000/svg" width="600px" height="400px" viewBox="0 0 600 400"><rect width="600" height="400" fill="#dae8fc"/></svg>'
});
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
		noteBodies: recordingNoteBodies().bodies,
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

	// The compact card caps each half at 160px. A full-size figure there showed a slice of the
	// drawing with its title and frame cut off.
	it('draws the whole diagram inside the compact pane that holds it', async () => {
		show(
			editing(
				doc(
					paragraph('The request path.'),
					figure(studio.id),
					paragraph('A failed hop lands in the dead-letter queue.'),
					paragraph('Each hop retries.')
				)
			)
		);
		// As the pane opens, unscrolled: the card's title row and the whole drawing lie inside it.
		const fits = () => {
			const drawing = document.querySelector<HTMLElement>('img[alt="Preview of Request flow"]');
			// The pane is the side of the comparison: its label and the body that scrolls under it.
			const pane = drawing?.closest('.note-diff-pane');
			const card = drawing?.closest('.diagram-node');
			if (!drawing || !pane || !card) return 'not drawn';
			const outer = pane.getBoundingClientRect();
			const inside = (element: Element) => {
				const inner = element.getBoundingClientRect();
				return (
					inner.height > 0 &&
					inner.top >= outer.top &&
					inner.bottom <= outer.bottom &&
					inner.left >= outer.left &&
					inner.right <= outer.right
				);
			};
			const box = card.getBoundingClientRect();
			return inside(drawing) && inside(card)
				? 'inside'
				: `card ${box.top}–${box.bottom} in pane ${outer.top}–${outer.bottom}`;
		};
		await expect.poll(fits).toBe('inside');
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

/**
 * A preview this device cannot build is not a refusal. The server reads the Markdown again and
 * decides, so the person keeps Approve, alone or in a bundle. A body nested past the browser's
 * stack is one such note: this device's reader overflows where the server's need not.
 */
describe('A new note this device cannot preview', () => {
	const unreadable = pending('create_note', {
		projectId: testProjectId(),
		title: 'Quoted thread',
		markdown: `${'>'.repeat(20000)} The deepest reply.`
	});

	it('says it cannot be previewed and keeps Approve', async () => {
		const screen = show(unreadable);
		await expect
			.element(
				screen.getByText(
					'This note cannot be previewed here. The server checks it when you approve.',
					{ exact: true }
				)
			)
			.toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
	});

	it('keeps Approve for the bundle it is part of', async () => {
		const screen = render(ToolApprovalGroup, {
			tools: [
				{
					...pending('create_todos', {
						requestId: '00000000-0000-4000-8000-0000000000bb',
						projectId: testProjectId(),
						todos: [{ title: 'Read the thread' }]
					}),
					callId: '00000000-0000-4000-8000-0000000000ab'
				},
				unreadable
			],
			drawioEmbeds: views,
			noteBodies: recordingNoteBodies().bodies,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect
			.element(
				screen.getByText(
					'This note cannot be previewed here. The server checks it when you approve.',
					{ exact: true }
				)
			)
			.toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Approve all (2)' })).toBeEnabled();
	});
});

/**
 * The server decides; the card predicts and never stands in for it. A body this device would
 * take seconds to read, and a title the server will refuse, are said as they are, with Approve
 * and Reject kept.
 */
describe('A new note the card can only describe', () => {
	// Measured with this codec on the main thread: 100 KB in 100 ms, 300 KB in 774 ms, 1 MB in
	// 8.2 s. A body past 200,000 characters is not read here.
	it('says a body too large to read here is too large, and keeps Approve', async () => {
		const screen = show(
			pending('create_note', {
				projectId: testProjectId(),
				title: 'Ingest log',
				markdown: 'Request accepted. '.repeat(11_200)
			})
		);
		await expect
			.element(
				screen.getByText(
					'This note is too large to preview here. The server checks it when you approve.',
					{ exact: true }
				)
			)
			.toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
	});

	// The server trims the title and answers "Note title is required". Named "Untitled note"
	// here, the card offered a note that approving would fail to create.
	it('says a blank title is no title, without naming the note', async () => {
		const screen = show(
			pending('create_note', {
				projectId: testProjectId(),
				title: '   ',
				markdown: 'When ingest backs up, check each hop.'
			})
		);
		await expect
			.element(
				screen.getByText('This note has no title. The server refuses a note without one.', {
					exact: true
				})
			)
			.toBeVisible();
		expect(document.body.textContent).not.toContain('Untitled note');
		await expect.element(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
	});
});

/**
 * A reader that fails by a fault, not a limit of this device. The fault was rethrown from the
 * card's preview, outside its own error boundary, so the whole chat turn was replaced by
 * "Couldn't display this turn", Approve and Reject with it, and the run stalled on a call
 * nobody could answer.
 */
describe('A new note whose preview fails by a fault', () => {
	const failing = () =>
		recordingNoteBodies(() => {
			throw new TypeError('The reader broke');
		});
	const proposal = pending('create_note', {
		projectId: testProjectId(),
		title: 'Ingest runbook',
		markdown: 'When ingest backs up, check each hop.'
	});

	// The list of calls grows while the turn runs. When a second call arrives, the single card
	// is drawn again inside a bundle; one call's fault was then reported a second time.
	it('says the preview failed, keeps Approve and Reject, and reports the fault once', async () => {
		const { bodies, reported } = failing();
		const answers = { onapprove: () => {}, onreject: () => {}, onaskagain: () => {} };
		const screen = render(ToolApprovalGroup, {
			tools: [proposal],
			drawioEmbeds: views,
			noteBodies: bodies,
			...answers
		});
		await expect
			.element(
				screen.getByText('The preview failed here. The server checks it when you approve.', {
					exact: true
				})
			)
			.toBeVisible();
		await expect.element(screen.getByText('Create note · Ingest runbook')).toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
		await expect.element(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
		await screen.rerender({
			tools: [
				proposal,
				{
					...pending('create_todos', {
						requestId: '00000000-0000-4000-8000-0000000000bc',
						projectId: testProjectId(),
						todos: [{ title: 'Read the runbook' }]
					}),
					callId: '00000000-0000-4000-8000-0000000000ac'
				}
			]
		});
		await expect.element(screen.getByRole('button', { name: 'Approve all (2)' })).toBeEnabled();
		expect(reported.map((error) => `${error.name}: ${error.message}`)).toEqual([
			'TypeError: The reader broke'
		]);
	});

	it('keeps the rest of the bundle it is part of', async () => {
		const screen = render(ToolApprovalGroup, {
			tools: [
				{
					...pending('create_todos', {
						requestId: '00000000-0000-4000-8000-0000000000bb',
						projectId: testProjectId(),
						todos: [{ title: 'Read the runbook' }]
					}),
					callId: '00000000-0000-4000-8000-0000000000ab'
				},
				proposal
			],
			drawioEmbeds: views,
			noteBodies: failing().bodies,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect.element(screen.getByText('Read the runbook', { exact: true })).toBeVisible();
		await expect
			.element(
				screen.getByText('The preview failed here. The server checks it when you approve.', {
					exact: true
				})
			)
			.toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Approve all (2)' })).toBeEnabled();
		await expect.element(screen.getByRole('button', { name: 'Reject all' })).toBeEnabled();
	});
});
