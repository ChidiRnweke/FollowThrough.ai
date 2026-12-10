import type { JsonValue, Widget, WidgetIssue } from '$lib/models/widgets';

const article = (kind: string) => (/^[aeiou]/.test(kind) ? 'an' : 'a');

/** The value at a JSON Pointer of the widget as it was before editing, for an example. */
const valueAt = (widget: Widget, pointer: string): JsonValue | undefined => {
	let current: JsonValue | undefined = { layout: widget.layout, data: widget.data };
	for (const token of pointer.split('/').slice(1)) {
		if (current === null || typeof current !== 'object') return undefined;
		current = Array.isArray(current) ? current[Number(token)] : current[token];
	}
	return current;
};

/**
 * A validator's finding said in the words of someone editing the JSON: what is wrong with which
 * key, and an example where the widget as it was has one. The editor shows where it is.
 */
export const plainProblem = (issue: WidgetIssue, widget: Widget): string => {
	const key = issue.path.split('/').at(-1) ?? '';
	const notCataloged = /^(.+) is not in the widget catalog$/.exec(issue.message);
	if (notCataloged)
		return `“${notCataloged[1]}” is not a widget component, so this element cannot be shown.`;
	const expected = /expected (\w+), received (\w+)/.exec(issue.message);
	if (expected) {
		const kind = expected[1]!;
		const before = valueAt(widget, issue.path);
		const example =
			before !== undefined && before !== null && typeof before === kind
				? `, such as ${JSON.stringify(before)}`
				: '';
		return `“${key}” must be ${article(kind)} ${kind}${example}.`;
	}
	if (issue.message === 'Invalid input') {
		const before = valueAt(widget, issue.path);
		if (typeof before === 'number' || typeof before === 'string' || typeof before === 'boolean')
			return `“${key}” must be ${article(typeof before)} ${typeof before}, such as ${JSON.stringify(before)}.`;
		return `“${key}” is not a value this part of the widget accepts.`;
	}
	const unknownKeys = /Unrecognized keys?: (.+)$/.exec(issue.message);
	if (unknownKeys) return `${unknownKeys[1]} cannot be set here.`;
	const sentence = issue.message.charAt(0).toUpperCase() + issue.message.slice(1);
	return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
};
