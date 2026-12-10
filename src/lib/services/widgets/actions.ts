import type { JsonValue, WidgetElement, WidgetLayout } from '$lib/models/widgets';

/**
 * How a widget's actions read the item they are pressed on (ADR 0043).
 *
 * In a layout, `{ "$item": "id" }` reads the current item's `id` wherever it stands, and an
 * author writes it that way in a button's `setState` value inside a repeat. json-render 0.21
 * reads an `$item` at the top of an action's params as the item's *path* instead
 * (`resolveActionParam`), so a "one button per topic" picker set `/focus` to
 * `/topics/1/id` and picked nothing. The renderer is given a copy in which such a param reads
 * the value; a `statePath` or `clearStatePath` names where to write, so it keeps the path.
 */
export interface IWidgetActionService {
	/** The layout as the renderer must be given it, so actions read what the layout means. */
	rendered(layout: WidgetLayout): WidgetLayout;
}

const PATH_PARAMS: ReadonlySet<string> = new Set(['statePath', 'clearStatePath']);

const isItemRead = (value: JsonValue): value is { readonly $item: string } =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	Object.keys(value).length === 1 &&
	typeof value.$item === 'string';

/** `$bindItem` is what json-render resolves to the item's value at the top of an action's params. */
const valueRead = (params: { readonly [key: string]: JsonValue }) =>
	Object.fromEntries(
		Object.entries(params).map(([key, value]) => [
			key,
			!PATH_PARAMS.has(key) && isItemRead(value) ? { $bindItem: value.$item } : value
		])
	);

const withValueReads = (element: WidgetElement): WidgetElement =>
	element.on
		? {
				...element,
				on: Object.fromEntries(
					Object.entries(element.on).map(([event, bound]) => [
						event,
						Array.isArray(bound)
							? bound.map((binding) =>
									binding.params ? { ...binding, params: valueRead(binding.params) } : binding
								)
							: bound.params
								? { ...bound, params: valueRead(bound.params) }
								: bound
					])
				)
			}
		: element;

export class WidgetActionService implements IWidgetActionService {
	rendered(layout: WidgetLayout): WidgetLayout {
		return {
			...layout,
			elements: Object.fromEntries(
				Object.entries(layout.elements).map(([key, element]) => [key, withValueReads(element)])
			)
		};
	}
}
