import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type OpenAI from 'openai';
import type { ActorContext } from '$lib/models/identity';
import { DEFAULT_AGENT_MAX_TURNS } from '$lib/models/agent';
import { createMcpToolSurface } from '$lib/server/factories/agent/mcp-tool-factory';
import { createLanguageModelClient } from '$lib/server/config';
import { agentPayloadObjectSchema, type AgentPayloadObject } from '$lib/models/agent/payload';
import type { Lab } from './application';
import { usageMeter } from './usage';

/**
 * An MCP host, as small as one can be: a model, the tools `/mcp` lists, and the server's own
 * instructions. It drives the production MCP surface through an in-memory MCP client, as the
 * MCP tool surface spec does, so every call runs the same tool code an external host reaches.
 *
 * What it is not: any particular host. A real host adds its own system prompt, may defer tools
 * behind its own search, and may show images to the model. This loop keeps only what the
 * product controls, which is what an MCP-path eval can change: the listed tools, their
 * descriptions and results, and the server instructions. Images in a result are dropped and
 * said to be dropped, because the chat API this loop calls takes text in tool messages.
 */
export interface McpHostCall {
	readonly name: string;
	/** The arguments as the model sent them: JSON text, which may not parse. */
	readonly arguments: string;
	readonly output: string;
	readonly failed: boolean;
}

export type McpHostStatus =
	/** The model answered without asking for another tool. */
	| 'completed'
	/** The model still wanted tools after the same turn budget the in-app agent has. */
	| 'turn_limit';

export interface McpHostRun {
	readonly model: string;
	readonly status: McpHostStatus;
	readonly finalResponse: string;
	readonly toolCalls: readonly McpHostCall[];
	readonly durationMs: number;
	readonly instructions: string;
	readonly listedTools: number;
}

/** What a host says before the server's instructions; kept neutral so it teaches nothing. */
const HOST_PREAMBLE =
	'You are a helpful assistant. The user has connected the FollowThrough MCP server; use its tools to act in their workspace.';

const textOf = (content: readonly { readonly type: string; readonly text?: string }[]): string =>
	content
		.map((part) =>
			part.type === 'text' && typeof part.text === 'string'
				? part.text
				: `[${part.type} content omitted by the eval host]`
		)
		.join('\n');

/** An MCP client connected to the production MCP surface for `actor`, as `/mcp` builds it. */
async function connect(lab: Lab, actor: ActorContext): Promise<Client> {
	const application = lab.forActor(actor);
	const provenance = await application.provenance.record({
		producerKind: 'agent',
		producerName: 'MCP client',
		pipeline: 'agent',
		metadata: { scope: 'full' }
	});
	const session = await application.controllers.agentHarness().openMcpTools('full', provenance.id);
	const server = createMcpToolSurface(session).open('http://localhost:5173');
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const client = new Client({ name: 'followthrough-eval-host', version: '1.0.0' });
	await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
	return client;
}

/**
 * One user turn through the MCP surface. The turn budget is the in-app agent's default
 * (`DEFAULT_AGENT_MAX_TURNS`), so the two paths get the same number of model calls.
 */
export async function runMcpHost(
	lab: Lab,
	actor: ActorContext,
	input: { readonly prompt: string }
): Promise<McpHostRun> {
	const startedAt = Date.now();
	const apiKey = process.env.OPENROUTER_API_KEY;
	if (!apiKey) throw new Error('OPENROUTER_API_KEY is required to run the MCP host.');
	const client = await connect(lab, actor);
	try {
		const instructions = client.getInstructions() ?? '';
		const { tools } = await client.listTools();
		const model = createLanguageModelClient(apiKey, {
			...(process.env.OPENROUTER_BASE_URL ? { baseURL: process.env.OPENROUTER_BASE_URL } : {})
		});
		const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
			{ role: 'system', content: `${HOST_PREAMBLE}\n\n${instructions}` },
			{ role: 'user', content: input.prompt }
		];
		const calls: McpHostCall[] = [];
		for (let turn = 0; turn < DEFAULT_AGENT_MAX_TURNS; turn += 1) {
			const completion = await model.chat.completions.create({
				model: lab.model,
				messages,
				tools: tools.map((tool) => ({
					type: 'function' as const,
					function: {
						name: tool.name,
						description: tool.description ?? '',
						parameters: tool.inputSchema
					}
				}))
			});
			if (completion.usage)
				usageMeter.add({
					model: lab.model,
					prompt: completion.usage.prompt_tokens,
					completion: completion.usage.completion_tokens,
					cached: completion.usage.prompt_tokens_details?.cached_tokens ?? 0
				});
			const message = completion.choices[0]?.message;
			if (!message) throw new Error(`The host model returned no message on turn ${turn + 1}`);
			messages.push(message);
			const requested = (message.tool_calls ?? []).flatMap((call) =>
				call.type === 'function' ? [call] : []
			);
			if (requested.length === 0)
				return {
					model: lab.model,
					status: 'completed',
					finalResponse: message.content ?? '',
					toolCalls: calls,
					durationMs: Date.now() - startedAt,
					instructions,
					listedTools: tools.length
				};
			for (const call of requested) {
				const parsed = parseArguments(call.function.arguments);
				const result =
					parsed.kind === 'object'
						? await client.callTool({ name: call.function.name, arguments: parsed.value })
						: {
								isError: true,
								content: [
									{ type: 'text', text: `The arguments are not a JSON object: ${parsed.reason}` }
								]
							};
				const output = textOf(Array.isArray(result.content) ? result.content : []);
				calls.push({
					name: call.function.name,
					arguments: call.function.arguments,
					output,
					failed: result.isError === true
				});
				messages.push({ role: 'tool', tool_call_id: call.id, content: output });
			}
		}
		return {
			model: lab.model,
			status: 'turn_limit',
			finalResponse: '',
			toolCalls: calls,
			durationMs: Date.now() - startedAt,
			instructions,
			listedTools: tools.length
		};
	} finally {
		await client.close();
	}
}

type ParsedArguments =
	| { readonly kind: 'object'; readonly value: AgentPayloadObject }
	| { readonly kind: 'failure'; readonly reason: string };

/**
 * The model's argument text as the object an MCP call takes, or why it is not one. A host
 * sends what parses; one that does not is answered as a failed call, as a host would show it.
 */
const parseArguments = (text: string): ParsedArguments => {
	let json: ReturnType<typeof JSON.parse>;
	try {
		json = JSON.parse(text === '' ? '{}' : text);
	} catch (error) {
		return { kind: 'failure', reason: error instanceof Error ? error.message : String(error) };
	}
	const parsed = agentPayloadObjectSchema.safeParse(json);
	return parsed.success
		? { kind: 'object', value: parsed.data }
		: { kind: 'failure', reason: parsed.error.message };
};
