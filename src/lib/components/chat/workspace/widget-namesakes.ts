import type { ContextChip } from '$lib/models/chat';
import type { WidgetEntry } from '$lib/models/widgets';

/**
 * The project a widget chip names, when another of the person's widgets has the same name: the
 * `@` menu tells the two apart by project, so the chip picked from it does too. Undefined for a
 * name no other widget has, and for a chip that is not a widget.
 */
export const namesakeProject = (
	chip: Pick<ContextChip, 'kind' | 'id'>,
	widgets: readonly WidgetEntry[]
): string | undefined => {
	if (chip.kind !== 'widget') return undefined;
	const own = widgets.find((entry) => entry.widget.id === chip.id);
	if (!own) return undefined;
	const name = own.widget.title.trim().toLowerCase();
	return widgets.some(
		(entry) => entry.widget.id !== chip.id && entry.widget.title.trim().toLowerCase() === name
	)
		? own.projectName
		: undefined;
};
