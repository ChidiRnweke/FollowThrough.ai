import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import '$lib/components/edra/editor.css';
import WidgetTable from './widget-table.svelte';

/** A widget embedded in a note renders inside the editor's `.tiptap` root. */
const renderInNote = () => {
	const host = document.createElement('div');
	host.className = 'tiptap';
	host.style.setProperty('--note-header-h', '120px');
	document.body.append(host);
	// The outer `props` is the render option; the inner one is the element's own `props`.
	const screen = render(WidgetTable, {
		props: {
			props: {
				columns: [
					{ key: 'year', label: 'Year' },
					{ key: 'balance', label: 'Balance' }
				],
				rows: [
					{ year: 5, balance: 100 },
					{ year: 10, balance: 200 },
					{ year: 15, balance: 300 }
				]
			},
			emit: () => undefined,
			on: () => ({ emit: () => undefined, shouldPreventDefault: false, bound: false })
		}
	});
	host.append(screen.container);
	return screen.container;
};

describe('Widget table inside a note', () => {
	it('keeps its header on its own row', () => {
		const header = renderInNote().querySelector<HTMLElement>('th')!;

		const offset =
			header.getBoundingClientRect().top - header.closest('table')!.getBoundingClientRect().top;

		expect(offset).toBeLessThan(2);
	});

	it('leaves note tables their sticky header', () => {
		const host = document.createElement('div');
		host.className = 'tiptap';
		host.innerHTML = '<table><tbody><tr><th>Year</th></tr><tr><td>5</td></tr></tbody></table>';
		document.body.append(host);

		const position = getComputedStyle(host.querySelector('th')!).position;

		expect(position).toBe('sticky');
	});
});

/** A table of `rows` under `columns`, in a widget body `width` pixels wide. */
const renderTable = (
	width: number,
	columns: readonly { key: string; label: string }[],
	rows: readonly { readonly [key: string]: string | number }[]
) => {
	const host = document.createElement('div');
	// The widget body is a size container; the table's narrow form follows its width.
	host.className = '@container';
	host.style.width = `${width}px`;
	document.body.append(host);
	const screen = render(WidgetTable, {
		props: {
			props: { columns, rows },
			emit: () => undefined,
			on: () => ({ emit: () => undefined, shouldPreventDefault: false, bound: false })
		}
	});
	host.append(screen.container);
	return host;
};

/** How many lines the text of `cell` takes. */
const lines = (cell: Element) => {
	const range = document.createRange();
	range.selectNodeContents(cell);
	return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
};

const SENTENCE =
	'The wiki gets an address only your office network and your VPN can reach, so a leaked password alone is not enough to read it.';

describe('Widget table width', () => {
	it('wraps a sentence inside a narrow widget instead of scrolling sideways', () => {
		const host = renderTable(
			360,
			[
				{ key: 'aspect', label: 'Aspect' },
				{ key: 'detail', label: 'How it works' },
				{ key: 'region', label: 'Region' }
			],
			[{ aspect: 'Private network', detail: SENTENCE, region: 'Frankfurt' }]
		);
		const container = host.querySelector<HTMLElement>('[data-slot="table-container"]')!;

		expect({
			hiddenWidth: container.scrollWidth - container.clientWidth,
			wraps: lines(host.querySelectorAll('td')[1]!) > 1
		}).toEqual({ hiddenWidth: 0, wraps: true });
	});

	it('keeps a column of numbers on one line, right-aligned in tabular figures', () => {
		const host = renderTable(
			360,
			[
				{ key: 'plan', label: 'Plan' },
				{ key: 'detail', label: 'How it works' },
				{ key: 'price', label: 'Price per month' }
			],
			[
				{ plan: 'Team', detail: SENTENCE, price: 1250 },
				{ plan: 'Starter', detail: 'Shared servers.', price: 80 }
			]
		);
		const [header, cell] = [host.querySelectorAll('th')[2]!, host.querySelectorAll('td')[2]!];

		expect({
			header: getComputedStyle(header).textAlign,
			cell: getComputedStyle(cell).textAlign,
			figures: getComputedStyle(cell).fontVariantNumeric,
			lines: lines(cell)
		}).toEqual({ header: 'right', cell: 'right', figures: 'tabular-nums', lines: 1 });
	});
});

