import type {
	JsonValue,
	Widget,
	WidgetData,
	WidgetElement,
	WidgetExport,
	WidgetExportBlock,
	WidgetVisibility
} from '$lib/models/widgets';

type JsonObject = { readonly [key: string]: JsonValue };

/** Where a prop is resolved: the widget data, and the current item inside a repeat. */
interface Scope {
	readonly data: JsonValue;
	readonly item?: { readonly value: JsonValue; readonly index: number };
}

const isObject = (value: JsonValue | undefined): value is JsonObject =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const read = (document: JsonValue, pointer: string): JsonValue | undefined => {
	let current: JsonValue | undefined = document;
	for (const token of pointer === '' ? [] : pointer.slice(1).split('/')) {
		const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
		current = Array.isArray(current)
			? current[Number(key)]
			: isObject(current)
				? current[key]
				: undefined;
	}
	return current;
};

const itemField = (scope: Scope, field: string): JsonValue | undefined =>
	field === ''
		? scope.item?.value
		: isObject(scope.item?.value)
			? scope.item.value[field]
			: undefined;

/**
 * Resolve the prop expressions a layout may use (the catalog's allow-list): `$state`,
 * `$bindState`, `$item`, `$bindItem`, `$index` and `$template`. Anything else is a literal.
 */
const resolve = (value: JsonValue, scope: Scope): JsonValue | undefined => {
	if (!isObject(value)) return value;
	if (typeof value.$state === 'string') return read(scope.data, value.$state);
	if (typeof value.$bindState === 'string') return read(scope.data, value.$bindState);
	if (typeof value.$item === 'string') return itemField(scope, value.$item);
	if (typeof value.$bindItem === 'string') return itemField(scope, value.$bindItem);
	if (value.$index === true) return scope.item?.index;
	if (typeof value.$template === 'string')
		return value.$template.replace(/\$\{([^}]*)\}/g, (_match, pointer: string) => {
			const found = read(scope.data, pointer);
			return found === undefined || found === null ? '' : String(found);
		});
	return value;
};

const text = (value: JsonValue | undefined): string =>
	value === undefined || value === null ? '' : typeof value === 'object' ? '' : String(value);

const number = (value: JsonValue | undefined): number => (typeof value === 'number' ? value : 0);

const compare = (actual: JsonValue | undefined, condition: JsonObject, scope: Scope): boolean => {
	const operand = (key: string) => {
		const raw = condition[key];
		return raw === undefined ? undefined : resolve(raw, scope);
	};
	const checks: boolean[] = [];
	if ('eq' in condition) checks.push(JSON.stringify(actual) === JSON.stringify(operand('eq')));
	if ('neq' in condition) checks.push(JSON.stringify(actual) !== JSON.stringify(operand('neq')));
	if ('gt' in condition) checks.push(number(actual) > number(operand('gt')));
	if ('gte' in condition) checks.push(number(actual) >= number(operand('gte')));
	if ('lt' in condition) checks.push(number(actual) < number(operand('lt')));
	if ('lte' in condition) checks.push(number(actual) <= number(operand('lte')));
	const held = checks.length > 0 ? checks.every(Boolean) : Boolean(actual);
	return condition.not === true ? !held : held;
};

/** json-render's visibility rules, over the shapes `widgetVisibilitySchema` admits. */
const visible = (condition: WidgetVisibility | undefined, scope: Scope): boolean => {
	if (condition === undefined || typeof condition === 'boolean') return condition ?? true;
	if (Array.isArray(condition)) return condition.every((entry) => visible(entry, scope));
	if ('$and' in condition) return condition.$and.every((entry) => visible(entry, scope));
	if ('$or' in condition) return condition.$or.some((entry) => visible(entry, scope));
	const actual =
		'$state' in condition
			? read(scope.data, condition.$state)
			: '$item' in condition
				? itemField(scope, condition.$item)
				: scope.item?.index;
	return compare(actual, condition, scope);
};

/**
 * A short value a row can hold inline, or undefined for a block that needs a line of its own.
 * A field keeps its label, unless the text just before it in the row already says it: a status
 * row reads "Design · On track", not "Design · Design: On track".
 */
