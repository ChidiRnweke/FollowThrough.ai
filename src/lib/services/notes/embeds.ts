import type { DiagramId } from '$lib/models/diagrams';
import type { ProseMirrorDocument, ProseMirrorNode } from '$lib/models/notes';
import type { NoteEmbed } from '$lib/models/previews';
import type { WidgetId } from '$lib/models/widgets';

/** Markers only draw.io XML carries, whatever language a code block was given. */
const DRAWIO_XML = /<mx(?:file|GraphModel)[\s>]/;

/** Every stored record id is a UUID; anything else in an embed can name no record. */
const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const recordId = (value: string | null | undefined): string | undefined =>
	value && RECORD_ID.test(value) ? value : undefined;

const textOf = (node: ProseMirrorNode): string =>
	node.type === 'text'
		? node.text
		: 'content' in node
			? (node.content ?? []).map(textOf).join('')
			: '';

const embedOf = (node: ProseMirrorNode): NoteEmbed | undefined => {
	switch (node.type) {
		case 'drawio': {
			const id = recordId(node.attrs?.diagramId);
			return id
				? { kind: 'drawio', diagramId: id as DiagramId }
				: { kind: 'unidentified_embed', embed: 'drawio' };
		}
		case 'widgetNode': {
			const id = recordId(node.attrs?.widgetId);
			return id
				? { kind: 'widget', widgetId: id as WidgetId }
				: { kind: 'unidentified_embed', embed: 'widget' };
		}
		case 'mermaid':
			return { kind: 'mermaid', source: textOf(node) };
		case 'codeBlock':
			return DRAWIO_XML.test(textOf(node))
				? { kind: 'drawio_code_block', language: node.attrs?.language ?? undefined }
				: undefined;
		default:
			return undefined;
	}
};

export interface NoteEmbedInventory {
	/** Every embed the editor draws as something other than text, in document order. */
	embeds(document: ProseMirrorDocument): readonly NoteEmbed[];
}

export class NoteEmbedService implements NoteEmbedInventory {
	embeds(document: ProseMirrorDocument): readonly NoteEmbed[] {
		const found: NoteEmbed[] = [];
		const walk = (node: ProseMirrorNode): void => {
			const embed = embedOf(node);
			if (embed) found.push(embed);
			else if ('content' in node) for (const child of node.content ?? []) walk(child);
		};
		for (const node of document.content ?? []) walk(node);
		return found;
	}
}
