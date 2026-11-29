import { toolFailureSchema } from '$lib/models/agent/tool-failure';
import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import { agentFilesFixture } from '$lib/testing/agent/fixtures/files';
import { reviewedNoteFixture } from '$lib/testing/notes/fixtures/reviewed-changes';
import { testTokenizer } from '$lib/testing/tokenization/fixtures/tokenizer';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import { z } from 'zod';
const noteMarkdown = new NoteMarkdownCodec();

import type { McpScope } from '$lib/models/identity';
import { createMcpToolSurface } from '$lib/server/factories/agent/mcp-tool-factory';
import type { ControllerFactory } from '$lib/server/factories/controller-factory';
import { createMcpToolDefinitions } from '$lib/testing/agent/fixtures/tool-surface';
import {
	noteBuilder,
	testNoteId,
	testNow,
	testProjectId,
	testProvenanceId,
	testDiagramId
} from '$lib/testing/workspace/fixtures/domain-builders';
import type { NotesController } from '$lib/server/controllers/notes/controller';
import type { PreviewsController } from '$lib/server/controllers/previews/controller';
import type { DiagramStudioController } from '$lib/server/controllers/diagram-studio/controller';
import type { CreateDiagramInput } from '$lib/models/diagrams';
import { VALID_DRAWIO_XML } from '$lib/testing/diagrams/fixtures/drawio';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';

const connect = async (
	scope: McpScope,
	options: {
		factory?: ControllerFactory;
		disabled?: readonly string[];
	} = {}
): Promise<Client> => {
	const session = createMcpToolDefinitions(
		testTokenizer,
		options.factory ?? ({} as ControllerFactory),
		{ provenanceId: testProvenanceId() },
		{ isEnabled: (name) => !(options.disabled ?? []).includes(name) }
	).open(scope);
	const server = createMcpToolSurface(session).open('https://notes.example.test');
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const client = new Client({ name: 'test', version: '1.0.0' });
	await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
	return client;
};

const toolNames = async (scope: McpScope): Promise<string[]> => {
	const { tools } = await (await connect(scope)).listTools();
	return tools.map((tool) => tool.name).sort();
};

describe('MCP tool surface', () => {
	it("names itself with the app's own icons, so a host does not guess one from the domain", async () => {
		const client = await connect('read');
		expect(client.getServerVersion()).toMatchObject({
			title: 'FollowThrough',
			websiteUrl: 'https://notes.example.test',
			icons: [
				{ src: 'https://notes.example.test/icons/followthrough.svg', mimeType: 'image/svg+xml' },
				{
					src: 'https://notes.example.test/icons/followthrough-512.png',
					mimeType: 'image/png',
					sizes: ['512x512']
				}
			]
		});
	});

	it('lists the long-tail tools beside the first-class ones', async () => {
		const names = await toolNames('full');
		expect(
			['archive_note', 'restore_note', 'rename_note', 'create_todo', 'get_note'].filter(
				(name) => !names.includes(name)
			)
		).toEqual([]);
	});

	it('offers no search tool of its own, because a host searches the listed tools itself', async () => {
		expect(await toolNames('full')).not.toContain('search_tools');
	});

	it('archives a note on a fresh connection', async () => {
		const archived: string[] = [];
		const notes = capabilityDependencies<NotesController>({
			archive: async (input) => {
				archived.push(input.noteId);
				return { note: noteBuilder({ id: input.noteId, archivedAt: testNow }) };
			}
		});
		const client = await connect('full', {
			factory: capabilityDependencies<ControllerFactory>({ notes: () => notes })
		});
		const result = await client.callTool({
			name: 'archive_note',
			arguments: { noteId: testNoteId(4) }
		});
		expect({ isError: result.isError ?? false, archived }).toEqual({
			isError: false,
			archived: [testNoteId(4)]
		});
	});

	it('withholds the proposal tool from a read-scoped token', async () => {
		expect(await toolNames('read')).not.toContain('propose_memory_change');
	});

	it('marks read tools as read-only for the host', async () => {
		const { tools } = await (await connect('read')).listTools();
		const search = tools.find((tool) => tool.name === 'search');
		expect(search?.annotations?.readOnlyHint).toBe(true);
	});

	it('publishes an input schema the host can validate against', async () => {
		const { tools } = await (await connect('full')).listTools();
		const note = tools.find((tool) => tool.name === 'get_note');
		expect(note?.inputSchema.required).toEqual(['noteId']);
	});

	it('lists no mutation or proposal tool on a read-scoped token', async () => {
		const { tools } = await (await connect('read')).listTools();
		expect(
			tools.filter((tool) => tool.annotations?.readOnlyHint !== true).map((tool) => tool.name)
		).toEqual([]);
	});

	it('lists no tool that creates an access token', async () => {
		expect((await toolNames('full')).filter((name) => name.includes('token'))).toEqual([]);
	});

	it('publishes the compact save_note schema', async () => {
		const { tools } = await (await connect('full')).listTools();
		const save = tools.find((tool) => tool.name === 'save_note');
		expect(save?.inputSchema.required?.toSorted()).toEqual(['markdown', 'noteId']);
	});

	it('rejects a payload that does not match the target schema', async () => {
		const client = await connect('full');
		const result = await client.callTool({
			name: 'create_todo',
			arguments: {}
		});
		expect(result.isError).toBe(true);
	});
});

