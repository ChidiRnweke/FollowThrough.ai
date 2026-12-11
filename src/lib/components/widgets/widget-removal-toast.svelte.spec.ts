import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import { Toaster } from '$lib/components/ui/sonner';
import type { WidgetRemoval } from '$lib/components/edra/commands/WidgetRemovals';
import { widgetEdits } from './widget-edits';

/** A removal that records whether the reader undid it. */
const removal = () => {
	const undone: string[] = [];
	const value: WidgetRemoval = {
		widgetId: null,
		restore: () => {
			undone.push('restored');
			return { kind: 'restored' };
		},
		forget: () => undefined
	};
	return { undone, value };
};

describe('Removing an embed from a note', () => {
	it('says so in a toast whose Undo puts the embed back', async () => {
		const screen = await render(Toaster);
		const { undone, value } = removal();
		widgetEdits.announceRemoval(value);
		await expect
			.element(screen.getByText('Removed the missing widget from this note.'))
			.toBeVisible();
		await screen.getByRole('button', { name: 'Undo' }).click();
		expect(undone).toEqual(['restored']);
	});

	it('withdraws Undo once the embed is back by other means', async () => {
		const screen = await render(Toaster);
		const { value } = removal();
		widgetEdits.announceRemoval(value);
		await expect
			.element(screen.getByText('Removed the missing widget from this note.'))
			.toBeVisible();
		widgetEdits.endRemoval(value);
		await expect
			.element(screen.getByText('Removed the missing widget from this note.'))
			.not.toBeInTheDocument();
	});
});
