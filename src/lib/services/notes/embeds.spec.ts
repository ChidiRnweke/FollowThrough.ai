import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import { NoteEmbedService } from '$lib/services/notes/embeds';
import { describe, expect, it } from 'vitest';

const markdown = new NoteMarkdownCodec();
const embeds = (body: string) => new NoteEmbedService().embeds(markdown.read(body).document);

describe("Listing a note's embeds", () => {
	it('lists draw.io, Mermaid and widget embeds in the order the note shows them', () => {
		expect(
			embeds(
				[
					'# Gateway',
					":::drawio {diagramId='0b7d3c1e-5a2f-4c3b-9d8e-1f2a3b4c5d6e'} :::",
					'```mermaid\ngraph TD\n  A --> B\n```',
					'- a list item',
					":::widgetNode {widgetId='7c9e6679-7425-40de-944b-e07fc1f90ae7'} :::"
				].join('\n\n')
			)
		).toEqual([
			{ kind: 'drawio', diagramId: '0b7d3c1e-5a2f-4c3b-9d8e-1f2a3b4c5d6e' },
			{ kind: 'mermaid', source: 'graph TD\n  A --> B' },
			{ kind: 'widget', widgetId: '7c9e6679-7425-40de-944b-e07fc1f90ae7' }
		]);
	});

	it('reports draw.io XML pasted as a code block, which the editor shows as code', () => {
		expect(
			embeds(
				'```drawio\n<mxfile><diagram><mxGraphModel><root/></mxGraphModel></diagram></mxfile>\n```'
			)
		).toEqual([{ kind: 'drawio_code_block', language: 'drawio' }]);
	});

	it('marks an embed whose id names no record, which the editor cannot show', () => {
		expect(embeds(":::drawio {diagramId='my-diagram'} :::")).toEqual([
			{ kind: 'unidentified_embed', embed: 'drawio' }
		]);
	});

	it('leaves ordinary code blocks and prose out', () => {
		expect(embeds('Some text.\n\n```ts\nconst mxfile = 1;\n```')).toEqual([]);
	});
});
