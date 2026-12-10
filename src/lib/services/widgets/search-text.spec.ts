import { WidgetSearchService } from '$lib/services/widgets/search-text';
const widgetSearch = new WidgetSearchService();
import { describe, expect, it } from 'vitest';
import { widgetTemplates } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';

describe('widget search text', () => {
	it('holds the title and the words the checklist shows', () => {
		expect(widgetSearch.text(widgetBuilder())).toBe(
			['Checklist', 'New item', 'Add a step', 'First step', 'Second step', 'Third step'].join('\n')
		);
	});
	it('does not change when an item is ticked', () => {
		const ticked = widgetBuilder({
			data: {
				...widgetTemplates.checklist.data,
				items: widgetTemplates.checklist.data.items.map((item) => ({ ...item, done: true }))
			}
		});
		expect(widgetSearch.text(ticked)).toBe(widgetSearch.text(widgetBuilder()));
	});
	it('finds a widget by a word it shows, and names the line the word is on', () => {
		const pattern = { text: 'second', regex: false, caseSensitive: false };
		expect(widgetSearch.match(widgetBuilder(), pattern)).toEqual({
			kind: 'content',
			line: 'Second step'
		});
	});
	it('finds a widget by its name before its content', () => {
		const pattern = { text: 'check', regex: false, caseSensitive: false };
		expect(widgetSearch.match(widgetBuilder(), pattern)).toEqual({ kind: 'name' });
	});
	it('does not find a widget by a word it does not show', () => {
		const pattern = { text: 'tax 2025', regex: false, caseSensitive: false };
		expect(widgetSearch.match(widgetBuilder(), pattern)).toEqual({ kind: 'none' });
	});
	it('reports a regular expression that does not compile', () => {
		const pattern = { text: 'step(', regex: true, caseSensitive: false };
		expect(widgetSearch.match(widgetBuilder(), pattern).kind).toBe('failure');
	});
	it('includes table column labels and select option labels', () => {
		const status = widgetSearch.text(
			widgetBuilder({ layout: widgetTemplates.status.layout, data: widgetTemplates.status.data })
		);
		expect(status.includes('Needs attention') && status.includes('At risk')).toBe(true);
	});
});
