import type { AgentTool, McpTool } from '$lib/models/agent-tool-protocol';

/** A built tool that runs its operation directly; a reviewed, rendering or missing tool fails the test. */
export const directTool = (
	tool: McpTool | undefined
): Extract<AgentTool, { readonly kind: 'direct' }> => {
	if (!tool) throw new Error('The tool was not built');
	if (tool.kind !== 'direct')
		throw new Error(`${tool.name} is a ${tool.kind} tool; call it through its own path`);
	return tool;
};
