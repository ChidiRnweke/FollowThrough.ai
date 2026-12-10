import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import type { Widget } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import {
	topicGuideData,
	topicGuideDescription,
	topicGuideLayout,
	topicGuideTitle
} from '$lib/testing/widgets/fixtures/topic-guide';
import WidgetView from './widget-view.svelte';

/** Values the design system fixes for the frame (docs/design/design-system.md). */
const MUTED_LIGHT = 'oklch(0.966 0.005 106.5)';

const guide = () =>
	widgetBuilder({
		title: topicGuideTitle,
		layout: topicGuideLayout,
		data: topicGuideData('explore')
	});

/** Render `widget` `width` pixels wide, as a note sets it, or as its own page. */
const renderAt = async (width: number, widget: Widget, surface: 'frame' | 'page' = 'frame') => {
	const host = document.createElement('div');
	host.style.width = `${width}px`;
	document.body.append(host);
	const screen = render(WidgetView, { sources: { kind: 'rows', rows: {} }, widget, surface });
	host.append(screen.container);
	await expect
		.poll(() => host.querySelectorAll('[data-slot="widget-view"] *').length)
		.toBeGreaterThan(1);
	return host;
};

const box = (element: Element | null) => element!.getBoundingClientRect();
const parts = (host: HTMLElement) => ({
	frame: host.querySelector('[data-slot="widget-frame"]')!,
	band: host.querySelector('[data-slot="widget-band"]')!,
	body: host.querySelector('[data-slot="widget-frame-body"]')!
});

afterEach(() => document.body.replaceChildren());

describe('A widget set into a note', () => {
	it('is a 14px-radius frame with a 1px inset ring and a muted header band', async () => {
		const { frame, band } = parts(await renderAt(908, guide()));
		// The ring and the band's hairline are overlays, so the band's fill cannot cover them.
		const [ring, hairline] = [
			getComputedStyle(frame, '::after'),
			getComputedStyle(band, '::after')
		];

		expect({
			radius: getComputedStyle(frame).borderTopLeftRadius,
			ring: [
				ring.borderTopLeftRadius,
				/0px 0px 0px 1px/.test(ring.boxShadow),
				/inset/.test(ring.boxShadow)
			],
			band: getComputedStyle(band).backgroundColor,
			hairline: [hairline.height, hairline.bottom, hairline.backgroundColor]
		}).toEqual({
			radius: '14px',
			ring: ['14px', true, true],
			band: MUTED_LIGHT,
			hairline: ['1px', '0px', 'oklch(0.888 0.007 106.5)']
		});
	});

	it('pads the band 12/16/12/24 and the body 20/24/24 from the frame edge', async () => {
		const host = await renderAt(908, guide());
		const { frame, band, body } = parts(host);
		const edge = box(frame);
		const view = box(host.querySelector('[data-slot="widget-view"]'));

		expect({
			titleTop: Math.round(
				box(band.querySelector('[data-slot="widget-band-title"]')).top - edge.top
			),
			markLeft: Math.round(box(band.querySelector('svg')).left - edge.left),
			openRight: Math.round(edge.right - box(band.lastElementChild).right),
			bandBottom: Math.round(
				box(band).bottom - box(band.querySelector('[data-slot="widget-band-description"]')).bottom
			),
			bodyTop: Math.round(view.top - box(band).bottom),
			bodySides: [Math.round(view.left - edge.left), Math.round(edge.right - view.right)],
			bodyBottom: Math.round(edge.bottom - box(body).bottom + (box(body).bottom - view.bottom))
		}).toEqual({
			titleTop: 12,
			markLeft: 24,
			openRight: 16,
			bandBottom: 12,
			bodyTop: 20,
			bodySides: [24, 24],
			bodyBottom: 24
		});
	});

	it('steps its padding in to 16px when the widget is narrower than 448px', async () => {
		const host = await renderAt(380, guide());
		const { frame, band } = parts(host);
		const edge = box(frame);
		const view = box(host.querySelector('[data-slot="widget-view"]'));

		expect({
			markLeft: Math.round(box(band.querySelector('svg')).left - edge.left),
			body: [
				Math.round(view.top - box(band).bottom),
				Math.round(view.left - edge.left),
				Math.round(edge.right - view.right),
				Math.round(edge.bottom - view.bottom)
			]
		}).toEqual({ markLeft: 16, body: [16, 16, 16, 16] });
	});

	it('names the widget at 14/20 weight 500 over the root Card description at 13/18, two lines at most', async () => {
		const host = await renderAt(380, guide());
		const title = host.querySelector('[data-slot="widget-band-title"]')!;
		const description = host.querySelector('[data-slot="widget-band-description"]')!;
		const [t, d] = [getComputedStyle(title), getComputedStyle(description)];

		expect({
			title: [title.textContent, t.fontSize, t.lineHeight, t.fontWeight],
			description: [description.textContent?.trim(), d.fontSize, d.fontWeight],
			gap: Math.round(box(description).top - box(title).bottom),
			lines: Math.round(box(description).height / parseFloat(d.lineHeight))
		}).toEqual({
			title: [topicGuideTitle, '14px', '20px', '500'],
			description: [topicGuideDescription, '13px', '400'],
			gap: 4,
			lines: 2
		});
	});

	it('draws no box for the root Card and leaves its title to the band', async () => {
		const host = await renderAt(908, guide());

		expect({
			cards: host.querySelectorAll('[data-slot="widget-card"]').length,
			rootTitle: [...host.querySelectorAll('[data-slot="widget-view"] *')].some(
				(element) => element.childElementCount === 0 && element.textContent === topicGuideTitle
			)
		}).toEqual({ cards: 0, rootTitle: false });
	});

	it('shows the title alone when the root is not a Card or its Card has no description', async () => {
		const stack = widgetBuilder({
			title: 'Launch checklist',
			layout: {
				root: 'list',
				elements: {
					list: { type: 'Stack', props: {}, children: ['line'] },
					line: { type: 'Text', props: { text: 'Book the room.' }, children: [] }
				}
			},
			data: {}
		});
		const plain = widgetBuilder({ title: 'Launch checklist' });
		const bands = [];
		for (const widget of [stack, plain]) {
			const host = await renderAt(908, widget);
			const band = parts(host).band;
			bands.push([
				band.querySelector('[data-slot="widget-band-title"]')?.textContent,
				band.querySelector('[data-slot="widget-band-description"]')
			]);
		}

		expect(bands).toEqual([
			['Launch checklist', null],
			['Launch checklist', null]
		]);
	});
});

describe('A widget on its own page', () => {
	it('draws no frame and leads with the whole root Card description', async () => {
		const host = await renderAt(380, guide(), 'page');
		const lead = host.querySelector('[data-slot="widget-lead"]')!;

		expect({
			frame: host.querySelector('[data-slot="widget-frame"]'),
			lead: lead.textContent,
			clamped: lead.scrollHeight > lead.clientHeight
		}).toEqual({ frame: null, lead: topicGuideDescription, clamped: false });
	});
});
