import { describe, expect, it } from 'vitest';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import type { Diagram } from '$lib/models/diagrams';
import type { DiagramPreviewOutcome } from '$lib/models/previews';
import type { MermaidRenderConfig } from '$lib/models/diagrams/mermaid-theme';
import type { WorkspaceRecord } from '$lib/models/workspace-records';
import type {
	DiagramPreviewRendering,
	DrawPreview
} from '$lib/server/services/deliverables/diagram-rendering';
import { DrawioEmbedRuleService } from '$lib/services/diagrams/embeds';
import { MermaidThemeService } from '$lib/services/diagrams/mermaid-theme';
import { NoteEmbedService } from '$lib/services/notes/embeds';
import { exportControllerFixture } from '$lib/testing/deliverables/fixtures/export-controller';
import { InMemoryDiagrams } from '$lib/testing/diagrams/fakes/in-memory-diagram-skills';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import {
	diagramBuilder,
	drawioDiagramBuilder,
	madeInStudio,
	noteBuilder,
	projectBuilder,
	testActor,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { Previews, type PreviewsDependencies } from './controller';

const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

/** Draws every source as the same image; this contract is about which diagram is drawn. */
class FixedPreviewRenderer implements DiagramPreviewRendering {
	preview<T>(
		_config: MermaidRenderConfig,
		_signal: AbortSignal,
		work: (draw: DrawPreview) => Promise<T>
	): Promise<T> {
		return work(async (): Promise<DiagramPreviewOutcome> => ({
			kind: 'rendered',
			image: { pngBase64: 'iVBORw0KGgo=', width: 120, height: 40 }
		}));
	}
}

const holding = (diagram: Diagram): InMemoryDiagrams => {
	const diagrams = new InMemoryDiagrams(testActor());
	diagrams.diagrams = [diagram];
	return diagrams;
};

/**
 * One note embeds one diagram. The editor (through the device's workspace), `preview_note`
 * and the document export each say what the embed shows.
 */
const readEmbed = async (diagram: Diagram) => {
	const note = noteBuilder({
		document: { type: 'doc', content: [{ type: 'drawio', attrs: { diagramId: diagram.id } }] }
	});
	const exporting = exportControllerFixture({
		diagramReader: holding(diagram)
	});
	exporting.notes.notes = [note];
	const previews = new Previews({
		noteReader: exporting.notes,
		diagramReader: holding(diagram),
		// The note embeds no widget, so nothing reads one.
		widgetReader: capabilityDependencies<PreviewsDependencies['widgetReader']>({}),
		now: () => testNow,
		widgetEvaluation: capabilityDependencies<PreviewsDependencies['widgetEvaluation']>({}),
		widgetInspection: capabilityDependencies<PreviewsDependencies['widgetInspection']>({}),
		widgetSources: capabilityDependencies<PreviewsDependencies['widgetSources']>({}),
		todoLister: capabilityDependencies<PreviewsDependencies['todoLister']>({}),
		noteLister: capabilityDependencies<PreviewsDependencies['noteLister']>({}),
		embeds: new NoteEmbedService(),
		drawioEmbeds: new DrawioEmbedRuleService(),
		renderer: new FixedPreviewRenderer(),
		mermaidThemes: new MermaidThemeService()
	});
	const records: WorkspaceRecord[] = [
		{ type: 'projects', value: projectBuilder() },
		{ type: 'projects', value: projectBuilder({ id: testProjectId(2), name: 'Project Beta' }) },
		{ type: 'notes', value: note },
		{ type: 'diagrams', value: diagram }
	];
	const device = createWorkspaceViews(
		new Map(
			records.map((record) => [workspaceResourceKey(workspaceRecordIdentity(record)), record])
		)
	);
	const [entry] = (await previews.previewNote({ noteId: note.id }, new AbortController().signal))
		.entries;
	const exported = await exporting.service
		.generateDocument({
			projectId: note.projectId,
			noteIds: [note.id],
			title: 'Design',
			format: 'docx',
			// The browser rasterizes each published preview and sends it with the request.
			diagramPngs: { [diagram.id]: 'iVBORw0KGgo=' }
		})
		.then(
			() => 'exported',
			(error: Error) => error.message
		);
	return {
		editor: device.drawioEmbed(note.projectId, diagram.id).kind,
		preview: entry?.kind === 'drawio' ? entry.resolution.kind : entry?.kind,
		export: exported
	};
};

describe('Which diagram a draw.io embed shows', () => {
	it.each([
		[
			'a published diagram of the note’s project',
			drawioDiagramBuilder(madeInStudio),
			{ editor: 'resolved', preview: 'drawn', export: 'exported' }
		],
		[
			'a diagram of another project',
			drawioDiagramBuilder(madeInStudio, { projectId: testProjectId(2) }),
			{
				editor: 'unavailable',
				preview: 'unavailable',
				export: 'An exported draw.io diagram is unavailable in the source note’s project'
			}
		],
		[
			'a diagram in the trash',
			drawioDiagramBuilder(madeInStudio, { archivedAt: testNow }),
			{
				editor: 'trashed',
				preview: 'trashed',
				export: 'An exported draw.io diagram is in the trash; restore it or remove it from the note'
			}
		],
		[
			'a Mermaid diagram named by a draw.io embed',
			diagramBuilder(madeInStudio),
			{
				editor: 'unavailable',
				preview: 'unavailable',
				export: 'An exported draw.io diagram is unavailable in the source note’s project'
			}
		]
	])(
		'agrees in the editor, the preview and the export for %s',
		async (_case, diagram, expected) => {
			expect(await readEmbed(diagram)).toEqual(expected);
		}
	);
});