describe('Deselected tools over MCP', () => {
	it('stops advertising a deselected first-class tool', async () => {
		const client = await connect('full', { disabled: ['get_note'] });
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name)).not.toContain('get_note');
	});

	it('neither lists nor runs a deselected long-tail tool', async () => {
		const client = await connect('full', { disabled: ['archive_project'] });
		const { tools } = await client.listTools();
		const called = await client.callTool({
			name: 'archive_project',
			arguments: { projectId: testProjectId() }
		});
		expect({
			listed: tools.some((tool) => tool.name === 'archive_project'),
			called: readFailure(called).code
		}).toEqual({ listed: false, called: 'TOOL_NOT_AVAILABLE' });
	});
});

const failureResult = z.object({
	isError: z.literal(true),
	content: z.tuple([z.object({ type: z.literal('text'), text: z.string() })])
});
const readFailure = (result: Awaited<ReturnType<Client['callTool']>>) => {
	const payload = failureResult.parse(result);
	return toolFailureSchema.parse(JSON.parse(payload.content[0].text));
};

describe('MCP lifecycle failure contract', () => {
	it.each([[], Array.from({ length: 6 }, () => ({ oldText: 'Monday', newText: 'Tuesday' }))])(
		'returns application validation as a structured tool error for edits %j',
		async (edits) => {
			const note = noteBuilder({ ...noteMarkdown.read('Launch Monday.') });
			const fixture = reviewedNoteFixture(note);
			const client = await connect('full', { factory: fixture.factory });
			const failure = readFailure(
				await client.callTool({ name: 'edit_note', arguments: { noteId: note.id, edits } })
			);
			expect({
				code: failure.code,
				recovery: failure.recovery,
				body: fixture.content.notes[0].plainText
			}).toEqual({
				code: 'VALIDATION',
				recovery: 'Read the failure, correct the arguments it names, and call the tool again.',
				body: 'Launch Monday.'
			});
		}
	);
	it('allows a corrected call after validation fails', async () => {
		const note = noteBuilder({ ...noteMarkdown.read('Launch Monday.') });
		const fixture = reviewedNoteFixture(note);
		const client = await connect('full', { factory: fixture.factory });
		await client.callTool({ name: 'edit_note', arguments: { noteId: note.id, edits: [] } });
		await client.callTool({
			name: 'edit_note',
			arguments: { noteId: note.id, edits: [{ oldText: 'Monday', newText: 'Tuesday' }] }
		});
		expect(fixture.content.notes[0].plainText).toBe('Launch Tuesday.');
	});
	it('marks returned preparation failures as tool errors', async () => {
		const note = noteBuilder({ ...noteMarkdown.read('Launch Monday.') });
		const client = await connect('full', { factory: reviewedNoteFixture(note).factory });
		const failure = readFailure(
			await client.callTool({
				name: 'edit_note',
				arguments: { noteId: note.id, edits: [{ oldText: 'Friday', newText: 'Tuesday' }] }
			})
		);
		expect(failure).toMatchObject({
			kind: 'failure',
			code: 'NOTE_REVIEW_FAILED',
			details: { problems: [expect.stringContaining('not found')] }
		});
	});
	it('keeps internal preparation details out of the MCP response', async () => {
		const note = noteBuilder();
		const fixture = reviewedNoteFixture(note, {
			read: () => {
				throw new TypeError('private converter implementation');
			},
			write: noteMarkdown.write
		});
		const client = await connect('full', { factory: fixture.factory });
		const failure = readFailure(
			await client.callTool({
				name: 'save_note',
				arguments: { noteId: note.id, markdown: '# Release' }
			})
		);
		expect(failure).toEqual({
			kind: 'failure',
			code: 'INTERNAL_ERROR',
			message:
				'The application failed while handling this call. The fault is ours, not your arguments.',
			recovery:
				'Do not retry this call. Changing the arguments will not change the result. Tell the user what you were trying to do, then continue with the rest of the task or stop.',
			details: {}
		});
	});
	it('uses the common envelope for an unavailable tool', async () => {
		const client = await connect('read');
		expect(readFailure(await client.callTool({ name: 'save_note', arguments: {} })).code).toBe(
			'TOOL_NOT_AVAILABLE'
		);
	});
});

it('returns an execution-time domain refusal as a canonical MCP failure', async () => {
	const note = noteBuilder();
	const fixture = reviewedNoteFixture(note);
	fixture.content.notes = [];
	const client = await connect('full', { factory: fixture.factory });
	expect(
		readFailure(
			await client.callTool({
				name: 'save_note',
				arguments: { noteId: note.id, markdown: 'Changed body' }
			})
		).code
	).toBe('NOT_FOUND');
});

