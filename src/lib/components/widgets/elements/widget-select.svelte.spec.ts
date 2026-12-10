import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import WidgetView from '../widget-view.svelte';

const LONG_LABEL = 'Backups, restores and point-in-time recovery';

/** Render the Select in a box of `width` pixels, choosing an option with a long label. */
const renderSelect = (width: number) => {
	const host = document.createElement('div');
	host.style.width = `${width}px`;
	document.body.append(host);
	const screen = render(WidgetView, {
		sources: { kind: 'rows', rows: {} },
		widget: widgetBuilder({
			layout: {
				root: 'topic',
				elements: {
					topic: {
						type: 'Select',
						props: {
							label: 'Explore a topic',
							value: { $bindState: '/focus' },
							options: [
								{ value: 'managed', label: 'Managed hosting' },
								{ value: 'backups', label: LONG_LABEL }
							]
						},
						children: []
					}
				}
			},
			data: { focus: 'backups' }
		})
	});
	host.append(screen.container);
	const trigger = host.querySelector<HTMLElement>('[data-slot="select-trigger"]')!;
	return { host, trigger, chevron: trigger.querySelector('svg')! };
};

/** How far each edge of `inner` reaches past `outer`, in whole pixels; 0 when it stays inside. */
const overflow = (inner: DOMRect, outer: DOMRect) => ({
	left: Math.max(0, Math.round(outer.left - inner.left)),
	right: Math.max(0, Math.round(inner.right - outer.right))
});

/** The box of the trigger's label text itself, as laid out, clipped or not. */
const labelBox = (trigger: HTMLElement): DOMRect => {
	const walker = document.createTreeWalker(trigger, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode();
	while (node && node.textContent?.trim() === '') node = walker.nextNode();
	const range = document.createRange();
	range.selectNodeContents(node!);
	return range.getBoundingClientRect();
};

/** How many lines the trigger's label text is laid out on, shown or clipped. */
const lines = (trigger: HTMLElement) => {
	const walker = document.createTreeWalker(trigger, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode();
	while (node && node.textContent?.trim() === '') node = walker.nextNode();
	const range = document.createRange();
	range.selectNodeContents(node!);
	return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
};

describe('Widget select', () => {
	it('holds a long option label and its chevron inside the trigger', () => {
		const { trigger, chevron } = renderSelect(640);
		const box = trigger.getBoundingClientRect();

		expect({
			label: overflow(labelBox(trigger), box),
			labelLines: lines(trigger),
			chevron: overflow(chevron.getBoundingClientRect(), box)
		}).toEqual({ label: { left: 0, right: 0 }, labelLines: 1, chevron: { left: 0, right: 0 } });
	});

	it('stays inside a narrow widget, chevron included', () => {
		const { host, trigger, chevron } = renderSelect(200);
		const box = trigger.getBoundingClientRect();

		expect({
			trigger: overflow(box, host.getBoundingClientRect()),
			chevron: overflow(chevron.getBoundingClientRect(), box)
		}).toEqual({ trigger: { left: 0, right: 0 }, chevron: { left: 0, right: 0 } });
	});
});