const NAMED = [
	{ key: 'aspect', label: 'Aspect' },
	{ key: 'detail', label: 'How it works' }
] as const;
const NAMED_ROWS = [
	{ aspect: 'Private network', detail: SENTENCE },
	{ aspect: 'Region', detail: 'Frankfurt, Amsterdam or Paris.' }
];

describe('Widget table of names and their text', () => {
	it('sets the header in muted 13/18 weight 500 and each row 10px from its hairlines', () => {
		const host = renderTable(860, NAMED, NAMED_ROWS);
		const [header, firstRow, secondRow] = [...host.querySelectorAll('tr')];
		const head = getComputedStyle(header!.firstElementChild!);
		const cell = getComputedStyle(firstRow!.firstElementChild!);

		expect({
			head: [head.fontSize, head.lineHeight, head.fontWeight, head.paddingBottom, head.paddingLeft],
			cell: [cell.fontSize, cell.lineHeight, cell.paddingTop, cell.paddingBottom, cell.paddingLeft],
			headerRowToFirst: Math.round(
				firstRow!.firstElementChild!.firstChild!.parentElement!.getBoundingClientRect().top -
					header!.getBoundingClientRect().bottom
			),
			rows: [firstRow, secondRow].map((row) => getComputedStyle(row!).borderBottomWidth)
		}).toEqual({
			head: ['13px', '18.2px', '500', '12px', '0px'],
			cell: ['14px', '20px', '10px', '10px', '0px'],
			headerRowToFirst: 0,
			rows: ['1px', '0px']
		});
	});

	it('names each row in weight 600 across 30% of the width', () => {
		const host = renderTable(860, NAMED, NAMED_ROWS);
		const [name, text] = [...host.querySelectorAll('tbody tr:first-child td')];
		const table = host.querySelector('table')!.getBoundingClientRect().width;

		expect({
			weights: [getComputedStyle(name!).fontWeight, getComputedStyle(text!).fontWeight],
			share: Math.round((name!.getBoundingClientRect().width / table) * 100)
		}).toEqual({ weights: ['600', '400'], share: 30 });
	});

	it('stacks each row as its name over its text, 4px apart, in a narrow widget', () => {
		const host = renderTable(340, NAMED, NAMED_ROWS);
		const [name, text] = [
			...host.querySelectorAll(
				'[data-slot="widget-table-stacked"] dt, [data-slot="widget-table-stacked"] dd'
			)
		];

		expect({
			header: host.querySelector('thead')!.getBoundingClientRect().height,
			name: [name!.textContent, getComputedStyle(name!).fontWeight],
			gap: Math.round(text!.getBoundingClientRect().top - name!.getBoundingClientRect().bottom)
		}).toEqual({ header: 0, name: ['Private network', '600'], gap: 4 });
	});

	it('keeps a table of names and dates a plain table', () => {
		const host = renderTable(
			860,
			[
				{ key: 'note', label: 'Note' },
				{ key: 'updated', label: 'Updated' }
			],
			[{ note: 'Hosting the team wiki', updated: '2026-12-10' }]
		);

		expect(getComputedStyle(host.querySelector('td')!).fontWeight).toBe('400');
	});

	it('keeps a numeric first column out of the name rule', () => {
		const host = renderTable(
			860,
			[
				{ key: 'year', label: 'Year' },
				{ key: 'note', label: 'Note' }
			],
			[{ year: 2026, note: 'Launch.' }]
		);
		const year = host.querySelector('td')!;

		expect([getComputedStyle(year).fontWeight, getComputedStyle(year).textAlign]).toEqual([
			'400',
			'right'
		]);
	});

	it('keeps the header over "Nothing here yet." 12px under its hairline', () => {
		const host = renderTable(860, NAMED, []);
		const header = host.querySelector('thead')!.getBoundingClientRect();
		const empty = host.querySelector('tbody td')!;
		const style = getComputedStyle(empty);

		expect({
			text: empty.textContent?.trim(),
			color: style.color,
			// The top of the line box: the cell's edge plus its padding.
			gap: Math.round(
				empty.getBoundingClientRect().top + parseFloat(style.paddingTop) - header.bottom
			)
		}).toEqual({ text: 'Nothing here yet.', color: 'oklch(0.54 0.031 107.3)', gap: 12 });
	});
});
