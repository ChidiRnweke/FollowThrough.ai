import { ValidationError } from '$lib/errors';
import type {
	AgentMemoryProposalInput,
	AgentToolInput,
	AgentWidgetCreationInput,
	AgentWidgetDataEditInput,
	AgentWidgetDraftRead,
	AgentWidgetLayoutEditInput
} from '$lib/models/agent-tool-inputs';
import { memoryChangePayloadSchema } from '$lib/models/memory';
import { jsonPatchSchema, widgetDataSchema, widgetLayoutSchema } from '$lib/models/widgets';
import { z } from 'zod';
/** Characters quoted on each side of a JSON error, enough to see the brackets around it. */
const QUOTED_BEFORE = 40;
const QUOTED_AFTER = 20;

/** How deep in objects and arrays `text` is at `at`, outside strings. */
const depthAt = (text: string, at: number): number => {
	let depth = 0;
	let inString = false;
	for (let index = 0; index < at; index += 1) {
		const character = text[index];
		if (inString) {
			if (character === '\\') index += 1;
			else if (character === '"') inString = false;
		} else if (character === '"') inString = true;
		else if (character === '{' || character === '[') depth += 1;
		else if (character === '}' || character === ']') depth -= 1;
	}
	return depth;
};

/**
 * A JSON syntax error an author can find: the character, the text around it, and, when the outer
 * object has already closed there, that a bracket too many came before it. A model writing a
 * layout as a string sees only the position otherwise, and one stray `}` before `derived` took
 * a live run seven attempts.
 */
const syntaxMessage = (name: string, text: string, error: SyntaxError): string => {
	const position = Number(error.message.match(/position (\d+)/)?.[1]);
	if (!Number.isInteger(position)) return `${name} is not valid JSON: ${error.message}`;
	const start = Math.max(0, position - QUOTED_BEFORE);
	const end = Math.min(text.length, position + QUOTED_AFTER);
	const quoted = `${start > 0 ? '…' : ''}${text.slice(start, position)} ⟨here⟩ ${text.slice(position, end)}${end < text.length ? '…' : ''}`;
	const closed =
		depthAt(text, position) <= 0
			? ' The outer object closes before this point: a `}` or `]` too many comes before it.'
			: '';
	return `${name} is not valid JSON at character ${position + 1}: ${quoted}.${closed}`;
};

const jsonArgument = <T>(text: string, schema: z.ZodType<T>, name: string): T => {
	try {
		const parsed: unknown = JSON.parse(text);
		const result = schema.safeParse(parsed);
		if (result.success) return result.data;
		throw new ValidationError(`${name} is not valid: ${z.prettifyError(result.error)}`);
	} catch (error) {
		if (error instanceof SyntaxError) throw new ValidationError(syntaxMessage(name, text, error));
		throw error;
	}
};

const readDraft = (input: AgentToolInput<'create_widget'>): AgentWidgetDraftRead => {
	try {
		return {
			kind: 'ready',
			draft: {
				title: input.title,
				layout: jsonArgument(input.layout, widgetLayoutSchema, 'layout'),
				data: jsonArgument(input.data, widgetDataSchema, 'data')
			}
		};
	} catch (error) {
		if (error instanceof Error) return { kind: 'failure', error };
		throw error;
	}
};
export const readWidgetCreation = (
	input: AgentToolInput<'create_widget'>
): AgentWidgetCreationInput => ({
	...(input.projectId === undefined ? {} : { projectId: input.projectId }),
	...(input.noteId === undefined ? {} : { noteId: input.noteId }),
	draft: readDraft(input)
});
export const readWidgetDataEdit = (
	input: AgentToolInput<'edit_widget_data'>
): AgentWidgetDataEditInput => ({
	...input,
	patch: jsonArgument(input.patch, jsonPatchSchema, 'patch')
});
export const readWidgetLayoutEdit = (
	input: AgentToolInput<'edit_widget_layout'>
): AgentWidgetLayoutEditInput => ({
	...input,
	patch: jsonArgument(input.patch, jsonPatchSchema, 'patch')
});
export const readMemoryProposal = (
	input: AgentToolInput<'propose_memory_change'>
): AgentMemoryProposalInput => {
	const { confidence, ...payload } = input;
	// Which fields each scope and operation take is the model's to get right,
	// so a mismatch is a correction for it, not a fault of ours.
	const change = memoryChangePayloadSchema.safeParse(payload);
	if (!change.success) throw new ValidationError(z.prettifyError(change.error));
	return {
		...change.data,
		...(confidence !== undefined ? { confidence } : {})
	};
};
