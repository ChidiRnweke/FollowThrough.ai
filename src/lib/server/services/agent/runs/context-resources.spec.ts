import { createTestAgentContext as createAgentContext } from '$lib/testing/agent/fixtures/context-formatter';
import { afterEach, describe, expect, it } from 'vitest';
import { type AttachedResource } from './context';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { attachmentViewBuilder } from '$lib/testing/attachments/fixtures/views';
import {
	diagramBuilder,
	projectBuilder,
	runAgentInputBuilder,
	madeFromNote
} from '$lib/testing/workspace/fixtures/domain-builders';
import type { DrawioDiagram } from '$lib/models/diagrams';

const formatted = (resource: AttachedResource) =>
	createAgentContext().build(runAgentInputBuilder(), {
		base: {},
		skills: [],
		contextNotes: [],
		contextResources: [resource],
		profileMemory: []
	}).contextResources[0];

const drawio = (): DrawioDiagram => ({
	...diagramBuilder(madeFromNote()),
	kind: 'drawio',
	source: '<mxfile><diagram><mxGraphModel/></diagram></mxfile>',
	searchableText: 'Gateway Billing',
	currentRevision: 1,
	publishedRevision: 1
});

afterEach(() => {
	delete process.env.CONTEXT_NOTE_TOKEN_LIMIT;
});

describe('Attached resource context', () => {
	it('inlines a widget as its layout and data', () => {
		const widget = widgetBuilder();
		expect(formatted({ kind: 'widget', widget })).toMatchObject({
			text: {
				inclusion: 'inline',
				text: JSON.stringify({ layout: widget.layout, data: widget.data }, null, 2)
			}
		});
	});

	it('withholds a widget over the token limit', () => {
		process.env.CONTEXT_NOTE_TOKEN_LIMIT = '1';
		expect(formatted({ kind: 'widget', widget: widgetBuilder() })).toMatchObject({
			text: { inclusion: 'too_large' }
		});
	});

	it('inlines a draw.io diagram as its labels, not its XML', () => {
		expect(formatted({ kind: 'diagram', diagram: drawio(), filePath: '/d.drawio' })).toMatchObject({
			text: { inclusion: 'inline', text: 'Gateway Billing' }
		});
	});

	it('inlines a Mermaid diagram as its source', () => {
		expect(
			formatted({ kind: 'diagram', diagram: diagramBuilder(madeFromNote()), filePath: '/d.mmd' })
		).toMatchObject({ text: { inclusion: 'inline', text: 'flowchart LR\nA --> B' } });
	});

	it('inlines a file as its extracted text', () => {
		expect(
			formatted({ kind: 'attachment', view: attachmentViewBuilder(), filePath: '/a.txt' })
		).toMatchObject({
			content: {
				kind: 'extracted',
				filePath: '/a.txt',
				text: { inclusion: 'inline', text: 'The launch moves to March.' }
			}
		});
	});

	it('inlines a connection map as both of its tables', () => {
		const tables = { nodes: 'key,kind\r\nnote:1,note\r\n', edges: 'item_a,item_b\r\nA,B\r\n' };
		const resource = formatted({ kind: 'connections', project: projectBuilder(), tables });
		const body =
			resource?.kind === 'connections' && resource.text.inclusion === 'inline'
				? resource.text.text
				: '';
		expect({
			nodes: body.includes(`nodes.csv\n${tables.nodes}`),
			edges: body.includes(`edges.csv\n${tables.edges}`)
		}).toEqual({ nodes: true, edges: true });
	});

	it('withholds a connection map over the token limit', () => {
		process.env.CONTEXT_NOTE_TOKEN_LIMIT = '1';
		const tables = { nodes: 'key,kind\r\n', edges: 'item_a,item_b\r\n' };
		expect(formatted({ kind: 'connections', project: projectBuilder(), tables })).toMatchObject({
			text: { inclusion: 'too_large' }
		});
	});

	it('reports a file still being processed instead of an empty body', () => {
		const view = attachmentViewBuilder({
			version: { extractedText: undefined, processingStatus: 'processing' }
		});
		expect(formatted({ kind: 'attachment', view, filePath: '/a.txt' })).toMatchObject({
			content: { kind: 'not_extracted', processingStatus: 'processing' }
		});
	});
});
