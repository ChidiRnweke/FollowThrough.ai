import { testClock } from '$lib/testing/workspace/fixtures/domain-builders';
import { DiagramLibraryService } from '$lib/server/services/diagrams/library';
import { DiagramRuleService } from '$lib/services/diagrams/editing';
import { DiagramLabelPresentationService } from '$lib/services/diagrams/labels';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import {
	drawioBuilder,
	InMemoryDiagrams,
	mermaidBuilder
} from '$lib/testing/diagrams/fakes/in-memory-diagram-skills';
import { VALID_DRAWIO_XML } from '$lib/testing/diagrams/fixtures/drawio';
import { InMemoryNoteContent } from '$lib/testing/notes/fakes/in-memory-content';
import {
	InMemoryAnchorRepository,
	InMemoryNoteRepository
} from '$lib/testing/notes/fakes/in-memory-note-repositories';
import { InMemoryProjectRepository } from '$lib/testing/projects/fakes/in-memory-project-repository';
import { InMemoryProvenanceRepository } from '$lib/testing/provenance/fakes/in-memory-provenance-repository';
import { InMemoryDiagramRepository } from '$lib/testing/skills/fakes/in-memory-artifact-repositories';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import { InMemoryTransactionRunner } from '$lib/testing/workspace/fakes/in-memory-transaction';
import {
	noteBuilder,
	projectBuilder,
	testActor,
	testConversationId,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { describe, expect, it } from 'vitest';
import type {
	DrawioSvgRendering,
	DrawSvg
} from '$lib/server/services/deliverables/diagram-rendering';
import { DiagramStudio, type DiagramStudioDependencies } from './controller';

const signal = new AbortController().signal;

/** Draws each source as an SVG that names it, and records what it was asked to draw. */
class RecordingSvgRenderer implements DrawioSvgRendering {
	readonly drawn: string[] = [];
	drawioSvg<T>(_signal: AbortSignal, work: (draw: DrawSvg) => Promise<T>): Promise<T> {
		return work(async (xml) => {
			this.drawn.push(xml);
			return `<svg xmlns="http://www.w3.org/2000/svg"><title>${this.drawn.length}</title></svg>`;
		});
	}
}

/** Refuses a source that says so, the way the draw.io validator refuses broken XML. */
const validate = (source: string): string => {
	if (source.includes('broken')) throw new Error('draw.io XML is malformed');
	return source;
};

const setup = (
	index: DiagramStudioDependencies['diagramIndexer']['indexDiagram'] = async () => {}
) => {
	const sourceNotes = new InMemoryNoteContent(testActor());
	sourceNotes.notes = [noteBuilder()];
	const diagrams = new InMemoryDiagramRepository(testActor());
	const projects = new InMemoryProjectRepository(testActor());
	// A diagram is created in a project, and creating one verifies the project is
	// there — the same rule that stopped notes being filed wherever sorted first.
	projects.projects = [projectBuilder({ id: testProjectId() })];
	const library = new DiagramLibraryService(
		testActor(),
		diagrams,
		new InMemoryNoteRepository(testActor()),
		new InMemoryAnchorRepository(testActor()),
		new InMemoryProvenanceRepository(testActor()),
		projects,
		testClock
	);
	const renderer = new RecordingSvgRenderer();
	return {
		diagrams,
		renderer,
		controller: new DiagramStudio(
			testActor(),
			new WorkspaceCommandRulesService(),
			capabilityDependencies<DiagramStudioDependencies>({
				...agentToolResultsFixture(),
				diagramRules: new DiagramRuleService(),
				diagramSourceNotes: sourceNotes,
				diagrams: library,
				transactionRunner: new InMemoryTransactionRunner([diagrams]),
				now: () => testNow,
				// Indexing is a downstream effect, not part of what these tests state.
				diagramIndexer: {
					diagramContextRequirement: (diagram) =>
						new InMemoryDiagrams(testActor()).diagramContextRequirement(diagram),
					indexDiagram: index
				},
				drawio: {
					validate,
					read: () => ['Ingest Index Answer'],
					sanitize: (svg: string) => svg,
					drawnCells: () => 1
				},
				drawioRenderer: renderer,
				diagramLabelPresentation: new DiagramLabelPresentationService()
			})
		)
	};
};

const chat = { kind: 'conversation' as const, conversationId: testConversationId() };
const mcp = { kind: 'mcp_client' as const };

describe('Creating a diagram', () => {
	const creating = () => ({
		source: VALID_DRAWIO_XML,
		projectId: testProjectId(),
		origin: { kind: 'conversation' as const, conversationId: testConversationId() }
	});

	// It used to store nothing and hand the XML back for a canvas to show, so a
	// diagram was the one agent output that could vanish when a chat closed.
	it('writes the diagram it was asked to create', async () => {
		const { controller, diagrams } = setup();
		const output = await controller.createDiagram(creating(), signal);
		expect(diagrams.diagrams).toHaveLength(1);

		expect(diagrams.diagrams[0]?.renderedSvg).toBeUndefined();

		expect(diagrams.diagrams[0]).toMatchObject({ publishedRevision: 0 });

		expect(diagrams.diagrams[0]?.source).toBe(VALID_DRAWIO_XML);
		expect(output.diagramId).toBe(diagrams.diagrams[0]?.id);
	});

	// Publishing stays the user's decision, exactly as it does for a note, which is
	// also born at published revision 0.

	// Only the draw.io embed can draw a preview, so the row waits for the canvas
	// rather than storing a blank one it could never tell apart from a real one.

	// A chat is provenance, not ownership. Asking one conversation for two diagrams
	// used to be refused because the row was unique on the conversation.
	it('lets one conversation create more than one diagram', async () => {
		const { controller, diagrams } = setup();
		await controller.createDiagram(creating(), signal);
		await controller.createDiagram(creating(), signal);
		expect(diagrams.diagrams).toHaveLength(2);
	});

	it('records the conversation that drew a diagram, and none for an MCP host', async () => {
		const { controller, diagrams } = setup();
		await controller.createDiagram(creating(), signal);
		await controller.createDiagram(
			{ source: VALID_DRAWIO_XML, projectId: testProjectId(), origin: { kind: 'mcp_client' } },
			signal
		);
		expect(diagrams.diagrams.map((diagram) => diagram.conversationId)).toEqual([
			testConversationId(),
			undefined
		]);
	});

	it('validates draw.io XML before storing it', async () => {
		const controller = new DiagramStudio(
			testActor(),
			new WorkspaceCommandRulesService(),
			capabilityDependencies<DiagramStudioDependencies>({
				now: testClock,
				...agentToolResultsFixture(),
				diagramRules: new DiagramRuleService(),
				drawio: {
					validate: () => {
						throw new Error('bad xml');
					},
					sanitize: (svg: string) => svg,
					read: () => [],
					drawnCells: () => 1
				}
			})
		);
		await expect(controller.createDiagram(creating(), signal)).rejects.toThrow();
	});
});

describe('Editing a diagram', () => {
	it('writes the new source onto the diagram it names', async () => {
		const { controller, diagrams } = setup();
		const target = drawioBuilder({ source: '<mxfile>before</mxfile>' });
		diagrams.diagrams = [target];
		const output = await controller.editDiagram(
			{ source: VALID_DRAWIO_XML, diagramId: target.id, origin: chat },
			signal
		);
		expect(diagrams.diagrams[0]?.source).toBe(VALID_DRAWIO_XML);

		expect(diagrams.diagrams[0]).toMatchObject({
			publishedRevision: target.publishedRevision
		});
		expect(output.diagramId).toBe(target.id);
	});

	// ADR 0003: the write is a working revision, so publishing stays the user's
	// decision even though the agent no longer needs a gesture to be seen.

	it('rejects a diagram the actor cannot read', async () => {
		const { controller } = setup();
		await expect(
			controller.editDiagram(
				{ source: VALID_DRAWIO_XML, diagramId: drawioBuilder().id, origin: chat },
				signal
			)
		).rejects.toMatchObject({ code: 'NOT_FOUND' });
	});
});

describe('Reading a saved diagram', () => {
	// The agent gets the labels, never the XML: a draw.io file is thousands of
	// tokens of markup that tells a model nothing it can use.
	it('returns the labels of a draw.io diagram rather than its XML', async () => {
		const { controller, diagrams } = setup();
		const diagram = drawioBuilder({ source: VALID_DRAWIO_XML });
		diagrams.diagrams = [diagram];
		const result = await controller.readProjectDiagram({ diagramId: diagram.id });
		expect(result.labels).not.toContain('mxfile');

		expect(result.projectId).toBe(diagram.projectId);
	});

	it('returns a Mermaid diagram’s source as its labels', async () => {
		const { controller, diagrams } = setup();
		const diagram = mermaidBuilder();
		diagrams.diagrams = [diagram];
		const result = await controller.readProjectDiagram({ diagramId: diagram.id });
		expect(result.labels).toBe(diagram.source);
	});

	it('names the diagram it read', async () => {
		const { controller, diagrams } = setup();
		const diagram = mermaidBuilder({ title: 'Ingest pipeline' });
		diagrams.diagrams = [diagram];
		const result = await controller.readProjectDiagram({ diagramId: diagram.id });
		expect(result.title).toBe('Ingest pipeline');
	});
});

it('does not retain a newly created diagram when indexing fails', async () => {
	const { controller, diagrams } = setup(async () => {
		throw new Error('Index unavailable');
	});
	const result = await controller
		.createDiagram(
			{
				source: VALID_DRAWIO_XML,
				projectId: testProjectId(),
				origin: { kind: 'conversation', conversationId: testConversationId() }
			},
			signal
		)
		.then(
			() => 'saved',
			() => 'failed'
		);
	expect({ result, diagrams: diagrams.diagrams }).toEqual({ result: 'failed', diagrams: [] });
});

describe('Publishing what an MCP host writes', () => {
	it('publishes a diagram an MCP host creates, with the SVG this server drew, and leaves a chat draft unpublished', async () => {
		const { controller, diagrams, renderer } = setup();
		const fromHost = await controller.createDiagram(
			{ source: VALID_DRAWIO_XML, projectId: testProjectId(), origin: mcp, title: 'Gateway' },
			signal
		);
		const fromChat = await controller.createDiagram(
			{ source: VALID_DRAWIO_XML, projectId: testProjectId(), origin: chat },
			signal
		);
		const stored = (id: string) => diagrams.diagrams.find((diagram) => diagram.id === id);
		expect({
			outputs: [fromHost, fromChat],
			host: stored(fromHost.diagramId),
			chat: stored(fromChat.diagramId),
			history: (await controller.listDiagramRevisions({ diagramId: fromHost.diagramId })).revisions
				.length,
			drawn: renderer.drawn.length
		}).toEqual({
			outputs: [
				{ diagramId: fromHost.diagramId, title: 'Gateway', revision: 1, published: true },
				{ diagramId: fromChat.diagramId, revision: 1, published: false }
			],
			host: expect.objectContaining({
				currentRevision: 1,
				publishedRevision: 1,
				publishedAt: testNow,
				renderedSvg: '<svg xmlns="http://www.w3.org/2000/svg"><title>1</title></svg>'
			}),
			chat: expect.objectContaining({ publishedRevision: 0, currentRevision: 1 }),
			history: 1,
			drawn: 1
		});
	});

	it('creates a batch in order, all or none', async () => {
		const { controller, diagrams, renderer } = setup();
		const created = await controller.createDiagrams(
			{
				projectId: testProjectId(),
				origin: mcp,
				diagrams: [
					{ source: VALID_DRAWIO_XML, title: 'Figure 1' },
					{ source: VALID_DRAWIO_XML, title: 'Figure 2' }
				]
			},
			signal
		);
		const refused = await controller
			.createDiagrams(
				{
					projectId: testProjectId(),
					origin: mcp,
					diagrams: [{ source: VALID_DRAWIO_XML }, { source: '<mxfile>broken</mxfile>' }]
				},
				signal
			)
			.then(
				() => 'created',
				(error: Error) => error.message
			);
		expect({
			titles: created.diagrams.map((diagram) => [diagram.title, diagram.published]),
			stored: diagrams.diagrams.map((diagram) => diagram.title),
			refused,
			drawn: renderer.drawn.length
		}).toEqual({
			titles: [
				['Figure 1', true],
				['Figure 2', true]
			],
			stored: ['Figure 1', 'Figure 2'],
			refused: 'draw.io XML is malformed',
			drawn: 2
		});
	});

	it('publishes an MCP edit and applies its title, while a chat edit stays a working revision', async () => {
		const { controller, diagrams } = setup();
		const hostTarget = drawioBuilder({ currentRevision: 2, publishedRevision: 2 });
		const chatTarget = drawioBuilder({
			id: crypto.randomUUID() as typeof hostTarget.id,
			currentRevision: 2,
			publishedRevision: 2
		});
		diagrams.diagrams = [hostTarget, chatTarget];
		const outputs = [
			await controller.editDiagram(
				{ source: VALID_DRAWIO_XML, diagramId: hostTarget.id, origin: mcp, title: 'Renamed' },
				signal
			),
			await controller.editDiagram(
				{ source: VALID_DRAWIO_XML, diagramId: chatTarget.id, origin: chat, title: 'Renamed' },
				signal
			)
		];
		expect(outputs).toEqual([
			{ diagramId: hostTarget.id, title: 'Renamed', revision: 3, published: true },
			{ diagramId: chatTarget.id, title: 'Renamed', revision: 3, published: false }
		]);
	});

	it('reports where a draw.io diagram stands, with its published history', async () => {
		const { controller } = setup();
		const created = await controller.createDiagram(
			{ source: VALID_DRAWIO_XML, projectId: testProjectId(), origin: mcp },
			signal
		);
		await controller.editDiagram(
			{ source: `${VALID_DRAWIO_XML} `, diagramId: created.diagramId, origin: chat },
			signal
		);
		const read = await controller.readProjectDiagram({ diagramId: created.diagramId });
		expect(read.kind === 'drawio' ? read.publication : undefined).toEqual({
			currentRevision: 2,
			publishedRevision: 1,
			updatedAt: testNow,
			history: [expect.objectContaining({ revision: 1, isPublished: true })]
		});
	});
});
