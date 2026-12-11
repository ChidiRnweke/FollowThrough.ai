import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import TipFixture from './tooltip-tip.fixture.svelte';

/**
 * A tooltip answers a pointer resting on its control, or a keyboard user arriving on it. A panel
 * that moves focus onto its close button as it opens is neither, so the tooltip stays shut.
 */
describe('A tooltip on a button a panel focuses as it opens', () => {
	const openByClick = async () => {
		const screen = await render(TipFixture);
		await screen.getByRole('button', { name: 'Open panel' }).click();
		const close = page.getByRole('button', { name: 'Close panel' });
		await expect.element(close).toHaveFocus();
		return close;
	};

	it('stays shut when a click opens the panel', async () => {
		await openByClick();
		// The tooltip opens at once (no delay) when it opens at all; give it two frames to show.
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		expect(document.querySelector('[role="tooltip"]')).toBeNull();
	});

	it('shows when the keyboard reaches the button', async () => {
		await openByClick();
		await userEvent.tab();
		await userEvent.tab({ shift: true });
		await expect.element(page.getByRole('tooltip')).toHaveTextContent('Close panel');
	});
});
