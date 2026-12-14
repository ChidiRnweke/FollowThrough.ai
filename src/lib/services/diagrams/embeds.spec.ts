import { describe, expect, it } from 'vitest';
import { DrawioEmbedRuleService } from './embeds';
import {
	drawioDiagramBuilder,
	madeInStudio,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';

const rules = new DrawioEmbedRuleService();

/** The preview an embed of a diagram with this stored SVG shows. */
const previewOf = (renderedSvg: string | undefined) => {
	const embed = rules.resolve(
		testProjectId(),
		drawioDiagramBuilder(madeInStudio, {
			renderedSvg,
			...(renderedSvg ? {} : { publishedRevision: 0, publishedAt: undefined })
		})
	);
	return embed.kind === 'resolved' ? embed.preview : embed;
};

/**
 * A resolved embed carries its stored preview with the size the SVG states, so every reader can
 * hold the drawing's shape before the image decodes without reading the SVG itself.
 */
describe("A resolved draw.io embed's preview", () => {
	it('takes its size from the viewBox draw.io writes', () => {
		const svg =
			'<svg xmlns="http://www.w3.org/2000/svg" width="600px" height="156px" viewBox="-8 -8 600 156"></svg>';
		expect(previewOf(svg)).toEqual({
			kind: 'stored',
			svg,
			size: { kind: 'sized', width: 600, height: 156 }
		});
	});

	it('takes its size from a width and height in pixels when there is no viewBox', () => {
		const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80px"></svg>';
		expect(previewOf(svg)).toEqual({
			kind: 'stored',
			svg,
			size: { kind: 'sized', width: 320, height: 80 }
		});
	});

	it('says it has no size when the SVG states none', () => {
		const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100%"><text>Flow</text></svg>';
		expect(previewOf(svg)).toEqual({ kind: 'stored', svg, size: { kind: 'unsized' } });
	});

	it('says a diagram never published has no preview', () => {
		expect(previewOf(undefined)).toEqual({ kind: 'unpublished' });
	});

	// A number too large for a double reads as Infinity, which no box can hold.
	it('says it has no size when the viewBox is not a finite, positive size', () => {
		const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1e400 100"></svg>';
		expect(previewOf(svg)).toEqual({ kind: 'stored', svg, size: { kind: 'unsized' } });
	});

	// The root was matched with a pattern that rescanned the text from every "<svg": 80 KB of
	// them took 543 ms and 2 MB did not finish. Read once, it is linear.
	it('reads a preview with many unclosed "<svg" without rescanning it', () => {
		const svg = '<svg'.repeat(100_000);
		expect(previewOf(svg)).toEqual({ kind: 'stored', svg, size: { kind: 'unsized' } });
	}, 1_000);
});
