import type { CacheAccess } from '$lib/models/sync';
import type { Widget } from '$lib/models/widgets';

/**
 * What an embed in a note can show for the widget it names.
 *
 * Every way a lookup can end is its own arm, because each says something different to the reader
 * and offers a different way out. The embed once read only `failure`, so a widget the server
 * reported missing (`unavailable`) or deleted (`deleted`) fell through to "Loading the widget…"
 * and stayed there: a lookup miss that looked like a load.
 */
export type WidgetEmbedState =
	| { readonly kind: 'ready'; readonly widget: Widget }
	| { readonly kind: 'trashed'; readonly widget: Widget }
	| { readonly kind: 'loading' }
	/** Deleted forever: the workspace holds its tombstone. */
	| { readonly kind: 'deleted' }
	/** The server has no widget with this id, or the note never recorded one. */
	| { readonly kind: 'not-found' }
	/** Not downloaded, and the device is offline, so it cannot be asked for. */
	| { readonly kind: 'offline' }
	| { readonly kind: 'failed'; readonly message: string };

/**
 * The embed's state from the workspace's answer for its widget. `unavailable` means two things
 * the reader must be told apart: online, the server was asked and has no such widget; offline,
 * nobody could be asked.
 */
export const widgetEmbedState = (
	access: CacheAccess<Widget>,
	online: boolean
): WidgetEmbedState => {
	switch (access.kind) {
		case 'ready':
			return access.value.archivedAt
				? { kind: 'trashed', widget: access.value }
				: { kind: 'ready', widget: access.value };
		case 'wait':
			return { kind: 'loading' };
		case 'deleted':
			return { kind: 'deleted' };
		case 'unavailable':
			return online ? { kind: 'not-found' } : { kind: 'offline' };
		case 'failure':
			return { kind: 'failed', message: access.message };
	}
};

/** An embed's draft, as far as following a version made elsewhere needs it. */
export interface FollowedDraft<T> {
	/** A version this draft has not seen, set only while it holds no unsent edit of its own. */
	readonly newer: T | null;
	adopt(): T;
}

/**
 * Moves an embed to a version made elsewhere (the agent's edit, another tab, the widget's page)
 * once it arrives. Without this the embed kept the version it opened with until the note was
 * opened again. `newer` is empty while the embed has an unsent edit, so adopting never drops one.
 */
export const followNewer = <T>(draft: FollowedDraft<T>): void => {
	if (draft.newer) draft.adopt();
};
