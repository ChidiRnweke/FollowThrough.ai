import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import WidgetView from '../widget-view.svelte';

describe('Widget fields on a phone', () => {
	// Below 16px, iOS Safari zooms the page when a field takes focus. The 13px size belongs to
	// the label above each field, never to the field itself.
	it('keeps text and number fields at 16px under their 13px labels', async () => {
		await page.viewport(390, 844);
		const screen = render(WidgetView, {
			sources: { kind: 'rows', rows: {} },
			onChange: async () => ({ kind: 'staged' }),
			widget: widgetBuilder({
				layout: {
					root: 'fields',
					elements: {
						fields: { type: 'Stack', props: {}, children: ['note', 'count'] },
						note: {
							type: 'TextInput',
							props: { label: 'Note', value: { $bindState: '/note' } },
							children: []
						},
						count: {
							type: 'NumberInput',
							props: { label: 'Editors', value: { $bindState: '/count' } },
							children: []
						}
					}
				},
				data: { note: '', count: 3 }
			})
		});
		const size = (name: string) => getComputedStyle(screen.getByLabelText(name).element()).fontSize;
		const labels = [...screen.container.querySelectorAll('label')].map(
			(label) => getComputedStyle(label).fontSize
		);

		expect({ fields: [size('Note'), size('Editors')], labels }).toEqual({
			fields: ['16px', '16px'],
			labels: ['13px', '13px']
		});
	});
});
