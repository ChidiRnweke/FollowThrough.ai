import { NotFoundError } from '$lib/errors';
import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import type { Diagram } from '$lib/models/diagrams';
import type { DiagramPreviewOutcome, DiagramPreviewSource } from '$lib/models/previews';
import type { Widget } from '$lib/models/widgets';
import type { MermaidRenderConfig } from '$lib/models/diagrams/mermaid-theme';
import type {
	DiagramPreviewRendering,
	DrawPreview
} from '$lib/server/services/deliverables/diagram-rendering';
import { MermaidThemeService } from '$lib/services/diagrams/mermaid-theme';
import { NoteEmbedService } from '$lib/services/notes/embeds';
import {
	drawioBuilder,
	InMemoryDiagrams
} from '$lib/testing/diagrams/fakes/in-memory-diagram-skills';
import { DrawioEmbedRuleService } from '$lib/services/diagrams/embeds';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import {
	noteBuilder,
	testActor,
	testDiagramId,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { describe, expect, it } from 'vitest';
import { Previews } from './controller';
import { WidgetEvaluationService } from '$lib/services/widgets/edits';
import { WidgetInspectionService } from '$lib/services/widgets/inspection';
import { WidgetSourceService } from '$lib/services/widgets/sources';
import { memberSyntaxGuide } from '$lib/testing/widgets/fixtures/guides';

const markdown = new NoteMarkdownCodec();

/** The checklist template on its own data: three items, the field to add one, nothing wrong. */
const CHECKLIST_SHOWS = {
	elements: [
		{ element: 'card', type: 'Card', shows: 'Checklist' },
		{ element: 'item', type: 'Checkbox', shows: 'First step: not ticked (first of 3)' },
		{ element: 'draft', type: 'TextInput', shows: 'New item: (empty)' },
		{ element: 'addButton', type: 'Button', shows: 'Add' }
	],
	findings: []
};
const image = { pngBase64: 'iVBORw0KGgo=', width: 120, height: 40 };

/** Draws every source except Mermaid that says "broken", and records what it was asked to draw. */
class RecordingRenderer implements DiagramPreviewRendering {
	readonly drawn: DiagramPreviewSource[] = [];
	preview<T>(
		_config: MermaidRenderConfig,
		_signal: AbortSignal,
		work: (draw: DrawPreview) => Promise<T>
	): Promise<T> {
		return work(async (source): Promise<DiagramPreviewOutcome> => {
			this.drawn.push(source);
			return source.kind === 'mermaid' && source.source.includes('broken')
				? { kind: 'failure', message: 'Parse error on line 1' }
				: { kind: 'rendered', image };
		});
	}
}

const signal = new AbortController().signal;

const reader = <T extends { readonly id: string }>(records: readonly T[]) => ({
	get: async (id: string): Promise<T> => {
		const found = records.find((record) => record.id === id);
		if (!found) throw new NotFoundError('Not found');
		return found;
	}
});

const setup = (body: string, diagrams: readonly Diagram[], widgets: readonly Widget[] = []) => {
	const note = noteBuilder({ title: 'Gateway design', ...markdown.read(body) });
	const renderer = new RecordingRenderer();
	const diagramReader = new InMemoryDiagrams(testActor());
	diagramReader.diagrams = [...diagrams];
	const controller = new Previews({
		noteReader: reader([note]),
		diagramReader,
		widgetReader: reader(widgets),
		now: () => testNow,
		widgetEvaluation: new WidgetEvaluationService(),
		widgetInspection: new WidgetInspectionService(),
		widgetSources: new WidgetSourceService(),
		todoLister: { list: async () => [] },
		noteLister: { list: async () => [] },
		embeds: new NoteEmbedService(),
		drawioEmbeds: new DrawioEmbedRuleService(),
		renderer,
		mermaidThemes: new MermaidThemeService()
	});
	return { controller, renderer, note };
};

describe('Previewing a note', () => {
	it('reports each embed in order, drawing the diagrams that show and naming the ones that do not', async () => {
		const draft = drawioBuilder({
			id: testDiagramId(1),
			source: '<mxfile><diagram id="a"><mxGraphModel><root/></mxGraphModel></diagram></mxfile>',
			currentRevision: 2,
			publishedRevision: 1
		});
		const trashed = drawioBuilder({ id: testDiagramId(2), archivedAt: testNow });
		const elsewhere = drawioBuilder({ id: testDiagramId(3), projectId: testProjectId(2) });
		const { controller, renderer, note } = setup(
			[
				`:::drawio {diagramId='${draft.id}'} :::`,
				'```mermaid\ngraph TD\n  A --> B\n```',
				'```mermaid\nbroken\n```',
				`:::drawio {diagramId='${trashed.id}'} :::`,
				`:::drawio {diagramId='${elsewhere.id}'} :::`,
				`:::widgetNode {widgetId='${testWidgetId(1)}'} :::`,
				`:::widgetNode {widgetId='${testWidgetId(2)}'} :::`,
				'```drawio\n<mxfile><diagram><mxGraphModel/></diagram></mxfile>\n```'
			].join('\n\n'),
			[draft, trashed, elsewhere],
			[widgetBuilder({ id: testWidgetId(1), title: 'Launch checklist' })]
		);
		const preview = await controller.previewNote({ noteId: note.id }, signal);
		expect({ preview, drawn: renderer.drawn.map((source) => source.kind) }).toEqual({
			preview: {
				noteId: note.id,
				title: 'Gateway design',
				entries: [
					{
						kind: 'drawio',
						diagramId: draft.id,
						resolution: {
							kind: 'drawn',
							title: 'Architecture',
							published: false,
							outcome: { kind: 'rendered', image }
						}
					},
					{ kind: 'mermaid', outcome: { kind: 'rendered', image } },
					{ kind: 'mermaid', outcome: { kind: 'failure', message: 'Parse error on line 1' } },
					{ kind: 'drawio', diagramId: trashed.id, resolution: { kind: 'trashed' } },
					{ kind: 'drawio', diagramId: elsewhere.id, resolution: { kind: 'unavailable' } },
					{
						kind: 'widget',
						widgetId: testWidgetId(1),
						outcome: {
							kind: 'resolved',
							title: 'Launch checklist',
							report: { kind: 'shows', shows: CHECKLIST_SHOWS }
						}
					},
					{ kind: 'widget', widgetId: testWidgetId(2), outcome: { kind: 'unavailable' } },
					{ kind: 'drawio_code_block', language: 'drawio' }
				]
			},
			drawn: ['drawio', 'mermaid', 'mermaid']
		});
	});
});

describe('Previewing a note with a widget whose reads find nothing', () => {
	// The production guide previewed as "shown" while every part of it was blank.
	it('says what the widget shows and what is wrong with it', async () => {
		const guide = widgetBuilder({ ...memberSyntaxGuide, id: testWidgetId(1) });
		const { controller, note } = setup(`:::widgetNode {widgetId='${guide.id}'} :::`, [], [guide]);
		const [entry] = (await controller.previewNote({ noteId: note.id }, signal)).entries;
		expect(
			entry?.kind === 'widget' &&
				entry.outcome.kind === 'resolved' &&
				entry.outcome.report.kind === 'shows'
				? entry.outcome.report.shows.findings.map(({ says }) => says)
				: entry
		).toEqual([
			'`/derived/topic.purpose` finds nothing; `$state` takes a JSON pointer: `/derived/topic/purpose`',
			'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`'
		]);
	});
});

describe('Previewing a diagram', () => {
	it('draws the current revision and says whether it is the published one', async () => {
		const draft = drawioBuilder({ id: testDiagramId(1), currentRevision: 3, publishedRevision: 2 });
		const { controller, renderer } = setup('', [draft]);
		const preview = await controller.previewDiagram({ diagramId: draft.id }, signal);
		expect({ preview, drawn: renderer.drawn }).toEqual({
			preview: {
				diagramId: draft.id,
				kind: 'drawio',
				title: 'Architecture',
				published: false,
				outcome: { kind: 'rendered', image }
			},
			drawn: [{ kind: 'drawio', xml: draft.source }]
		});
	});
});
