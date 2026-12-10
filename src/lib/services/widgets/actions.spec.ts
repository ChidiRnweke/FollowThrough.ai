import { describe, expect, it } from 'vitest';
import { topicButtonsGuide } from '$lib/testing/widgets/fixtures/guides';
import { WidgetActionService } from './actions';

const actions = new WidgetActionService();

describe('the layout a renderer is given', () => {
	it('reads an item value where an action sets one, and keeps the path it writes to', () => {
		expect(actions.rendered(topicButtonsGuide.layout).elements.pick?.on).toEqual({
			press: { action: 'setState', params: { statePath: '/focus', value: { $bindItem: 'id' } } }
		});
	});
});
