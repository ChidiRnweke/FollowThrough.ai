import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import '$lib/components/edra/editor.css';
import type { Widget } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { topicGuideData, topicGuideLayout } from '$lib/testing/widgets/fixtures/topic-guide';
import WidgetView from './widget-view.svelte';

/** The properties a note's typography sets, which a widget must not take from it. */
const PROPERTIES = [
	'margin-top',
	'margin-bottom',
	'padding-left',
	'font-size',
	'line-height',
	'font-weight',
	'letter-spacing',
	'list-style-type',
	'text-decoration-line',
	'border-bottom-width'
] as const;

/** Render `widget` in `host`, as wide as a note column, and read each element's own style. */
const styles = async (host: HTMLElement, widget: Widget) => {
	host.style.width = '720px';
	const screen = render(WidgetView, { sources: { kind: 'rows', rows: {} }, widget });
	host.append(screen.container);
	const view = host.querySelector<HTMLElement>('[data-slot="widget-view"]')!;
	await expect.poll(() => view.querySelectorAll('[data-slot]').length).toBeGreaterThan(4);
	return [...view.querySelectorAll<HTMLElement>('*')]
		.filter((element) => !(element instanceof SVGElement))
		.map((element) => {
			const style = getComputedStyle(element);
			return {
				element: element.dataset.slot ?? element.tagName.toLowerCase(),
				...Object.fromEntries(PROPERTIES.map((name) => [name, style.getPropertyValue(name)]))
			};
		});
};

/**
 * A page of its own, and a note: the note editor sets its body in Tailwind's `prose` and renders a
 * widget node inside its `.tiptap` root.
 */
const hosts = () => {
	const page = document.createElement('div');
	const note = document.createElement('div');
	note.className = 'prose';
	const editor = document.createElement('div');
	editor.className = 'tiptap';
	note.append(editor);
	const node = document.createElement('div');
	node.dataset.widgetNode = 'guide';
	node.contentEditable = 'false';
	editor.append(node);
	document.body.append(page, note);
	return { page, node };
};

const widgets = {
	'a topic, its table and its cards': widgetBuilder({
		layout: topicGuideLayout,
		data: topicGuideData('explore')
	}),
	'a grid of controls and six cards': widgetBuilder({
		layout: topicGuideLayout,
		data: topicGuideData('compare')
	}),
	// A formula that parses but cannot be worked out lists its problem under the widget.
	'a formula problem': widgetBuilder({
		layout: { ...topicGuideLayout, derived: { total: 'sum(@/title)' } },
		data: topicGuideData('explore')
	})
};

describe('A widget embedded in a note', () => {
	it.each(Object.entries(widgets))(
		'keeps the typography and spacing it has on its own page, showing %s',
		async (_, widget) => {
			const { page, node } = hosts();

			const alone = await styles(page, widget);
			const embedded = await styles(node, widget);

			expect(embedded).toEqual(alone);
		}
	);
});
