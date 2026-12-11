import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import type { WorkspaceRecord } from '$lib/models/workspace-records';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import {
	drawioDiagramBuilder,
	madeInStudio,
	noteBuilder,
	projectBuilder
} from '$lib/testing/workspace/fixtures/domain-builders';
import WorkspaceRecordPreview from './workspace-record-preview.svelte';

const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

/**
 * The sync review's side of a note conflict ("Yours" or "Latest"). A note that embeds a project
 * diagram shows the diagram there, so the person compares what they would keep.
 */
describe('A note in the sync review', () => {
	it('draws the project diagram the note embeds', async () => {
		const studio = drawioDiagramBuilder(madeInStudio);
		const note: WorkspaceRecord = {
			type: 'notes',
			value: noteBuilder({
				document: {
					type: 'doc',
					content: [
						{ type: 'paragraph', content: [{ type: 'text', text: 'The request path.' }] },
						{ type: 'drawio', attrs: { diagramId: studio.id } }
					]
				}
			})
		};
		const records: WorkspaceRecord[] = [
			{ type: 'projects', value: projectBuilder() },
			note,
			{ type: 'diagrams', value: studio }
		];
		const screen = render(WorkspaceRecordPreview, {
			label: 'Latest',
			record: note,
			drawioEmbeds: createWorkspaceViews(
				new Map(records.map((r) => [workspaceResourceKey(workspaceRecordIdentity(r)), r]))
			)
		});
		await expect
			.element(screen.getByRole('img', { name: 'Preview of Request flow' }))
			.toBeVisible();
	});
});