it('preserves the exact file recovery call in an MCP error result', async () => {
	const nextActions = [
		{
			reason: 'List / to choose an exact existing path.',
			tool: 'ls' as const,
			arguments: { path: '/' }
		}
	];
	const files = agentFilesFixture();
	const factory = capabilityDependencies<ControllerFactory>({ agentFiles: () => files });
	const client = await connect('full', { factory });
	expect(
		readFailure(await client.callTool({ name: 'ls', arguments: { path: '/missing' } }))
	).toEqual({
		kind: 'failure',
		code: 'path_not_found',
		message: 'No file or directory exists at /missing. The path was not changed or guessed.',
		recovery: 'Follow the exact nextActions below.',
		details: { requestedPath: '/missing', nextActions }
	});
});

it('accepts omitted MCP arguments when every application field is optional', async () => {
	const files = agentFilesFixture();
	const factory = capabilityDependencies<ControllerFactory>({ agentFiles: () => files });
	const client = await connect('full', { factory });
	const result = await client.callTool({ name: 'ls' });
	expect(result).toMatchObject({
		content: [{ type: 'text', text: JSON.stringify({ kind: 'listed', path: '/', entries: [] }) }]
	});
});

describe('Checking work over MCP', () => {
	it('returns a note preview as a report followed by the image each entry names', async () => {
		const image = { pngBase64: 'iVBORw0KGgo=', width: 120, height: 40 };
		const previews = capabilityDependencies<PreviewsController>({
			previewNote: async (input) => ({
				noteId: input.noteId,
				title: 'Gateway design',
				entries: [
					{ kind: 'mermaid', outcome: { kind: 'rendered', image } },
					{ kind: 'drawio_code_block', language: 'drawio' }
				]
			})
		});
		const client = await connect('read', {
			factory: capabilityDependencies<ControllerFactory>({ previews: () => previews })
		});
		const result = await client.callTool({
			name: 'preview_note',
			arguments: { noteId: testNoteId(1) }
		});
		const [report, ...images] = z
			.tuple([z.object({ type: z.literal('text'), text: z.string() })], z.object({}).passthrough())
			.parse(result.content);
		expect({ report: JSON.parse(report.text), images }).toEqual({
			report: {
				noteId: testNoteId(1),
				title: 'Gateway design',
				embeds: [
					{ kind: 'mermaid', status: 'rendered', image: 1 },
					{
						kind: 'code_block',
						language: 'drawio',
						status: 'shows_as_code',
						advice: expect.stringContaining('create_diagram')
					}
				],
				images: 1
			},
			images: [{ type: 'image', data: image.pngBase64, mimeType: 'image/png' }]
		});
	});

	it('creates a draw.io diagram with no conversation and hands back its embed line', async () => {
		const created: CreateDiagramInput[] = [];
		const studio = capabilityDependencies<DiagramStudioController>({
			createDiagram: async (input) => {
				if (input.projectId === undefined) throw new Error('No project');
				created.push({ ...input, projectId: input.projectId });
				return { diagramId: testDiagramId(1), revision: 1, published: true };
			}
		});
		const client = await connect('full', {
			factory: capabilityDependencies<ControllerFactory>({ diagramStudio: () => studio })
		});
		const result = await client.callTool({
			name: 'create_diagram',
			arguments: { projectId: testProjectId(), source: VALID_DRAWIO_XML }
		});
		const text = z
			.tuple([z.object({ type: z.literal('text'), text: z.string() })])
			.parse(result.content)[0].text;
		expect({
			origins: created.map((input) => input.origin),
			embed: JSON.parse(text).embed
		}).toEqual({
			origins: [{ kind: 'mcp_client' }],
			embed: `:::drawio {diagramId='${testDiagramId(1)}'} :::`
		});
	});

	it('creates a batch of diagrams and hands back their embed lines in the order given', async () => {
		const studio = capabilityDependencies<DiagramStudioController>({
			createDiagrams: async (input) => ({
				diagrams: input.diagrams.map((diagram, index) => ({
					diagramId: testDiagramId(index + 1),
					...(diagram.title ? { title: diagram.title } : {}),
					revision: 1,
					published: true
				}))
			})
		});
		const client = await connect('full', {
			factory: capabilityDependencies<ControllerFactory>({ diagramStudio: () => studio })
		});
		const result = await client.callTool({
			name: 'create_diagrams',
			arguments: {
				projectId: testProjectId(),
				diagrams: [
					{ source: VALID_DRAWIO_XML, title: 'Figure 1' },
					{ source: VALID_DRAWIO_XML, title: 'Figure 2' }
				]
			}
		});
		const text = z
			.tuple([z.object({ type: z.literal('text'), text: z.string() })])
			.parse(result.content)[0].text;
		expect(
			JSON.parse(text).diagrams.map((diagram: { title: string; embed: string }) => [
				diagram.title,
				diagram.embed
			])
		).toEqual([
			['Figure 1', `:::drawio {diagramId='${testDiagramId(1)}'} :::`],
			['Figure 2', `:::drawio {diagramId='${testDiagramId(2)}'} :::`]
		]);
	});
});
