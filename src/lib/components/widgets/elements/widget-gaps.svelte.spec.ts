import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import WidgetView from '../widget-view.svelte';

type Gap = 'sm' | 'md' | 'lg' | 'xl' | null;

/**
 * The rungs of the spacing ladder in the design system: `item` (8px) between items of one group,
 * `row` (12px) between rows, `group` (24px) between groups, `section` (40px) from the controls
 * to their result. A layout that names no gap gets `md`.
 */
const LADDER = [
	['sm', 8],
	['md', 12],
	['lg', 24],
	['xl', 40],
	[null, 12]
] as const satisfies readonly (readonly [Gap, number])[];

/** Lay two short texts out in a `type` container with `gap`, 640 pixels wide. */
const renderPair = async (type: 'Stack' | 'Grid', gap: Gap) => {
	const host = document.createElement('div');
	host.style.width = '640px';
	document.body.append(host);
	const screen = render(WidgetView, {
		sources: { kind: 'rows', rows: {} },
		widget: widgetBuilder({
			layout: {
				root: 'pair',
				elements: {
					pair: {
						type,
						props: type === 'Stack' ? { gap } : { columns: 2, gap },
						children: ['first', 'second']
					},
					first: { type: 'Text', props: { text: 'Region' }, children: [] },
					second: { type: 'Text', props: { text: 'Frankfurt' }, children: [] }
				}
			},
			data: {}
		})
	});
	host.append(screen.container);
	await expect.poll(() => host.querySelectorAll('[data-slot="widget-text"]').length).toBe(2);
	const [first, second] = [...host.querySelectorAll('[data-slot="widget-text"]')].map((text) =>
		text.getBoundingClientRect()
	);
	return { first: first!, second: second! };
};

describe('Widget layout gaps', () => {
	it.each(LADDER)('stacks children a %s gap apart on the %ipx rung', async (gap, pixels) => {
		const { first, second } = await renderPair('Stack', gap);

		expect(Math.round(second.top - first.bottom)).toBe(pixels);
	});

	it.each(LADDER)('sets grid columns a %s gap apart on the %ipx rung', async (gap, pixels) => {
		const { first, second } = await renderPair('Grid', gap);

		expect(Math.round(second.left - first.right)).toBe(pixels);
	});
});
