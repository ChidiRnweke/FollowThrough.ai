import { describe, expect, it } from 'vitest';
import { diagramEtag } from '$lib/models/diagrams';
import { DrawioDocumentService } from '$lib/server/services/diagrams/drawio';
import { drawioBuilder } from '$lib/testing/diagrams/fakes/in-memory-diagram-skills';
import { VALID_DRAWIO_XML } from '$lib/testing/diagrams/fixtures/drawio';
import { diagramRevisionFixture } from '$lib/testing/diagrams/fixtures/revision-editing';

const BLANK =
	'<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';

describe('A blank page over a drawing', () => {
	it('is refused for an autosave and a publication, and the drawing stays stored', async () => {
		const { controller, diagrams } = diagramRevisionFixture(new DrawioDocumentService());
		const diagram = drawioBuilder({ source: VALID_DRAWIO_XML });
		diagrams.diagrams = [diagram];
		const baseEtag = diagramEtag(diagram.id, diagram.currentRevision);
		const refusals = await Promise.all([
			controller
				.saveProjectDiagramDraft({ diagramId: diagram.id, source: BLANK, baseEtag })
				.catch((error: Error) => error.message),
			controller
				.publishProjectDiagram({
					diagramId: diagram.id,
					source: BLANK,
					renderedSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
					baseEtag
				})
				.catch((error: Error) => error.message)
		]);
		expect({ refusals, stored: diagrams.diagrams[0]?.source }).toEqual({
			refusals: Array(2).fill(
				'An empty page cannot replace this diagram. Undo the change, or move the diagram to the trash.'
			),
			stored: VALID_DRAWIO_XML
		});
	});
});
