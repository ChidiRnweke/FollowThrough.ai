import { ValidationError } from '$lib/errors';
import type { McpTool, McpToolSession, RenderedResult } from '$lib/models/agent-tool-protocol';
import { agentPayloadResultSchema, type AgentPayload } from '$lib/models/agent/payload';
import { toolFailure } from '$lib/models/agent/tool-failure';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { jsonObjectSchema, withToolFeedback } from '$lib/server/infrastructure/agents/sdk-tool';
import { toolOutput } from './arguments';

export interface McpToolConnection {
	/** Serve the session; `origin` is where this deployment is reached, which its icons live under. */
	open(origin: string): Server;
}

/**
 * What a host reads before its first call. A host searches the listed tools itself and loads
 * only what it finds, so this names the tools each common job takes, by exact name, letting a
 * host load a workflow's tools together instead of finding them one search at a time.
 */
const INSTRUCTIONS = [
	'Ground yourself with search or get_workspace_context before acting. Every FollowThrough tool is listed; call each by its exact name with flat arguments matching its input schema.',
	'Notes: create_note takes the whole Markdown body. To change a note, call get_note, read the rest of a paged body with sed, then edit_note with oldText copied from that Markdown.',
	'To-dos: list_todos, create_todo, update_todo.',
	'Diagrams: create_diagram takes uncompressed draw.io mxfile XML, publishes the diagram and returns an embed line; insert it with edit_note. create_diagrams creates several in one call. read_project_diagram reports its revisions.',
	'Widgets: read_widget_catalog, then create_widget with the noteId of the note that should show it, then insert the embed line it returns with edit_note. Carry every record, row and field of the source material into the widget data.',
	'Checking your work: preview_note and preview_diagram return how a note or diagram renders.'
].join('\n');

/**
 * The same tools the in-app agent calls, served over MCP for one request. An MCP host makes
 * its own approval decisions, so calls run as soon as they are authorized.
 */
/**
 * Who this server is, as an MCP host shows it. The icons are the app's own: without them a host
 * falls back to a favicon lookup, and the root of a subdomain deployment answers that with the
 * parent domain's icon.
 */
const serverIdentity = (origin: string) => ({
	name: 'followthrough',
	title: 'FollowThrough',
	version: '1.0.0',
	websiteUrl: origin,
	icons: [
		{ src: new URL('/icons/followthrough.svg', origin).href, mimeType: 'image/svg+xml' },
		{
			src: new URL('/icons/followthrough-512.png', origin).href,
			mimeType: 'image/png',
			sizes: ['512x512']
		}
	]
});

/** What a call answers: a value the host reads as JSON text, or a report with its pictures. */
type McpAnswer =
	| { readonly kind: 'value'; readonly value: AgentPayload }
	| { readonly kind: 'rendered'; readonly rendered: RenderedResult };

/**
 * Runs one call. An MCP host approves its own calls, so a reviewed change is applied as soon as
 * it is prepared, and a refused preparation is the answer.
 */
const answer = async (
	entry: McpTool,
	input: AgentPayload,
	signal: AbortSignal
): Promise<McpAnswer> => {
	if (entry.kind === 'rendering')
		return { kind: 'rendered', rendered: await entry.run(input, signal) };
	if (entry.kind === 'direct')
		return { kind: 'value', value: toolOutput(await entry.prepare(input).execute(signal)) };
	const prepared = await entry.review.prepare(input, undefined);
	if (prepared.kind === 'failure') return { kind: 'value', value: prepared.failure };
	return { kind: 'value', value: toolOutput(await prepared.apply()) };
};

export const createMcpServer = (session: McpToolSession): McpToolConnection => ({
	open: (origin) => {
		// Every permitted tool is listed. The endpoint is stateless, so a tool promoted during one
		// request would be gone by the next, and a host that reads `tools/list` once at session
		// start would never see it anyway (ADR 0051). Finding among them is the host's job.
		const permitted = session.tools;
		const server = new Server(serverIdentity(origin), {
			capabilities: { tools: {} },
			instructions: INSTRUCTIONS
		});
		server.setRequestHandler(ListToolsRequestSchema, async () => ({
			tools: permitted.map((entry) => ({
				name: entry.name,
				description: entry.description,
				inputSchema: jsonObjectSchema(entry.parameters),
				annotations: {
					readOnlyHint: entry.classification === 'read',
					destructiveHint: entry.classification === 'mutation'
				}
			}))
		}));
		server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
			const { name, arguments: input = {} } = request.params;
			const entry = permitted.find((candidate) => candidate.name === name);
			if (entry === undefined)
				return result(
					toolFailure(
						'TOOL_NOT_AVAILABLE',
						`Tool "${name}" is not available.`,
						'Call only a tool this server lists, by its exact name.'
					)
				);
			const answered = await withToolFeedback(extra.signal, async () => {
				const payload = agentPayloadResultSchema.parse(input);
				if (payload.kind === 'corrupt') throw new ValidationError(payload.message);
				return answer(entry, payload.value, extra.signal);
			});
			if (answered.kind === 'failure') return result(answered);
			return answered.kind === 'rendered' ? pictures(answered.rendered) : result(answered.value);
		});
		return server;

		function result(value: AgentPayload) {
			return {
				...(session.failed(value) ? { isError: true } : {}),
				content: [{ type: 'text' as const, text: JSON.stringify(value) }]
			};
		}

		/** The report first, then each picture it names by position (ADR 0054). */
		function pictures(rendered: RenderedResult) {
			return {
				content: [
					{ type: 'text' as const, text: JSON.stringify(toolOutput(rendered.report)) },
					...rendered.images.map((image) => ({
						type: 'image' as const,
						data: image.pngBase64,
						mimeType: 'image/png'
					}))
				]
			};
		}
	}
});
