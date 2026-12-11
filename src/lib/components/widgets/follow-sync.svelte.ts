import { untrack } from 'svelte';
import { followNewer, type FollowedDraft } from './widget-embed';

/**
 * The one rule by which a widget surface (its page, an embed in a note) follows a version made
 * elsewhere: adopt it as soon as it arrives, except while an edit of the surface's own is being
 * written, when adopting would put the arrived version over the edit on its way to the queue.
 * Create it while a component initialises; route every write of the surface through `write`.
 */
export class SyncFollower {
	#writing = $state(0);

	/** `draft` answers null while the surface has no widget to follow, such as an embed without an id. */
	constructor(draft: () => FollowedDraft<unknown> | null) {
		$effect(() => {
			const waiting = this.#writing > 0;
			const current = draft();
			if (current?.newer) untrack(() => followNewer(current, waiting));
		});
	}

	/** Runs one of the surface's own writes, holding back newer versions until it settles. */
	write<T>(work: () => Promise<T>): Promise<T> {
		this.#writing += 1;
		// Started inside a promise, so a write that throws before it returns one still settles,
		// and the surface goes back to following sync.
		return Promise.resolve()
			.then(work)
			.finally(() => (this.#writing -= 1));
	}
}
