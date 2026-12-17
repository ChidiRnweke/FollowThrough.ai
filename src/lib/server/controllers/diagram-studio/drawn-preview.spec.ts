import { DRAWIO_ASSET_ORIGINS } from '$lib/models/diagrams';
import { DiagramRenderingService } from '$lib/server/services/deliverables/diagram-rendering';
import { DrawioDocumentService } from '$lib/server/services/diagrams/drawio';
import { DiagramLibraryService } from '$lib/server/services/diagrams/library';
import { DiagramRuleService } from '$lib/services/diagrams/editing';
import { DiagramLabelPresentationService } from '$lib/services/diagrams/labels';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import { InMemoryDiagrams } from '$lib/testing/diagrams/fakes/in-memory-diagram-skills';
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
	projectBuilder,
	testActor,
	testClock,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { DiagramStudio, type DiagramStudioDependencies } from './controller';

/**
 * The preview an MCP write stores, made by the real viewer and cleaned by the real sanitizer.
 * Each is checked alone elsewhere; only together do they show what a note will draw.
 */
const storedPreview = async (cells: (iconOrigin: string) => string): Promise<string> => {
	const icons = createServer((_request, response) => {
		response.setHeader('access-control-allow-origin', '*');
		response.setHeader('content-type', 'image/svg+xml');
		response.end(
			'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24"/></svg>'
		);
	});
	await new Promise<void>((resolve) => icons.listen(0, '127.0.0.1', resolve));
	const origin = `http://127.0.0.1:${(icons.address() as AddressInfo).port}`;
	try {
		const documents = new DrawioDocumentService();
		const diagrams = new InMemoryDiagramRepository(testActor());
		const projects = new InMemoryProjectRepository(testActor());
		projects.projects = [projectBuilder({ id: testProjectId() })];
		const controller = new DiagramStudio(
			testActor(),
			new WorkspaceCommandRulesService(),
			capabilityDependencies<DiagramStudioDependencies>({
				...agentToolResultsFixture(),
				diagramRules: new DiagramRuleService(),
				diagramSourceNotes: new InMemoryNoteContent(testActor()),
				diagrams: new DiagramLibraryService(
					testActor(),
					diagrams,
					new InMemoryNoteRepository(testActor()),
					new InMemoryAnchorRepository(testActor()),
					new InMemoryProvenanceRepository(testActor()),
					projects,
					testClock
				),
				transactionRunner: new InMemoryTransactionRunner([diagrams]),
				now: () => testNow,
				diagramIndexer: {
					diagramContextRequirement: (diagram) =>
						new InMemoryDiagrams(testActor()).diagramContextRequirement(diagram),
					indexDiagram: async () => {}
				},
				// The icon server here speaks http, which validation refuses in a source. What this
				// states is the preview: the real sanitizer cleans what the real viewer drew.
				drawio: {
					validate: (source) => source,
					sanitize: (svg) => documents.sanitize(svg),
					read: (source) => documents.read(source),
					drawnCells: (source) => documents.drawnCells(source)
				},
				drawioRenderer: new DiagramRenderingService({
					icons: origin,
					drawio: DRAWIO_ASSET_ORIGINS
				}),
				diagramLabelPresentation: new DiagramLabelPresentationService()
			})
		);
		await controller.createDiagram(
			{
				source: `<mxfile><diagram id="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells(origin)}</root></mxGraphModel></diagram></mxfile>`,
				projectId: testProjectId(),
				origin: { kind: 'mcp_client' }
			},
			new AbortController().signal
		);
		const stored = diagrams.diagrams[0]?.renderedSvg;
		if (!stored) throw new Error('The MCP write stored no preview');
		return stored;
	} finally {
		await new Promise<void>((resolve, reject) =>
			icons.close((error) => (error ? reject(error) : resolve()))
		);
	}
};

const iconCell = (id: string, x: number, image: string): string =>
	`<mxCell id="${id}" style="shape=image;image=${image};" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="48" height="48" as="geometry"/></mxCell>`;

/**
 * How many pictures a preview draws on its page. draw.io draws a picture either as an `image`
 * in place, or as a `use` of the `symbol` that holds it. A `symbol` alone draws nothing, and
 * neither does a `use` of a `symbol` that lost its picture.
 */
const picturesDrawn = (svg: string): number => {
	const embedded = /<image [^>]*href="data:image\//g;
	const shared = /<defs>.*?<\/defs>/s.exec(svg)?.[0] ?? '';
	const page = svg.replace(shared, '');
	const symbols = new Set(
		Array.from(shared.matchAll(/<symbol id="([^"]+)"[^>]*>(.*?)<\/symbol>/gs))
			.filter(([, , held]) => (held ?? '').match(embedded))
			.map(([, id]) => id)
	);
	return (
		(page.match(embedded) ?? []).length +
		Array.from(page.matchAll(/<use [^>]*\bhref="#([^"]+)"/g)).filter(([, id]) => symbols.has(id))
			.length
	);
};

describe('The preview an MCP write stores', () => {
	it('draws an icon the diagram shows once', async () => {
		const svg = await storedPreview((origin) => iconCell('a', 0, `${origin}/logos/one.svg`));
		expect(picturesDrawn(svg)).toBe(1);
	}, 30_000);

	it('draws an icon at every place the diagram shows it', async () => {
		const svg = await storedPreview(
			(origin) =>
				iconCell('a', 0, `${origin}/logos/same.svg`) + iconCell('b', 80, `${origin}/logos/same.svg`)
		);
		expect(picturesDrawn(svg)).toBe(2);
	}, 30_000);
});
