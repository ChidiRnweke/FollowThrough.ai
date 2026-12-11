import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SafeSvgPreview from './safe-svg-preview.svelte';

describe('Sanitized SVG preview rendering', () => {
	it('renders the preview as an image resource', async () => {
		const screen = await render(SafeSvgPreview, {
			svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Architecture</text></svg>',
			alt: 'Architecture preview'
		});
		await expect.element(screen.getByRole('img', { name: 'Architecture preview' })).toBeVisible();
	});

	it('says so when the stored SVG cannot be drawn', async () => {
		const screen = await render(SafeSvgPreview, {
			svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Architecture',
			alt: 'Architecture preview'
		});
		await expect
			.element(screen.getByRole('status'))
			.toHaveTextContent('This preview could not be drawn.');
	});

	// A preview the page lays out before the image decodes, so the text under it never jumps.
	it('holds the box it is given before the image is drawn', () => {
		render(SafeSvgPreview, {
			svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 60"><text>Flow</text></svg>',
			alt: 'Flow preview',
			box: { width: 240, height: 60 }
		});
		const box = document.querySelector('img[alt="Flow preview"]')?.getBoundingClientRect();
		expect(box && { width: box.width, height: box.height }).toEqual({ width: 240, height: 60 });
	});
});
