import {
	SIDEBAR_WIDTH_DEFAULT_PX,
	SIDEBAR_WIDTH_MIN_PX,
	SIDEBAR_WIDTH_MAX_PX,
	CONTENT_MIN_PX,
	CONTENT_MIN_SPLIT_PX,
	CONTENT_MIN_WIDGET_PX,
	RIGHT_PANEL_WIDTH_PX,
	SHELL_CHROME_PX,
	SIDEBAR_RAIL_PX,
	type SidebarConstraints
} from '$lib/models/workspace';

function clampPreferred(width: number): number {
	if (!Number.isFinite(width)) return SIDEBAR_WIDTH_DEFAULT_PX;
	if (width < SIDEBAR_WIDTH_MIN_PX) return SIDEBAR_WIDTH_MIN_PX;
	if (width > SIDEBAR_WIDTH_MAX_PX) return SIDEBAR_WIDTH_MAX_PX;
	return Math.round(width);
}

/** The narrowest the content column may get: the split floor, a widget's measure, or a note's. */
function contentFloorOf(constraints: Pick<SidebarConstraints, 'splitActive' | 'widgetInFocus'>) {
	if (constraints.splitActive) return CONTENT_MIN_SPLIT_PX;
	return constraints.widgetInFocus ? CONTENT_MIN_WIDGET_PX : CONTENT_MIN_PX;
}

/**
 * The panel width to actually render: the preference, reduced by however much
 * space the rail, the content and a docked panel need. Never drops below `SIDEBAR_WIDTH_MIN_PX`
 * — a sidebar narrower than its icons is worse than a cramped editor, and the
 * shell already cues the user to collapse it entirely in that case.
 */
function effectiveSidebarWidth(preferred: number, constraints: SidebarConstraints): number {
	const wanted = clampPreferred(preferred);
	if (constraints.viewportWidth <= 0) return wanted;

	const contentFloor = contentFloorOf(constraints);
	const reservedRight = constraints.panelDocked ? RIGHT_PANEL_WIDTH_PX : 0;
	const budget =
		constraints.viewportWidth - contentFloor - reservedRight - SIDEBAR_RAIL_PX - SHELL_CHROME_PX;

	if (budget < SIDEBAR_WIDTH_MIN_PX) return SIDEBAR_WIDTH_MIN_PX;
	return Math.min(wanted, Math.round(budget));
}

/**
 * Whether the right panel fits docked: the viewport less the rail, the sidebar (squeezed as far
 * as it may go), the panel and the shell's margins leaves the content its floor. A collapsed
 * sidebar takes nothing.
 */
function panelFits(
	preferred: number,
	sidebarOpen: boolean,
	constraints: Omit<SidebarConstraints, 'panelDocked'>
): boolean {
	if (constraints.viewportWidth <= 0) return false;
	const sidebar = sidebarOpen
		? effectiveSidebarWidth(preferred, { ...constraints, panelDocked: true })
		: 0;
	const content =
		constraints.viewportWidth - SIDEBAR_RAIL_PX - sidebar - RIGHT_PANEL_WIDTH_PX - SHELL_CHROME_PX;
	return content >= contentFloorOf(constraints);
}

/**
 * Whether the right panel docks. Beside a widget or a split that is on screen the budget decides
 * (`panelFits`); everywhere else the panel docks on a wide viewport (96rem), as it always has.
 * `splitActive` must mean a split shown now, not one the workbench remembers off its routes.
 */
function panelDocks(
	preferred: number,
	sidebarOpen: boolean,
	constraints: Omit<SidebarConstraints, 'panelDocked'>,
	wideViewport: boolean
): boolean {
	return constraints.widgetInFocus || constraints.splitActive
		? panelFits(preferred, sidebarOpen, constraints)
		: wideViewport;
}

export interface SidebarSizing {
	clampPreferred(width: number): number;
	effectiveSidebarWidth(preferred: number, constraints: SidebarConstraints): number;
	panelFits(
		preferred: number,
		sidebarOpen: boolean,
		constraints: Omit<SidebarConstraints, 'panelDocked'>
	): boolean;
	panelDocks(
		preferred: number,
		sidebarOpen: boolean,
		constraints: Omit<SidebarConstraints, 'panelDocked'>,
		wideViewport: boolean
	): boolean;
}
export class SidebarSizingService implements SidebarSizing {
	clampPreferred(width: number): number {
		return clampPreferred(width);
	}
	effectiveSidebarWidth(preferred: number, constraints: SidebarConstraints): number {
		return effectiveSidebarWidth(preferred, constraints);
	}
	panelFits(
		preferred: number,
		sidebarOpen: boolean,
		constraints: Omit<SidebarConstraints, 'panelDocked'>
	): boolean {
		return panelFits(preferred, sidebarOpen, constraints);
	}
	panelDocks(
		preferred: number,
		sidebarOpen: boolean,
		constraints: Omit<SidebarConstraints, 'panelDocked'>,
		wideViewport: boolean
	): boolean {
		return panelDocks(preferred, sidebarOpen, constraints, wideViewport);
	}
}
