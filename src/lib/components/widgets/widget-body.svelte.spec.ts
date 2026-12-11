import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import { widgetTemplates } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { topicGuideData, topicGuideLayout } from '$lib/testing/widgets/fixtures/topic-guide';
import WidgetView from './widget-view.svelte';

/**
 * The rhythm inside a widget's body, against the values the design system fixes ("Embedded
 * interactive objects"): measured geometry and computed type, never class names.
 */
const renderGuide = async (mode: 'explore' | 'request', width = 908) => {
	const host = document.createElement('div');
	host.style.width = `${width}px`;
	document.body.append(host);
	const screen = render(WidgetView, {
		sources: { kind: 'rows', rows: {} },
		widget: widgetBuilder({ layout: topicGuideLayout, data: topicGuideData(mode) })
	});
	host.append(screen.container);
	await expect.poll(() => host.querySelectorAll('[data-slot="widget-callout"]').length).toBe(1);
	return host;
};

const box = (element: Element) => element.getBoundingClientRect();
const gap = (above: Element, below: Element) => Math.round(box(below).top - box(above).bottom);
const type = (element: Element) => {
	const style = getComputedStyle(element);
	return [style.fontSize, style.lineHeight, style.fontWeight];
};
/** The visible element a body slot names, in document order. */
const slot = (host: HTMLElement, name: string, index = 0) =>
	[...host.querySelectorAll(`[data-slot="${name}"]`)].filter((element) => box(element).height > 0)[
		index
	]!;

afterEach(() => document.body.replaceChildren());

describe('A widget body', () => {
	it('labels a control above it at 13/18 weight 500, 4px away', async () => {
		const host = await renderGuide('explore');
		const field = slot(host, 'widget-select');
		const [label, control] = [
			field.firstElementChild!,
			field.querySelector('[data-slot="select-trigger"]')!
		];

		expect({ type: type(label), gap: gap(label, control) }).toEqual({
			type: ['13px', '18.2px', '500'],
			gap: 4
		});
	});

	it('sets the result 40px under the controls, a section heading 8px over its lead, and blocks 24px apart', async () => {
		const host = await renderGuide('explore');
		const [heading, lead] = [slot(host, 'widget-heading'), slot(host, 'widget-text')];
		const [table, callout] = [slot(host, 'widget-table'), slot(host, 'widget-callout')];
		const source = [...host.querySelectorAll('[data-tone="caption"]')].find(
			(c) => box(c).height > 0
		)!;

		expect({
			controlsToResult: gap(slot(host, 'widget-select'), heading),
			heading: type(heading),
			headingToLead: gap(heading, lead),
			leadToTable: gap(lead, table),
			tableToCallout: gap(table, callout),
			calloutToFootnotes: gap(callout, source)
		}).toEqual({
			controlsToResult: 40,
			heading: ['16px', '24px', '600'],
			headingToLead: 8,
			leadToTable: 24,
			tableToCallout: 24,
			calloutToFootnotes: 24
		});
	});

	it('sets footnotes as 12/16 captions, 4px apart', async () => {
		const host = await renderGuide('explore');
		const [source, caveat] = [...host.querySelectorAll('[data-tone="caption"]')].filter(
			(caption) => box(caption).height > 0
		);

		expect({ type: type(source!), gap: gap(source!, caveat!) }).toEqual({
			type: ['12px', '16px', '400'],
			gap: 4
		});
	});

	it('sets a callout on the muted wash, 10px round, padded 12px by 16px, with its title in weight 600', async () => {
		const host = await renderGuide('explore');
		const callout = slot(host, 'widget-callout');
		const style = getComputedStyle(callout);

		expect({
			fill: style.backgroundColor,
			radius: style.borderTopLeftRadius,
			padding: [style.paddingTop, style.paddingRight],
			title: type(callout.querySelector('p')!)
		}).toEqual({
			fill: 'oklch(0.966 0.005 106.5)',
			radius: '10px',
			padding: ['12px', '16px'],
			title: ['14px', '20px', '600']
		});
	});

	it('numbers steps in a muted column of tabular figures, two columns 32px apart where there is room', async () => {
		const host = await renderGuide('request');
		const steps = slot(host, 'widget-steps');
		const [first, second, third] = [...steps.children];
		const numeral = first!.firstElementChild!;

		expect({
			numerals: [...steps.children].map((step) => step.firstElementChild!.textContent),
			numeral: [...type(numeral), getComputedStyle(numeral).fontVariantNumeric],
			columnGap: Math.round(box(second!).left - box(first!).right),
			rowGap: gap(first!, third!) >= 24
		}).toEqual({
			numerals: ['1', '2', '3', '4', '5', '6'],
			numeral: ['14px', '20px', '500', 'tabular-nums'],
			columnGap: 32,
			rowGap: true
		});
	});

	it('lays steps in one column, 24px apart, in a narrow widget', async () => {
		const host = await renderGuide('request', 380);
		const [first, second] = [...slot(host, 'widget-steps').children];

		expect({ left: box(second!).left === box(first!).left, gap: gap(first!, second!) }).toEqual({
			left: true,
			gap: 24
		});
	});

	it('leaves a ticked option unstruck', async () => {
		const host = await renderGuide('request');
		const label = slot(host, 'widget-checkbox').querySelector('span:last-child')!;

		expect(getComputedStyle(label).textDecorationLine).toBe('none');
	});
});

/**
 * The status board names each workstream once, on its choice, and a workstream that needs
 * attention says so on the line of that choice: its pill stands beside the control, centred on
 * it, as a button beside a field does, not up beside the name.
 */
describe('A status board', () => {
	it('puts the pill beside the blocked workstream’s choice and names each workstream once', async () => {
		const host = document.createElement('div');
		host.style.width = '640px';
		document.body.append(host);
		const screen = render(WidgetView, {
			sources: { kind: 'rows', rows: {} },
			widget: widgetBuilder({
				layout: widgetTemplates.status.layout,
				data: widgetTemplates.status.data
			})
		});
		host.append(screen.container);
		await expect.poll(() => host.querySelectorAll('[data-slot="widget-badge"]').length).toBe(1);
		await Promise.all(document.getAnimations().map((animation) => animation.finished));
		const pill = box(slot(host, 'widget-badge'));
		const field = [...host.querySelectorAll('[data-slot="widget-select"]')].find(
			(element) => element.firstElementChild?.textContent === 'Launch'
		)!;
		const control = box(field.lastElementChild!);
		const middle = (edge: DOMRect) => (edge.top + edge.bottom) / 2;
		const names = [...host.querySelectorAll('*')].filter(
			(element) => element.children.length === 0 && element.textContent === 'Launch'
		);

		expect({
			offCentre: Math.round(Math.abs(middle(pill) - middle(control))),
			beside: pill.left >= control.right,
			names: names.length
		}).toEqual({ offCentre: 0, beside: true, names: 1 });
	});
});
