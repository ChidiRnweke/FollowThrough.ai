import { describe, expect, it } from 'vitest';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import type { Diagram } from '$lib/models/diagrams';
import type { ProseMirrorDocument } from '$lib/models/notes';
import { type WorkspaceRecord } from '$lib/models/workspace-records';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import {
	diagramBuilder,
	drawioDiagramBuilder,
	madeFromNote,
	madeInStudio,
	noteBuilder,
	projectBuilder,
	testDiagramId,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';

const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

const embedding = (...ids: string[]): ProseMirrorDocument => ({
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'The request path.' }] },
		...ids.map((diagramId) => ({ type: 'drawio' as const, attrs: { diagramId } }))
	]
});

const noteViewWith = (document: ProseMirrorDocument, ...diagrams: Diagram[]) => {
	const note = noteBuilder({ document });
	const records: WorkspaceRecord[] = [
		{ type: 'projects', value: projectBuilder() },
		{ type: 'projects', value: projectBuilder({ id: testProjectId(2), name: 'Project Beta' }) },
		{ type: 'notes', value: note },
		...diagrams.map((value): WorkspaceRecord => ({ type: 'diagrams', value }))
	];
	const views = createWorkspaceViews(
		new Map(records.map((r) => [workspaceResourceKey(workspaceRecordIdentity(r)), r]))
	);
	return { views, note };
};

const shownIds = (document: ProseMirrorDocument, ...diagrams: Diagram[]) => {
	const { views, note } = noteViewWith(document, ...diagrams);
	return views.note(note.id)?.view.diagrams.map((diagram) => diagram.id);
};

describe("A note view's diagrams", () => {
	it('lists a studio diagram the note embeds', () => {
		const studio = drawioDiagramBuilder(madeInStudio);
		expect(shownIds(embedding(studio.id), studio)).toEqual([studio.id]);
	});

	it('keeps a diagram made from the note that the note no longer embeds', () => {
		const generated = diagramBuilder(madeFromNote());
		expect(shownIds(embedding(), generated)).toEqual([generated.id]);
	});

	it('leaves out an embedded diagram of another project, one in the trash, and a Mermaid id', () => {
		const elsewhere = drawioDiagramBuilder(madeInStudio, { projectId: testProjectId(2) });
		const trashed = drawioDiagramBuilder(madeInStudio, {
			id: testDiagramId(2),
			archivedAt: testNow
		});
		const mermaid = diagramBuilder(madeInStudio, { id: testDiagramId(3) });
		expect(
			shownIds(embedding(elsewhere.id, trashed.id, mermaid.id), elsewhere, trashed, mermaid)
		).toEqual([]);
	});
});