const inlineText = (block: WidgetExportBlock, before: WidgetExportBlock | undefined) => {
	switch (block.kind) {
		case 'paragraph':
			return block.text;
		case 'field':
			return !block.label || (before?.kind === 'paragraph' && before.text === block.label)
				? block.value
				: block.value && `${block.label}: ${block.value}`;
		case 'badge':
			return `[${block.text}]`;
		case 'metric':
			return `${block.label}: ${block.value}`;
		default:
			return undefined;
	}
};

/** A horizontal row reads as one line on paper, as it does on screen. */
const oneLine = (blocks: readonly WidgetExportBlock[]): readonly WidgetExportBlock[] => {
	const parts = blocks.map((block, index) => inlineText(block, blocks[index - 1]));
	if (parts.some((part) => part === undefined)) return blocks;
	const line = parts.filter(Boolean).join(' · ');
	// A row of empty inputs, such as the field a new list item is typed into, prints nothing.
	if (!line) return [];
	return blocks.length < 2 ? blocks : [{ kind: 'paragraph', text: line, muted: false }];
};

const blocksOf = (
	key: string,
	elements: Readonly<Record<string, WidgetElement>>,
	scope: Scope
): readonly WidgetExportBlock[] => {
	const element = elements[key];
	if (!element || !visible(element.visible, scope)) return [];
	const prop = (name: string) => {
		const raw = element.props[name];
		return raw === undefined ? undefined : resolve(raw, scope);
	};
	const children = (inner: Scope): readonly WidgetExportBlock[] =>
		element.children.flatMap((child) => blocksOf(child, elements, inner));
	const body = (): readonly WidgetExportBlock[] => {
		if (!element.repeat) return children(scope);
		const list = read(scope.data, element.repeat.statePath);
		return Array.isArray(list)
			? list.flatMap((value, index) => children({ ...scope, item: { value, index } }))
			: [];
	};
	switch (element.type) {
		case 'Stack':
			return prop('direction') === 'horizontal' ? oneLine(body()) : body();
		// Columns are a screen layout; on paper the cells follow one another.
		case 'Grid':
			return body();
		case 'Card': {
			const title = text(prop('title'));
			const description = text(prop('description'));
			return [
				...(title ? [{ kind: 'heading' as const, text: title, level: 3 as const }] : []),
				// The card shows its description under the title, muted.
				...(description ? [{ kind: 'paragraph' as const, text: description, muted: true }] : []),
				...body()
			];
		}
		case 'Heading': {
			const level = prop('level');
			return [
				{ kind: 'heading', text: text(prop('text')), level: level === 2 || level === 4 ? level : 3 }
			];
		}
		case 'Text':
			return [
				{
					kind: 'paragraph',
					text: text(prop('text')),
					muted: prop('tone') === 'muted' || prop('tone') === 'caption'
				}
			];
		case 'Callout': {
			const title = text(prop('title'));
			return [
				...(title ? [{ kind: 'heading' as const, text: title, level: 4 as const }] : []),
				{ kind: 'paragraph', text: text(prop('text')), muted: false }
			];
		}
		// Printed steps keep the numbers the widget draws beside them.
		case 'Steps': {
			const items = prop('items');
			return (Array.isArray(items) ? items.filter(isObject) : []).map((item, index) => {
				const detail = text(item.text);
				return {
					kind: 'paragraph' as const,
					text: `${index + 1}. ${text(item.title)}${detail ? `: ${detail}` : ''}`,
					muted: false
				};
			});
		}
		case 'Checkbox':
			return [{ kind: 'check', label: text(prop('label')), checked: prop('checked') === true }];
		case 'Slider':
			return [
				{
					kind: 'field',
					label: text(prop('label')),
					value: `${text(prop('value'))}${text(prop('suffix'))}`
				}
			];
		case 'TextInput':
		case 'NumberInput':
			return [{ kind: 'field', label: text(prop('label')), value: text(prop('value')) }];
		case 'Select': {
			const value = text(prop('value'));
			const options = prop('options');
			const chosen = Array.isArray(options)
				? options.find((option) => isObject(option) && option.value === value)
				: undefined;
			return [
				{
					kind: 'field',
					label: text(prop('label')),
					value: isObject(chosen) ? text(chosen.label) : value
				}
			];
		}
		case 'Progress':
			return [
				{
					kind: 'progress',
					label: text(prop('label')),
					value: number(prop('value')),
					max: number(prop('max'))
				}
			];
		case 'Metric': {
			const detail = text(prop('detail'));
			return [
				{
					kind: 'metric',
					label: text(prop('label')),
					value: text(prop('value')),
					...(detail ? { detail } : {})
				}
			];
		}
		case 'Table': {
			const columns = prop('columns');
			const rows = prop('rows');
			const keyed = Array.isArray(columns) ? columns.filter(isObject) : [];
			return [
				{
					kind: 'table',
					columns: keyed.map((column) => text(column.label)),
					rows: (Array.isArray(rows) ? rows.filter(isObject) : []).map((row) =>
						keyed.map((column) => text(row[text(column.key)]))
					)
				}
			];
		}
		case 'Badge':
			return [{ kind: 'badge', text: text(prop('text')) }];
		case 'Divider':
			return [{ kind: 'divider' }];
		case 'DataTable': {
			const columns = prop('columns');
			const rows = prop('rows');
			const footer = prop('footer');
			const keyed = Array.isArray(columns) ? columns.filter(isObject) : [];
			// A cell prints what it shows: a tick for a checkbox, the option label for a choice.
			const cellText = (column: JsonObject, value: JsonValue | undefined): string => {
				if (column.kind === 'checkbox') return value === true ? '☑' : '☐';
				const options = column.options;
				const chosen = Array.isArray(options)
					? options.find((option) => isObject(option) && option.value === value)
					: undefined;
				return isObject(chosen) ? text(chosen.label) : text(value);
			};
			const body = (Array.isArray(rows) ? rows.filter(isObject) : []).map((row) =>
				keyed.map((column) => cellText(column, row[text(column.key)]))
			);
			return [
				{
					kind: 'table',
					columns: keyed.map((column) => text(column.label)),
					rows: isObject(footer)
						? [...body, keyed.map((column) => text(footer[text(column.key)]))]
						: body
				}
			];
		}
		// A chart prints as the table of what it plots, under its title. LayerChart cannot render on
		// the server (ADR 0043), and the numbers are what a reader of the page needs.
		case 'LineChart':
		case 'AreaChart':
		case 'BarChart': {
			const title = text(prop('title'));
			const x = text(prop('x'));
			const series = prop('series');
			const rows = prop('rows');
			const plotted = Array.isArray(series) ? series.filter(isObject) : [];
			return [
				...(title ? [{ kind: 'paragraph' as const, text: title, muted: true }] : []),
				{
					kind: 'table',
					columns: [x, ...plotted.map((entry) => text(entry.label))],
					rows: (Array.isArray(rows) ? rows.filter(isObject) : []).map((row) => [
						text(row[x]),
						...plotted.map((entry) => text(row[text(entry.key)]))
					])
				}
			];
		}
		// A button changes the widget; a printed page has nothing to press.
		case 'Button':
			return [];
		default:
			return [{ kind: 'unsupported', type: element.type }];
	}
};

/**
 * The widget as a document shows it, for note export. Expressions, repeats and `visible` are
 * resolved against `state`, the saved data with its formulas worked out, so the export shows what
 * the widget showed when exported.
 */
const widgetExport = (widget: Widget, state: WidgetData): WidgetExport => ({
	title: widget.title,
	blocks: blocksOf(widget.layout.root, widget.layout.elements, { data: state })
});

export interface IWidgetExportService {
	prepare(widget: Widget, state: WidgetData): WidgetExport;
}
export class WidgetExportService implements IWidgetExportService {
	prepare(widget: Widget, state: WidgetData): WidgetExport {
		return widgetExport(widget, state);
	}
}
