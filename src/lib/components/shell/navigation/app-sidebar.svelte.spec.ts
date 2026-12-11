import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
// The sidebar's spacing is utility classes, so its geometry needs the real CSS.
import '../../../../routes/layout.css';
import {
	noteBuilder,
	projectBuilder,
	shellContextBuilder,
	testNoteId,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { SIDEBAR_WIDTH_MIN_PX } from '$lib/models/workspace';
import AppSidebar from './app-sidebar.fixture.svelte';

// More projects than a 600px-tall sidebar holds, so the tree scrolls.
const projects = Array.from({ length: 16 }, (_, index) =>
	projectBuilder({ id: testProjectId(index + 1), name: `Project ${index + 1}` })
);
const noteTree = projects.map((project, index) =>
	noteBuilder({ id: testNoteId(index + 1), projectId: project.id, title: `Note ${index + 1}` })
);

/** The nearest ancestor that scrolls its content, found by what it does rather than its class. */
const scrollerOf = (element: Element): HTMLElement => {
	for (let node = element.parentElement; node; node = node.parentElement) {
		if (node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY !== 'visible')
			return node;
	}
	throw new Error('The sidebar tree does not scroll; give the test more rows.');
};

/** Scroll the tree to its end and answer the room between `row` and the list's bottom edge. */
const roomUnder = (row: Element): number => {
	const scroller = scrollerOf(row);
	scroller.scrollTop = scroller.scrollHeight;
	return Math.round(scroller.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom);
};

// The tree remembers collapsed projects per browser; each test starts with all of them open.
beforeEach(() => localStorage.clear());

const renderSidebar = async () => {
	await page.viewport(1280, 600);
	const screen = render(AppSidebar, { shell: shellContextBuilder({ projects, noteTree }) });
	await expect.element(screen.getByRole('link', { name: 'Note 16', exact: true })).toBeVisible();
	return screen;
};

// `row` (12px) in the design system's spacing ladder: the step that already separates the
// "Go to…" field from the first line of this list, mirrored at the list's end.
it('leaves a row step under a collapsed last project at the end of the tree', async () => {
	const screen = await renderSidebar();
	await screen.getByRole('button', { name: 'Collapse Project 16' }).click();
	const lastRow = screen.getByRole('link', { name: 'Project 16', exact: true }).element();

	await expect.poll(() => roomUnder(lastRow)).toBe(12);
});

it('keeps an open last project’s last note at least a row step clear of the edge', async () => {
	const screen = await renderSidebar();
	const lastRow = screen.getByRole('link', { name: 'Note 16', exact: true }).element();

	expect(roomUnder(lastRow)).toBeGreaterThanOrEqual(12);
});

/**
 * A row's actions sit at its right end, so its name must stop before them: a long name runs
 * under the buttons otherwise, and on a phone, where the buttons always show, it is unreadable.
 * On a phone each action is a 44px touch target (design system, responsive contract).
 */
describe('a row with a long name and its actions', () => {
	const PROJECT = 'Allotment garden irrigation, compost and seed-swap planning.';
	const FOLDER = 'Committee minutes and correspondence with the town councils.';
	const NOTE = 'Spring watering rota for the shared beds and the greenhouses';
	const project = projectBuilder({ id: testProjectId(1), name: PROJECT });
	const folder = noteBuilder({
		id: testNoteId(1),
		projectId: project.id,
		kind: 'folder',
		title: FOLDER
	});
	const note = noteBuilder({ id: testNoteId(2), projectId: project.id, position: 1, title: NOTE });
	const SHORT = 'Household finances';
	const short = projectBuilder({ id: testProjectId(2), name: SHORT });
	const shell = shellContextBuilder({ projects: [project, short], noteTree: [folder, note] });

	type Box = {
		left: number;
		right: number;
		top: number;
		bottom: number;
		width: number;
		height: number;
	};
	const box = (element: Element): Box => {
		const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
		return { left, right, top, bottom, width, height };
	};
	/** The name's text box: the truncating span in the row's link or button. */
	const nameOf = (row: Element): Box => {
		const name = [...row.querySelectorAll('span')].find(
			(span) => span.textContent === row.textContent?.trim()
		);
		if (!name) throw new Error('The row has no name span');
		return box(name);
	};
	/**
	 * The actions that take a tap or a click, named by their labels. A button at no opacity still
	 * takes one, so it counts: on a phone it would open a menu nobody saw instead of the row.
	 */
	const actionsFor = (name: string): HTMLElement[] =>
		[...document.querySelectorAll<HTMLElement>('button[aria-label]')].filter((button) => {
			const label = button.getAttribute('aria-label') ?? '';
			const style = getComputedStyle(button);
			return (
				label.endsWith(name) &&
				/^(Actions for|Create in|Collapse|Expand)/.test(label) &&
				style.display !== 'none' &&
				style.visibility !== 'hidden' &&
				style.pointerEvents !== 'none'
			);
		});
	/** Pixels of the name that sit under an action of the same row; 0 when they are clear. */
	const overlap = (name: Box, actions: readonly HTMLElement[]) =>
		Math.max(
			0,
			...actions
				.map(box)
				.filter((action) => action.top < name.bottom && action.bottom > name.top)
				.map((action) => Math.round(name.right - action.left))
		);

	/**
	 * Where an action takes a tap: its own box grown by its `::after`, which the primitive uses to
	 * enlarge a small target without taking layout width.
	 */
	const hitArea = (action: Element): Box => {
		const own = box(action);
		const after = getComputedStyle(action, '::after');
		if (after.display === 'none' || after.content === 'none') return own;
		const [top, right, bottom, left] = [after.top, after.right, after.bottom, after.left].map(
			Number.parseFloat
		);
		const area = {
			left: own.left + left!,
			right: own.right - right!,
			top: own.top + top!,
			bottom: own.bottom - bottom!
		};
		return { ...area, width: area.right - area.left, height: area.bottom - area.top };
	};
	const glyphOf = (action: Element): Box => box(action.querySelector('svg')!);
	const covers = (area: Box, glyph: Box) =>
		area.left < glyph.right &&
		area.right > glyph.left &&
		area.top < glyph.bottom &&
		area.bottom > glyph.top;

	// On a phone the actions always show. A name is the row's content: a short one reads in full,
	// a long one stops where the first action starts. Each action keeps its compact look and
	// takes a tap 40px tall through its `::after`, never over a neighbour's glyph.
	it('shows a project name up to its actions on a phone, and gives each action a 40px tap', async () => {
		await page.viewport(390, 844);
		const screen = render(AppSidebar, { shell });
		await screen.getByRole('button', { name: 'Toggle Sidebar' }).click();
		const longRow = screen.getByRole('link', { name: PROJECT, exact: true });
		await expect.element(longRow).toBeVisible();
		const shortName = [
			...screen.getByRole('link', { name: SHORT, exact: true }).element().querySelectorAll('span')
		].find((span) => span.textContent === SHORT)!;
		const longName = nameOf(longRow.element());
		const longText = [...longRow.element().querySelectorAll('span')].find(
			(span) => span.textContent === PROJECT
		)!;
		const actions = actionsFor(PROJECT).sort((left, right) => box(left).left - box(right).left);
		const firstAction = box(actions[0]!);
		const taps = actions.map((action, index) => {
			const area = hitArea(action);
			const neighbours = actions.filter((_, other) => other !== index);
			return {
				height: Math.round(area.height),
				coversNeighbour: neighbours.some((neighbour) => covers(area, glyphOf(neighbour)))
			};
		});

		expect({
			shortInFull: shortName.scrollWidth === shortName.clientWidth,
			longTruncated: longText.scrollWidth > longText.clientWidth,
			longClearOfActions: longName.right <= firstAction.left,
			taps: taps.map(({ height, coversNeighbour }) => ({ tall: height >= 40, coversNeighbour }))
		}).toEqual({
			shortInFull: true,
			longTruncated: true,
			longClearOfActions: true,
			taps: Array.from({ length: 3 }, () => ({ tall: true, coversNeighbour: false }))
		});
	});

	it('keeps a folder name and a note title clear of actions a phone never shows', async () => {
		await page.viewport(390, 844);
		const screen = render(AppSidebar, { shell });
		await screen.getByRole('button', { name: 'Toggle Sidebar' }).click();
		const folderRow = screen.getByRole('button', { name: FOLDER, exact: true });
		await expect.element(folderRow).toBeVisible();
		expect({
			folder: overlap(nameOf(folderRow.element()), actionsFor(FOLDER)),
			note: overlap(
				nameOf(screen.getByRole('link', { name: NOTE, exact: true }).element()),
				actionsFor(NOTE)
			)
		}).toEqual({ folder: 0, note: 0 });
	});

	it('keeps each name clear of the actions its row shows under the pointer, at the narrowest sidebar', async () => {
		await page.viewport(1280, 800);
		const screen = render(AppSidebar, { shell, width: SIDEBAR_WIDTH_MIN_PX });
		const measure = async (row: ReturnType<typeof screen.getByRole>, name: string) => {
			await expect.element(row).toBeVisible();
			await row.hover();
			// The actions fade in and the name gives way over the micro duration; read the end state.
			await Promise.all(document.getAnimations().map((animation) => animation.finished));
			return overlap(nameOf(row.element()), actionsFor(name));
		};
		const rows = {
			project: await measure(screen.getByRole('link', { name: PROJECT, exact: true }), PROJECT),
			folder: await measure(screen.getByRole('button', { name: FOLDER, exact: true }), FOLDER),
			note: await measure(screen.getByRole('link', { name: NOTE, exact: true }), NOTE)
		};
		expect(rows).toEqual({ project: 0, folder: 0, note: 0 });
	});
});
