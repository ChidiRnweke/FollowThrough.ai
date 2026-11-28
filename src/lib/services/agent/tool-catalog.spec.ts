import { AgentToolCatalogService } from '$lib/services/agent/tool-catalog';
const toolCatalogRules = new AgentToolCatalogService();
import { agentToolNameSchema } from '$lib/models/agent';
import { toolNameSchema } from '$lib/models/agent';
import { describe, expect, it } from 'vitest';

describe('tool catalog', () => {
	it('keeps body edits direct while project archival remains discoverable', () => {
		const names = toolCatalogRules.discoverable().map((entry) => entry.name);
		expect({
			archive: names.includes('archive_project'),
			save: names.includes('save_note'),
			edit: names.includes('edit_note')
		}).toEqual({ archive: true, save: false, edit: false });
	});

	it('leaves the MCP-only preview tools out of what the in-app agent can find', () => {
		const names = toolCatalogRules.discoverable().map((entry) => entry.name);
		expect(names.filter((name) => name === 'preview_note' || name === 'preview_diagram')).toEqual(
			[]
		);
	});

	it('fails fast when a name drifts from the catalog', () => {
		expect(() => toolCatalogRules.description('not_a_tool')).toThrow(
			'Tool description missing from catalog: not_a_tool'
		);
	});

	/**
	 * The two readers every persisted and provider-supplied tool name goes
	 * through: `AgentToolEventMapper` and `readPendingDecisions` for the wide one,
	 * `parkedCall` for the narrow one. They differ by exactly `search_tools`,
	 * which `AgentTools.agentTools()` assembles rather than defines — so it is a
	 * name the journal stores and never a name a run can park on.
	 */
	it('reads a catalog name into both tool boundaries', () => {
		expect({
			agent: agentToolNameSchema.safeParse('save_note').data,
			catalog: toolNameSchema.safeParse('save_note').data
		}).toEqual({
			agent: 'save_note',
			catalog: 'save_note'
		});
	});

	it('reads search_tools, which has no catalog entry', () => {
		expect({
			agent: agentToolNameSchema.safeParse('search_tools').data,
			catalog: toolNameSchema.safeParse('search_tools').data
		}).toEqual({ agent: 'search_tools', catalog: undefined });
	});

	it('refuses a name the agent surface does not have', () => {
		expect(agentToolNameSchema.safeParse('save_notes').data).toBeUndefined();
	});

	it('marks a tool the user may not disable as locked and an ordinary tool as not', () => {
		const locked = (name: string) =>
			toolCatalogRules.entries().find((entry) => entry.name === name)?.locked;
		expect({ setEnabled: locked('set_tool_enabled'), saveNote: locked('save_note') }).toEqual({
			setEnabled: true,
			saveNote: false
		});
	});
});
