import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

const WIDGET_NODE = 'widgetNode';

/** What putting an embed back came to. A failure says why, for the reader who asked. */
export type WidgetRestore =
	{ readonly kind: 'restored' } | { readonly kind: 'failure'; readonly message: string };

/** An embed taken out of the note, and the way to put it back where it was. */
export interface WidgetRemoval {
	/** The widget the embed named; null for an embed that never recorded one. */
	readonly widgetId: string | null;
	/** Puts the embed back where it was, wherever later edits have moved that place. */
	restore(): WidgetRestore;
	/** Stops following the place, once nothing can restore it any more. */
	forget(): void;
}

export interface WidgetRemovalsOptions {
	/** Told of each embed the author takes out, so the note can say what that did and did not do. */
	onRemove?: (removal: WidgetRemoval) => void;
	/**
	 * Told when a removal can no longer be undone from outside: its embed is back (an undo, a
	 * paste), the document was replaced, or the editor closed. Whatever offered Undo withdraws it.
	 */
	onEnd?: (removal: WidgetRemoval) => void;
}

/** A removed embed and where it would go back, kept in step with every later edit. */
interface Tracked {
	readonly widgetId: string | null;
	readonly removal: WidgetRemoval;
	/** How many embeds of the same widget the note kept; one more means this one came back. */
	readonly kept: number;
	position: number;
}

interface WidgetRemovalsStorage {
	readonly tracked: Set<Tracked>;
}

declare module '@tiptap/core' {
	interface Storage {
		widgetRemovals: WidgetRemovalsStorage;
	}
	interface Commands<ReturnType> {
		widgetRemovals: {
			/** Ends every removal: the document was replaced from elsewhere, so no place survives. */
			forgetWidgetRemovals: () => ReturnType;
		};
	}
}

/** Each widget embed in a document, by position. */
const embeds = (doc: ProseMirrorNode): readonly { id: string | null; position: number }[] => {
	const found: { id: string | null; position: number }[] = [];
	doc.descendants((node, position) => {
		if (node.type.name !== WIDGET_NODE) return true;
		const id = node.attrs.widgetId;
		found.push({ id: typeof id === 'string' ? id : null, position });
		return false;
	});
	return found;
};

/** The history's own transactions: an undo or a redo is the author reversing, not removing. */
const HISTORY_META = 'history$';

/**
 * Notices an embed leaving the note. Deleting one was silent, and nothing said that the widget
 * itself stays in its project; this reports each removal with a way to undo it.
 *
 * Only the author's own removals count: a move by drag takes the embed out and puts it back in
 * one transaction; an undo or a redo is the history, which the author already sees; a change
 * that is not the author's (`addToHistory: false`) is not one. A removal ends, and stops offering
 * its Undo, as soon as its embed is back (a paste after a cut, an undo), the host replaces the
 * whole document (`forgetWidgetRemovals`), or the editor closes.
 */
export const WidgetRemovals = Extension.create<WidgetRemovalsOptions, WidgetRemovalsStorage>({
	name: 'widgetRemovals',
	addOptions() {
		return { onRemove: undefined, onEnd: undefined };
	},
	addStorage() {
		return { tracked: new Set<Tracked>() };
	},
	addCommands() {
		return {
			forgetWidgetRemovals: () => () => {
				for (const entry of [...this.storage.tracked]) {
					this.storage.tracked.delete(entry);
					this.options.onEnd?.(entry.removal);
				}
				return true;
			}
		};
	},
	onDestroy() {
		for (const entry of [...this.storage.tracked]) {
			this.storage.tracked.delete(entry);
			this.options.onEnd?.(entry.removal);
		}
	},
	onTransaction({ transaction }) {
		const tracked = this.storage.tracked;
		for (const entry of tracked) entry.position = transaction.mapping.map(entry.position, -1);
		if (!transaction.docChanged) return;
		const after = embeds(transaction.doc);
		const counts = new Map<string | null, number>();
		for (const embed of after) counts.set(embed.id, (counts.get(embed.id) ?? 0) + 1);
		// An embed back in the note ends its removal, whoever put it back. A note may embed one
		// widget twice, so "back" is one more embed of it than the removal left.
		for (const entry of [...tracked])
			if ((counts.get(entry.widgetId) ?? 0) > entry.kept) {
				tracked.delete(entry);
				this.options.onEnd?.(entry.removal);
			}
		if (transaction.getMeta('addToHistory') === false || transaction.getMeta(HISTORY_META)) return;
		const remaining = new Map(counts);
		const removed = embeds(transaction.before).filter((embed) => {
			const left = remaining.get(embed.id) ?? 0;
			if (left > 0) {
				remaining.set(embed.id, left - 1);
				return false;
			}
			return true;
		});
		const editor = this.editor;
		for (const embed of removed) {
			const removal: WidgetRemoval = {
				widgetId: embed.id,
				restore: () => {
					if (editor.isDestroyed)
						return {
							kind: 'failure',
							message: 'The note was closed, so the widget cannot be put back. Insert it again.'
						};
					if (!tracked.delete(entry))
						return {
							kind: 'failure',
							message: 'The widget is back in this note already.'
						};
					const position = Math.min(entry.position, editor.state.doc.content.size);
					editor
						.chain()
						.insertContentAt(position, { type: WIDGET_NODE, attrs: { widgetId: embed.id } })
						.run();
					return { kind: 'restored' };
				},
				forget: () => void tracked.delete(entry)
			};
			const entry: Tracked = {
				widgetId: embed.id,
				removal,
				kept: counts.get(embed.id) ?? 0,
				position: transaction.mapping.map(embed.position, -1)
			};
			tracked.add(entry);
			this.options.onRemove?.(removal);
		}
	}
});
