import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { type WidgetChange } from '$lib/models/widgets';
import { offlineWorkspace } from '$lib/testing/workspace/fixtures/workspace';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { SyncFollower } from './follow-sync.svelte';

const widget = widgetBuilder();
const tick: WidgetChange = {
	kind: 'data',
	patch: [{ op: 'replace', path: '/items/0/done', value: true }]
};

let fixture: Awaited<ReturnType<typeof offlineWorkspace>>;
afterEach(() => fixture.workspace.stop());

/** A widget surface's draft, followed by the shared rule, and the agent's edit arriving. */
const surface = async () => {
	fixture = await offlineWorkspace(widget.userId);
	await fixture.store({ type: 'widgets', value: widget }, 1n);
	const draft = fixture.resources.draft({ type: 'widgets', id: [widget.id] });
	await draft.open();
	let follower: SyncFollower | undefined;
	const stop = $effect.root(() => {
		follower = new SyncFollower(() => draft);
	});
	const arrives = () =>
		fixture.store(
			{ type: 'widgets', value: { ...widget, title: 'Month-end checklist', dataRevision: 2 } },
			2n
		);
	return { draft, follower: follower!, stop, arrives };
};

describe('The rule a widget page and an embed share', () => {
	it('shows a version made elsewhere once it arrives', async () => {
		const { draft, stop, arrives } = await surface();
		await arrives();
		flushSync();
		stop();
		expect(draft.value?.title).toBe('Month-end checklist');
	});

	it('holds back a version that arrives while a write of its own is on its way', async () => {
		const { draft, follower, stop, arrives } = await surface();
		const held = fixture.replica.pauseTransaction();
		const writing = follower.write(() =>
			draft.stage({ kind: 'editWidget', widgetId: widget.id, change: tick })
		);
		await held.started;
		await arrives();
		flushSync();
		const title = draft.value?.title;
		held.release();
		await writing;
		stop();
		expect(title).toBe(widget.title);
	});

	it('keeps following after a write that throws before it returns', async () => {
		const { draft, follower, stop, arrives } = await surface();
		await Promise.resolve()
			.then(() =>
				follower.write((): Promise<void> => {
					throw new Error('The write could not start');
				})
			)
			.then(
				() => 'written',
				() => 'failed'
			);
		await arrives();
		flushSync();
		stop();
		expect(draft.value?.title).toBe('Month-end checklist');
	});

	it('keeps following after a write that fails', async () => {
		const { draft, follower, stop, arrives } = await surface();
		await follower
			.write(() => Promise.reject(new Error('The write failed')))
			.then(
				() => 'written',
				() => 'failed'
			);
		await arrives();
		flushSync();
		stop();
		expect(draft.value?.title).toBe('Month-end checklist');
	});
});
