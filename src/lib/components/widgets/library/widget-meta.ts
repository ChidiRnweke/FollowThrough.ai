import type { WidgetPlacement, WidgetPlacements, Widget } from '$lib/models/widgets';

const SHORT_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

/** "10 Dec": the day a widget last changed, as its meta line and status line say it. */
export const shortDate = (dateTime: string): string => SHORT_DATE.format(new Date(dateTime));

/**
 * Where a widget is embedded, in words: "In Planning note", "In Planning note and 2 more", or
 * "Not in a note". Undefined while this device does not hold every note, because "Not in a note"
 * would then be a guess.
 */
export const placementWords = (
	placements: WidgetPlacements,
	widget: Pick<Widget, 'id'>
): string | undefined => {
	if (placements.kind === 'unknown') return undefined;
	const notes: readonly WidgetPlacement[] = placements.notes.get(widget.id) ?? [];
	const [first, ...rest] = notes;
	if (!first) return 'Not in a note';
	return rest.length === 0 ? `In ${first.title}` : `In ${first.title} and ${rest.length} more`;
};

/** The gallery tile's meta line: where the widget is, then when it last changed. */
export const tileMeta = (placements: WidgetPlacements, widget: Widget): string =>
	[placementWords(placements, widget), `Updated ${shortDate(widget.updatedAt)}`]
		.filter(Boolean)
		.join(' · ');
