import { describe, expect, it } from 'vitest';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { testNow } from '$lib/testing/workspace/fixtures/domain-builders';
import { widgetEmbedState } from './widget-embed';

/** A lookup miss must not look like loading, nor like success. */
describe('what an embed shows for the widget it names', () => {
	it('says the widget is not found when the server, asked, has none', () => {
		expect(widgetEmbedState({ kind: 'unavailable' }, 'online')).toEqual({ kind: 'not-found' });
	});
	it('says the widget is not on this device when nobody could be asked', () => {
		expect(widgetEmbedState({ kind: 'unavailable' }, 'offline')).toEqual({ kind: 'offline' });
	});
	it('does not call a widget missing while the workspace is closed, which nobody could ask', () => {
		expect(widgetEmbedState({ kind: 'unavailable' }, 'closed')).toEqual({ kind: 'closed' });
	});
	it('says a widget deleted forever was deleted', () => {
		expect(widgetEmbedState({ kind: 'deleted' }, 'online')).toEqual({ kind: 'deleted' });
	});
	it('keeps the reason a download failed', () => {
		expect(widgetEmbedState({ kind: 'failure', message: 'Server error' }, 'online')).toEqual({
			kind: 'failed',
			message: 'Server error'
		});
	});
	it('loads only while the answer is still on its way', () => {
		expect(widgetEmbedState({ kind: 'wait' }, 'online')).toEqual({ kind: 'loading' });
	});
	it('shows a trashed widget as trashed', () => {
		const widget = widgetBuilder({ archivedAt: testNow });
		expect(widgetEmbedState({ kind: 'ready', value: widget }, 'online')).toEqual({
			kind: 'trashed',
			widget
		});
	});
});
