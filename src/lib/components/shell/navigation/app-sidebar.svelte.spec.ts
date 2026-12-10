import { beforeEach, expect, it } from 'vitest';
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
