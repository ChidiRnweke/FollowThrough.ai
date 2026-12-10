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
