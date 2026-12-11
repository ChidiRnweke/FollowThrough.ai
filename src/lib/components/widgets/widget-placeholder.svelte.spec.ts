import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import type { Widget } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { testNow } from '$lib/testing/workspace/fixtures/domain-builders';
import WidgetPlaceholder, { type WidgetPlaceholderActions } from './widget-placeholder.svelte';

/** A typed recording of what the reader asked the placeholder to do. */
const recorded = () => {
	const asked: string[] = [];
	const actions: WidgetPlaceholderActions = {
		remove: () => void asked.push('remove'),
		rebuild: () => void asked.push('rebuild'),
		restore: (widget: Widget) => void asked.push(`restore ${widget.title}`),
		retry: () => void asked.push('retry')
	};
	return { asked, actions };
};

describe('An embed whose widget cannot be shown', () => {
	it('says a deleted widget was deleted, inside its frame, and offers to remove the embed', async () => {
		const { asked, actions } = recorded();
		const screen = await render(WidgetPlaceholder, { state: { kind: 'deleted' }, actions });
		await expect.element(screen.getByText('Widget not available', { exact: true })).toBeVisible();
		await expect
			.element(
				screen.getByText('This widget was deleted forever, so the note keeps this placeholder.')
			)
			.toBeVisible();
		await screen.getByRole('button', { name: 'Remove from note' }).click();
		await screen.getByRole('button', { name: 'Ask the agent to rebuild it' }).click();
		expect(asked).toEqual(['remove', 'rebuild']);
	});

	it('says a widget the workspace does not hold was not found, and never that it is loading', async () => {
		const screen = await render(WidgetPlaceholder, {
			state: { kind: 'not-found' },
			actions: recorded().actions
		});
		await expect
			.element(
				screen.getByText(
					'No widget with this link is in your workspace, so the note keeps this placeholder.'
				)
			)
			.toBeVisible();
		await expect.element(screen.getByText('Loading the widget…')).not.toBeInTheDocument();
	});

	it('offers no removal while the workspace is closed, since nobody could ask the server', async () => {
		const screen = await render(WidgetPlaceholder, {
			state: { kind: 'closed' },
			actions: recorded().actions
		});
		await expect
			.element(
				screen.getByText(
					'The workspace is not open on this device, so this widget cannot be shown yet.'
				)
			)
			.toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Remove from note' }))
			.not.toBeInTheDocument();
	});

	it('offers nothing to change in a read-only pane', async () => {
		const screen = await render(WidgetPlaceholder, { state: { kind: 'deleted' } });
		await expect
			.element(screen.getByRole('button', { name: 'Remove from note' }))
			.not.toBeInTheDocument();
	});

	it('offers to restore a trashed widget beside the reason', async () => {
		const { asked, actions } = recorded();
		const widget = widgetBuilder({ title: 'Month-end checklist', archivedAt: testNow });
		const screen = await render(WidgetPlaceholder, { state: { kind: 'trashed', widget }, actions });
		await expect
			.element(screen.getByText('This widget is in the trash. Restore it to use it here again.'))
			.toBeVisible();
		await screen.getByRole('button', { name: 'Restore' }).click();
		expect(asked).toEqual(['restore Month-end checklist']);
	});
});
