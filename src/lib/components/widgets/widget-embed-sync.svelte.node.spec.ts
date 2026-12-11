import { afterEach, describe, expect, it } from 'vitest';
import { syncEtag } from '$lib/models/sync';
import { widgetTemplates, type WidgetChange } from '$lib/models/widgets';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import type { WorkspaceController } from '$lib/controllers/workspace/workspace';
import { workspaceFixture } from '$lib/testing/workspace/fixtures/workspace';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { followNewer } from './widget-embed';

const { workspaceResourceKey } = new WorkspaceCommandRulesService();
const started: WorkspaceController[] = [];
afterEach(() => {
	for (const workspace of started.splice(0)) workspace.stop();
});

/** A checklist widget on this device at version 1, opened by an embed's draft. */
const embedded = async () => {
	const widget = widgetBuilder();
	const key = workspaceResourceKey({ type: 'widgets', id: [widget.id] });
	const fixture = workspaceFixture({ accountId: widget.userId });
	started.push(fixture.workspace);
	const stored = (value: typeof widget, version: bigint) => ({
		key,
		entry: {
			kind: 'present' as const,
			snapshot: { etag: syncEtag(version), value: { type: 'widgets' as const, value } }
		}
	});
	fixture.replica.seed(widget.userId, [stored(widget, 1n)]);
	const resources = await fixture.start(false);
	const draft = resources.draft({ type: 'widgets', id: [widget.id] });
	await draft.open();
	/** The agent's edit, as sync stores it on this device. */
	const arrives = async () => {
		fixture.replica.seed(widget.userId, [
			stored({ ...widget, title: 'Month-end checklist', dataRevision: 2 }, 2n)
		]);
		await fixture.replica.read(widget.userId);
	};
	return { widget, draft, arrives };
};

const tick: WidgetChange = {
	kind: 'data',
	patch: [{ op: 'replace', path: '/items/0/done', value: true }]
};

describe('A widget embedded in a note', () => {
	it('shows the version the agent saved once it arrives', async () => {
		const { draft, arrives } = await embedded();
		await arrives();
		followNewer(draft, false);
		expect(draft.value?.title).toBe('Month-end checklist');
	});

	it('keeps an unsent edit of its own rather than the version that arrived', async () => {
		const { widget, draft, arrives } = await embedded();
		await draft.stage({ kind: 'editWidget', widgetId: widget.id, change: tick });
		await arrives();
		followNewer(draft, false);
		const [first, ...rest] = widgetTemplates.checklist.data.items;
		expect(draft.value?.data.items).toEqual([{ ...first, done: true }, ...rest]);
	});

	it('waits while an edit of its own is still being written', async () => {
		const { widget, draft, arrives } = await embedded();
		await arrives();
		const writing = draft.stage({ kind: 'editWidget', widgetId: widget.id, change: tick });
		followNewer(draft, true);
		const title = draft.value?.title;
		await writing;
		expect(title).toBe(widget.title);
	});
});
