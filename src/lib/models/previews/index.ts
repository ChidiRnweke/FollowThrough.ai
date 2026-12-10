import type { WidgetReport } from '$lib/models/widgets';
import type { DiagramId, DiagramKind } from '$lib/models/diagrams';
import type { NoteId } from '$lib/models/notes';
import type { WidgetId } from '$lib/models/widgets';

/**
 * Rendered previews of what a user would see: a diagram drawn to a picture, and a note's
 * embeds checked one by one (ADR 0054). They exist so an MCP host, which cannot open the
 * app, can check its own work.
 */

export interface PreviewDiagramInput {
	readonly diagramId: DiagramId;
}

export interface PreviewNoteInput {
	readonly noteId: NoteId;
}

/** A PNG as base64 without a `data:` prefix, which is how MCP image content carries it. */
export interface PreviewImage {
	readonly pngBase64: string;
	readonly width: number;
	readonly height: number;
}

/** What a renderer is asked to draw. */
export type DiagramPreviewSource =
	| { readonly kind: 'mermaid'; readonly source: string }
	/** Uncompressed mxfile XML, as a draw.io diagram stores it. */
	| { readonly kind: 'drawio'; readonly xml: string };

/** One drawing's outcome. A source the renderer refuses is a value, so one bad diagram does not hide the rest. */
export type DiagramPreviewOutcome =
	| { readonly kind: 'rendered'; readonly image: PreviewImage }
	| { readonly kind: 'failure'; readonly message: string };

/**
 * Everything a note embeds that the editor draws as something other than text, in document
 * order. A draw.io or widget node whose id is missing or is not an id at all is its own arm:
 * the editor finds nothing to show for it, and an agent that wrote one needs to hear so.
 */
export type NoteEmbed =
	| { readonly kind: 'drawio'; readonly diagramId: DiagramId }
	| { readonly kind: 'mermaid'; readonly source: string }
	| { readonly kind: 'widget'; readonly widgetId: WidgetId }
	| { readonly kind: 'unidentified_embed'; readonly embed: 'drawio' | 'widget' }
	/**
	 * A code block holding draw.io XML. The editor shows it as code, never as a diagram, which
	 * is the mistake an agent makes when it pastes a diagram into a note.
	 */
	| { readonly kind: 'drawio_code_block'; readonly language: string | undefined };

/**
 * A stored diagram, drawn as it stands. Only draw.io has publication, so only its arm says
 * whether what was drawn is what the user has published: a draft is drawn as the draft.
 */
export type DiagramPreview = {
	readonly diagramId: DiagramId;
	readonly title?: string;
	readonly outcome: DiagramPreviewOutcome;
} & (
	| { readonly kind: Extract<DiagramKind, 'drawio'>; readonly published: boolean }
	| { readonly kind: Extract<DiagramKind, 'mermaid'> }
);

/** How one embed of a note renders. */
export type NotePreviewEntry =
	| {
			readonly kind: 'drawio';
			readonly diagramId: DiagramId;
			readonly resolution:
				| {
						readonly kind: 'drawn';
						readonly title?: string;
						readonly published: boolean;
						readonly outcome: DiagramPreviewOutcome;
				  }
				| { readonly kind: 'trashed' }
				/** It does not exist, is another user's, belongs to another project, or is not draw.io. */
				| { readonly kind: 'unavailable' };
	  }
	| { readonly kind: 'mermaid'; readonly outcome: DiagramPreviewOutcome }
	| {
			readonly kind: 'widget';
			readonly widgetId: WidgetId;
			readonly outcome:
				| { readonly kind: 'resolved'; readonly title: string; readonly report: WidgetReport }
				| { readonly kind: 'trashed' }
				| { readonly kind: 'unavailable' };
	  }
	| { readonly kind: 'unidentified_embed'; readonly embed: 'drawio' | 'widget' }
	| { readonly kind: 'drawio_code_block'; readonly language: string | undefined };

export interface NotePreview {
	readonly noteId: NoteId;
	readonly title: string;
	readonly entries: readonly NotePreviewEntry[];
}
