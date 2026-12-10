import {
	DiagramStudio,
	type DiagramStudioDependencies
} from '$lib/server/controllers/diagram-studio/controller';
import type {
	DrawioSvgRendering,
	DrawSvg
} from '$lib/server/services/deliverables/diagram-rendering';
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
	testNow
} from '$lib/testing/workspace/fixtures/domain-builders';

/** Draws every source as the same small SVG, as the server's viewer would publish one. */
class FixedSvgRenderer implements DrawioSvgRendering {
	drawioSvg<T>(_signal: AbortSignal, work: (draw: DrawSvg) => Promise<T>): Promise<T> {
		return work(
			async () => '<svg xmlns="http://www.w3.org/2000/svg"><text>Request flow</text></svg>'
		);
	}
}

/**
 * The diagram studio over in-memory records, for one project of the test actor. Its drawing
 * and validation stand in for draw.io's viewer; storage, publication and ownership are real.
 */
export const diagramStudioFixture = (project = projectBuilder()) => {
	const diagrams = new InMemoryDiagramRepository(testActor());
	const projects = new InMemoryProjectRepository(testActor());
	projects.projects = [project];
	const library = new DiagramLibraryService(
		testActor(),
		diagrams,
		new InMemoryNoteRepository(testActor()),
		new InMemoryAnchorRepository(testActor()),
		new InMemoryProvenanceRepository(testActor()),
		projects,
		testClock
	);
	const controller = new DiagramStudio(
		testActor(),
		new WorkspaceCommandRulesService(),
		capabilityDependencies<DiagramStudioDependencies>({
			...agentToolResultsFixture(),
			diagramRules: new DiagramRuleService(),
			diagramSourceNotes: new InMemoryNoteContent(testActor()),
			diagrams: library,
			transactionRunner: new InMemoryTransactionRunner([diagrams]),
			now: () => testNow,
			diagramIndexer: {
				diagramContextRequirement: (diagram) =>
					new InMemoryDiagrams(testActor()).diagramContextRequirement(diagram),
				indexDiagram: async () => {}
			},
			drawio: {
				validate: (source: string) => source,
				read: () => ['Gateway Queue Worker'],
				sanitize: (svg: string) => svg,
				drawnCells: () => 1
			},
			drawioRenderer: new FixedSvgRenderer(),
			diagramLabelPresentation: new DiagramLabelPresentationService()
		})
	);
	return { controller, diagrams };
};
