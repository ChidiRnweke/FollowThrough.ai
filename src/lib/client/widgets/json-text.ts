import { widgetLayoutSchema, widgetDataSchema } from '$lib/models/widgets';
import type { WidgetEditorReader, WidgetEditorRead } from '$lib/models/widgets';
import { z } from 'zod';
import type { WidgetIssue } from '$lib/models/widgets';

export type JsonTextRead<T> =
	| { readonly kind: 'read'; readonly value: T }
	| { readonly kind: 'failure'; readonly issues: readonly WidgetIssue[] };

/**
 * Read JSON someone typed into a widget editor. Text is outside input, so it is parsed here, at
 * the browser edge, into the model type or the problems that stop it, each with a JSON Pointer.
 * A syntax error carries the line it is on, since it has no pointer to name.
 */
export const readJsonText = <T>(
	text: string,
	schema: z.ZodType<T>,
	part: string
): JsonTextRead<T> => {
	try {
		const parsed: unknown = JSON.parse(text);
		const result = schema.safeParse(parsed);
		if (result.success) return { kind: 'read', value: result.data };
		return {
			kind: 'failure',
			issues: result.error.issues.map((issue) => ({
				path: [part ? `/${part}` : '', ...issue.path.map(String)].join('/'),
				message: issue.message
			}))
		};
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		const scanned = jsonTextLines(text);
		const line = scanned.kind === 'broken' ? scanned.line : undefined;
		return {
			kind: 'failure',
			issues: [
				{
					path: part ? `/${part}` : '',
					message:
						line === undefined
							? 'The text is not valid JSON.'
							: `The text stops being valid JSON on line ${line}.`
				}
			]
		};
	}
};

/** The widget as the JSON editor shows it: one document holding its layout and its data. */
const widgetDocumentSchema = z.strictObject({ layout: widgetLayoutSchema, data: widgetDataSchema });

export class JsonWidgetEditorReader implements WidgetEditorReader {
	read(title: string, text: string): WidgetEditorRead {
		const read = readJsonText(text, widgetDocumentSchema, '');
		if (read.kind === 'failure') return { kind: 'invalid', issues: read.issues };
		return { kind: 'read', content: { title, ...read.value } };
	}
}

const pointerSegment = (key: string) => key.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * The line each value of a JSON text starts on, by JSON Pointer (`/layout/elements/card` → 5),
 * so a problem found at a pointer can be shown on its line. Text that stops being JSON says on
 * which line it stopped; its map holds what was read before then.
 */
export type JsonTextLines =
	| { readonly kind: 'json'; readonly pointers: ReadonlyMap<string, number> }
	| {
			readonly kind: 'broken';
			readonly pointers: ReadonlyMap<string, number>;
			readonly line: number;
	  };

export const jsonTextLines = (text: string): JsonTextLines => {
	const lines = new Map<string, number>();
	let at = 0;
	let line = 1;
	const skip = () => {
		while (at < text.length && /\s/.test(text[at]!)) {
			if (text[at] === '\n') line += 1;
			at += 1;
		}
	};
	const string = (): string | undefined => {
		if (text[at] !== '"') return undefined;
		const start = at;
		at += 1;
		while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
		at += 1;
		// Keys are read for their pointer only; the escapes a key can carry in practice are these.
		return text.slice(start + 1, at - 1).replace(/\\(["\\/])/g, '$1');
	};
	const value = (pointer: string): boolean => {
		skip();
		if (at >= text.length) return false;
		lines.set(pointer, line);
		const opening = text[at];
		if (opening === '{' || opening === '[') {
			const closing = opening === '{' ? '}' : ']';
			at += 1;
			let index = 0;
			for (;;) {
				skip();
				if (text[at] === closing) {
					at += 1;
					return true;
				}
				let key = String(index);
				if (opening === '{') {
					const name = string();
					if (name === undefined) return false;
					key = name;
					skip();
					if (text[at] !== ':') return false;
					at += 1;
				}
				if (!value(`${pointer}/${pointerSegment(key)}`)) return false;
				index += 1;
				skip();
				if (text[at] === ',') at += 1;
				else if (text[at] !== closing) return false;
			}
		}
		if (opening === '"') return string() !== undefined;
		const scalar = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(at));
		if (!scalar) return false;
		at += scalar[0].length;
		return true;
	};
	const read = value('');
	skip();
	return read && at >= text.length
		? { kind: 'json', pointers: lines }
		: { kind: 'broken', pointers: lines, line };
};
