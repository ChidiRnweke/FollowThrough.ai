import '../../../routes/layout.css';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { WidgetChange } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import WidgetJsonEditor from './widget-json-editor.svelte';

const document = (widget = widgetBuilder()) =>
	JSON.stringify({ layout: widget.layout, data: widget.data }, null, 2);

describe('Widget JSON editor', () => {
	it('numbers every line of the widget, layout and data in one document', async () => {
		const screen = await render(WidgetJsonEditor, {
			widget: widgetBuilder(),
			onapply: async () => undefined,
			oncancel: () => undefined,
			onreload: () => undefined
		});
		const lines = document().split('\n').length;
		await expect.poll(() => globalThis.document.querySelectorAll('[data-line]').length).toBe(lines);
		await expect.element(screen.getByLabelText('Widget JSON')).toHaveValue(document());
	});

	it('says what is wrong with a value, with an example, and on which line', async () => {
		const widget = widgetBuilder({
			layout: {
				root: 'card',
				elements: {
					card: { type: 'Card', props: {}, children: ['progress'] },
					progress: { type: 'Progress', props: { value: 3, max: 10 }, children: [] }
				}
			},
			data: {}
		});
		const screen = await render(WidgetJsonEditor, {
			widget,
			onapply: async () => undefined,
			oncancel: () => undefined,
			onreload: () => undefined
		});
		const text = document(widget);
		await screen.getByLabelText('Widget JSON').fill(text.replace('"max": 10', '"max": "ten"'));
		await expect.element(screen.getByText('“max” must be a number, such as 10.')).toBeVisible();
		const line = text.split('\n').findIndex((entry) => entry.includes('"max": 10')) + 1;
		await expect.element(screen.getByText(`Line ${line}`, { exact: true })).toBeVisible();
	});

	it('shows a fault the write inspection refuses on its line, in its own words', async () => {
		const screen = await render(WidgetJsonEditor, {
			widget: widgetBuilder(),
			onapply: async () => undefined,
			oncancel: () => undefined,
			onreload: () => undefined
		});
		const text = document();
		await screen
			.getByLabelText('Widget JSON')
			.fill(text.replace('"/derived/draftEmpty"', '"/derived/draftEmpy"'));
		await expect
			.element(screen.getByText(/`\/derived\/draftEmpy` names no formula in this layout/))
			.toBeVisible();
		// The inspection names the prop that reads, so the line is the prop's own.
		const line = text.split('\n').findIndex((entry) => entry.includes('"disabled": {')) + 1;
		await expect.element(screen.getByRole('button', { name: `Go to line ${line}` })).toBeVisible();
		await expect.element(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
	});

	it('points at the line where the text stops being JSON', async () => {
		const screen = await render(WidgetJsonEditor, {
			widget: widgetBuilder(),
			onapply: async () => undefined,
			oncancel: () => undefined,
			onreload: () => undefined
		});
		await screen.getByLabelText('Widget JSON').fill('{\n  "layout": {\n  "data": }\n}');
		await expect.element(screen.getByRole('button', { name: 'Go to line 3' })).toBeVisible();
	});

	it('applies an edited label as one data change', async () => {
		const applied: (readonly WidgetChange[])[] = [];
		const widget = widgetBuilder();
		const screen = await render(WidgetJsonEditor, {
			widget,
			onapply: async (changes) => {
				applied.push(changes);
			},
			oncancel: () => undefined,
			onreload: () => undefined
		});
		await screen.getByLabelText('Widget JSON').fill(
			JSON.stringify({
				layout: widget.layout,
				data: { ...widget.data, items: [{ id: 'first', label: 'Write the brief', done: false }] }
			})
		);
		await screen.getByRole('button', { name: 'Apply' }).click();
		await expect
			.poll(() => applied)
			.toEqual([
				[
					{
						kind: 'data',
						patch: [
							{
								op: 'replace',
								path: '/items',
								value: [{ id: 'first', label: 'Write the brief', done: false }]
							}
						]
					}
				]
			]);
	});
});
