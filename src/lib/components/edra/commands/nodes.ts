import { Plugin } from '@tiptap/pm/state';
import {
	DrawioNode as DrawioSchema,
	MermaidNode as MermaidSchema,
	NoteLinkMark as NoteLinkSchema
} from '$lib/infrastructure/notes/schema/nodes';

export {
	AIHighlightNode,
	CalloutNode,
	IFrameNode,
	TodoNodeBase,
	WidgetNodeBase
} from '$lib/infrastructure/notes/schema/nodes';

export interface NoteLinkOptions {
	/**
	 * Follow a link. Returns whether it handled the click, so a host that cannot navigate
	 * leaves the event alone rather than swallowing it into a dead end.
	 */
	onOpen?: (noteId: string, options: { readonly background: boolean }) => boolean;
}

export const NoteLinkMark = NoteLinkSchema.extend<NoteLinkOptions>({
	addOptions() {
		return { onOpen: undefined };
	},
	/**
	 * StarterKit configures `link` with `openOnClick: false`, so a note link has to supply
	 * its own. Handled here rather than by an `<a href>` navigation so the target lands in
	 * the workbench instead of reloading the shell; ctrl/⌘-click opens it behind the
	 * current pane, matching the tree and the tab strip.
	 */
	addProseMirrorPlugins() {
		const onOpen = this.options.onOpen;
		if (!onOpen) return [];
		return [
			new Plugin({
				props: {
					handleClick: (_view, _pos, event) => {
						const target = event.target;
						if (!(target instanceof Element)) return false;
						const noteId = target.closest('a[data-note-id]')?.getAttribute('data-note-id');
						if (!noteId) return false;
						if (!onOpen(noteId, { background: event.metaKey || event.ctrlKey })) return false;
						event.preventDefault();
						return true;
					}
				}
			})
		];
	}
});

export interface MermaidOptions {
	onRevise?: (
		source: string,
		instruction: string
	) => Promise<{ readonly source: string; readonly title?: string }>;
	onConvert?: (source: string, instruction?: string) => Promise<string>;
	/** Stops a revision or conversion that is still running on the server. */
	onCancel?: (kind: 'revise' | 'convert') => void;
	onReview?: (reference: string) => void;
	onDismiss?: (reference: string) => Promise<void>;
}

export const MermaidNode = MermaidSchema.extend<MermaidOptions>({
	addOptions() {
		return {
			onRevise: undefined,
			onConvert: undefined,
			onReview: undefined,
			onDismiss: undefined
		};
	}
});

/** What the card draws of a diagram. */
export interface DrawioCardDiagram {
	readonly title?: string;
}

/** The size a stored preview states; one that states none is laid out at a default ratio. */
export type DrawioCardPreviewSize =
	| { readonly kind: 'sized'; readonly width: number; readonly height: number }
	| { readonly kind: 'unsized' };

/** What the card can draw in place: the stored preview, or nothing published yet. */
export type DrawioCardPreview =
	| { readonly kind: 'stored'; readonly svg: string; readonly size: DrawioCardPreviewSize }
	| { readonly kind: 'unpublished' };

/**
 * Which diagram a draw.io embed shows, as the app decides it for the note. The editor draws
 * the answer and never decides it: every reader of a note shares the one rule.
 */
export type DrawioEmbedView =
	| {
			readonly kind: 'resolved';
			readonly diagram: DrawioCardDiagram;
			/** The preview its last publish stored, with the size it states. */
			readonly preview: DrawioCardPreview;
	  }
	| { readonly kind: 'trashed'; readonly diagram: DrawioCardDiagram }
	| { readonly kind: 'unavailable' };

export interface DrawioOptions {
	/**
	 * Which diagram the embed with this id shows, for the note this editor holds. Every editor
	 * and read-only pane that draws a note's content supplies it; only the skill editor has none.
	 */
	getDiagram?: (reference: string) => DrawioEmbedView;
	resolveHref?: (reference: string) => string | undefined;
	/**
	 * `bounded` for a pane with a height cap (a compact approval half, a sync review side): the
	 * card is its title row and the drawing scaled to fit, never a clipped slice of it.
	 */
	fit: 'full' | 'bounded';
}

export const DrawioNode = DrawioSchema.extend<DrawioOptions>({
	addOptions() {
		return { getDiagram: undefined, resolveHref: undefined, fit: 'full' };
	}
});
