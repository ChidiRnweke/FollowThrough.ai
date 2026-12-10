import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import WidgetView from '../widget-view.svelte';

const LONG_LABEL = 'Backups, restores and point-in-time recovery';

/**
 * Render a choice among five options, which is always the Select, in a box of `width` pixels,
 * choosing an option with a long label.
 */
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
								{ value: 'backups', label: LONG_LABEL },
								{ value: 'sso', label: 'Single sign-on' },
								{ value: 'pricing', label: 'Pricing' },
								{ value: 'support', label: 'Support' }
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

/** A choice among `options`, `width` pixels wide, with the second option chosen. */
const renderChoice = (width: number, options: readonly string[]) => {
	const host = document.createElement('div');
	host.style.width = `${width}px`;
	document.body.append(host);
	const screen = render(WidgetView, {
		sources: { kind: 'rows', rows: {} },
		onChange: async () => ({ kind: 'staged' }),
		widget: widgetBuilder({
			layout: {
				root: 'plan',
				elements: {
					plan: {
						type: 'Select',
						props: {
							label: 'The team’s plan',
							value: { $bindState: '/plan' },
							options: options.map((label, index) => ({ value: `o${index}`, label }))
						},
						children: []
					}
				}
			},
			data: { plan: 'o1' }
		})
	});
	host.append(screen.container);
	return { host, screen };
};

/** Which control shows the choice, and which option it shows as chosen. */
const shown = (host: HTMLElement) => {
	const pills = [...host.querySelectorAll('[data-slot="toggle-group-item"]')];
	return pills.length > 0
		? {
				control: 'pills',
				chosen: pills
					.filter((pill) => pill.getAttribute('data-state') === 'on')
					.map((pill) => pill.textContent?.trim()),
				rows: new Set(pills.map((pill) => Math.round(pill.getBoundingClientRect().top))).size
			}
		: {
				control: 'select',
				chosen: [host.querySelector('[data-slot="select-trigger"]')?.textContent?.trim()],
				rows: 1
			};
};

const SHORT = ['Starter', 'Team', 'Business'];
const LONG = [
	'Chat in the team workspace, from any channel',
	'Existing software through the public API',
	'Browser and a purpose-built page',
	'Event, queue or schedule'
];

describe('Widget choice among a few options', () => {
	it('shows options that fit on one row as outline pills, the chosen one pressed', async () => {
		const { host } = renderChoice(640, SHORT);

		await expect.poll(() => shown(host)).toEqual({ control: 'pills', chosen: ['Team'], rows: 1 });
	});

	it('falls back to the Select when the options do not fit on one row, so no pill is orphaned', async () => {
		const { host } = renderChoice(640, LONG);
		await new Promise((resolve) => requestAnimationFrame(resolve));

		expect(shown(host)).toEqual({ control: 'select', chosen: [LONG[1]], rows: 1 });
	});

	it('keeps the chosen pill pressed when it is pressed again', async () => {
		const { host, screen } = renderChoice(640, SHORT);
		await expect.poll(() => shown(host).control).toBe('pills');

		await screen.getByRole('radio', { name: 'Team' }).click();

		expect(shown(host)).toEqual({ control: 'pills', chosen: ['Team'], rows: 1 });
	});

	it('paints its final form on the first frame', async () => {
		const { host } = renderChoice(640, SHORT);
		const first = await new Promise((resolve) =>
			requestAnimationFrame(() => resolve(shown(host).control))
		);

		expect(first).toBe('pills');
	});
});
