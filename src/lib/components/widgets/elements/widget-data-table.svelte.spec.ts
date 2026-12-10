import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import WidgetView from '../widget-view.svelte';

/** A budget table whose category labels run long, in a widget `width` pixels wide. */
const renderTable = async (width: number) => {
	const host = document.createElement('div');
	host.style.width = `${width}px`;
	document.body.append(host);
	const screen = render(WidgetView, {
		sources: { kind: 'rows', rows: {} },
		widget: widgetBuilder({
			layout: {
				root: 'table',
				elements: {
					table: {
						type: 'DataTable',
						props: {
							rows: { $bindState: '/rows' },
							columns: [
								{ key: 'item', label: 'Item', kind: 'text' },
								{
									key: 'category',
									label: 'Category',
									kind: 'select',
									options: [
										{ value: 'hosting', label: 'Hosting' },
										{ value: 'networking', label: 'Private networking and EU regions' }
									]
								},
								{ key: 'amount', label: 'Amount', kind: 'number' }
							]
						},
						children: []
					}
				}
			},
			data: {
				rows: [
					{ item: 'Wiki plan', category: 'hosting', amount: 120 },
					{ item: 'Private network', category: 'networking', amount: 40 }
				]
			}
		})
	});
	host.append(screen.container);
	await expect.poll(() => host.querySelectorAll('[data-slot="select-trigger"]').length).toBe(2);
	return host;
};

describe('Widget data table', () => {
	it('fits a long select label in a narrow widget instead of scrolling sideways', async () => {
		// 460px for the widget, its frame and 24px body padding included: about 410px of table.
		const host = await renderTable(460);
		const container = host.querySelector<HTMLElement>('[data-slot="table-container"]')!;
		const trigger = host.querySelectorAll<HTMLElement>('[data-slot="select-trigger"]')[1]!;
		const chevron = trigger.querySelector('svg')!;

		expect({
			hiddenWidth: container.scrollWidth - container.clientWidth,
			chevronPastTrigger: Math.max(
				0,
				Math.round(chevron.getBoundingClientRect().right - trigger.getBoundingClientRect().right)
			)
		}).toEqual({ hiddenWidth: 0, chevronPastTrigger: 0 });
	});

	it('shows a long select label whole when the widget has room', async () => {
		const host = await renderTable(900);
		const trigger = host.querySelectorAll<HTMLElement>('[data-slot="select-trigger"]')[1]!;
		const label = [...trigger.querySelectorAll('*'), trigger]
			.flatMap((element) => [...element.childNodes])
			.find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())!;
		const range = document.createRange();
		range.selectNodeContents(label);
		const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));

		expect(lines.size).toBe(1);
	});
});
