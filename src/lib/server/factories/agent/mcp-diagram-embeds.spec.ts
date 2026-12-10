import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import {
	noteRecordSchema,
	projectRecordSchema,
	resourceDataSchemas,
	type WorkspaceRecord
} from '$lib/models/workspace-records';
import { createMcpToolSurface } from '$lib/server/factories/agent/mcp-tool-factory';
import type { ControllerFactory } from '$lib/server/factories/controller-factory';
import { createMcpToolDefinitions } from '$lib/testing/agent/fixtures/tool-surface';
import { VALID_DRAWIO_XML } from '$lib/testing/diagrams/fixtures/drawio';
import { diagramStudioFixture } from '$lib/testing/diagrams/fixtures/studio';
import { reviewedNoteFixture } from '$lib/testing/notes/fixtures/reviewed-changes';
import { testTokenizer } from '$lib/testing/tokenization/fixtures/tokenizer';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import {
	noteBuilder,
	projectBuilder,
	testProjectId,
	testProvenanceId
} from '$lib/testing/workspace/fixtures/domain-builders';

const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

const noteMarkdown = new NoteMarkdownCodec();

const textResult = z.object({
	content: z.tuple([z.object({ type: z.literal('text'), text: z.string() })])
});
const createdDiagram = z.object({ diagramId: z.string(), embed: z.string() });

const call = async (client: Client, name: string, args: Record<string, unknown>) =>
	JSON.parse(textResult.parse(await client.callTool({ name, arguments: args })).content[0].text);

/**
 * An MCP host draws a figure with `create_diagram` and puts the embed line it returns into a
 * note with `edit_note`, the way a host wrote the eleven figures of one design note. The note
 * then opens in the app from the downloaded workspace.
 */
const hostEmbedsDiagram = async () => {
	const project = projectBuilder();
	const note = noteBuilder({ ...noteMarkdown.read('# Design\n\nThe request path.') });
	const studio = diagramStudioFixture(project);
	const notes = reviewedNoteFixture(note);
	const session = createMcpToolDefinitions(
		testTokenizer,
		capabilityDependencies<ControllerFactory>({
			notes: () => notes.controller,
			diagramStudio: () => studio.controller
		}),
		{ provenanceId: testProvenanceId() },
		{ isEnabled: () => true }
	).open('full');
	const server = createMcpToolSurface(session).open('https://notes.example.test');
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const client = new Client({ name: 'host', version: '1.0.0' });
	await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);

	const created = createdDiagram.parse(
		await call(client, 'create_diagram', {
			projectId: testProjectId(),
			title: 'Request flow',
			source: VALID_DRAWIO_XML
		})
	);
	await call(client, 'edit_note', {
		noteId: note.id,
		edits: [{ oldText: 'The request path.', newText: `The request path.\n\n${created.embed}` }]
	});
	const records: WorkspaceRecord[] = [
		{ type: 'projects', value: projectRecordSchema.parse(project) },
		...notes.content.notes.map((value) => ({
			type: 'notes' as const,
			value: noteRecordSchema.parse(value)
		})),
		...studio.diagrams.diagrams.map((value) => ({
			type: 'diagrams' as const,
			value: resourceDataSchemas.diagrams.parse(value)
		}))
	];
	const views = createWorkspaceViews(
		new Map(
			records.map((record) => [workspaceResourceKey(workspaceRecordIdentity(record)), record])
		)
	);
	return { views, noteId: note.id, diagramId: created.diagramId };
};

describe('A diagram an MCP host embeds in a note', () => {
	// Production showed "Not shown here" for every figure: the diagram belongs to its project,
	// not to the note, and the note only looked for diagrams made from itself.
	it('is among the diagrams the note view shows', async () => {
		const { views, noteId, diagramId } = await hostEmbedsDiagram();
		expect(views.note(noteId)?.view.diagrams.map((diagram) => diagram.id)).toEqual([diagramId]);
	});
});
