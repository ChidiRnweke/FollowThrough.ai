import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import '../../../routes/layout.css';
import { Mermaid } from '$lib/components/edra/commands/BuiltinExtensions';
import MermaidNodeView from './mermaid-node.svelte';

let editor: Editor | undefined;

/** A note holding one Mermaid diagram, open in its edit mode, in a window `width` pixels wide. */
const editSource = async (width: number) => {
	await page.viewport(width, 900);
	const element = document.createElement('div');
	document.body.append(element);
	editor = new Editor({
		element,
		extensions: [StarterKit, Mermaid(MermaidNodeView)],
		content: {
			type: 'doc',
			content: [{ type: 'mermaid', content: [{ type: 'text', text: 'flowchart LR; A-->B' }] }]
		}
	});
	await userEvent.click(page.getByRole('button', { name: 'Edit diagram' }));
	const source = page.getByRole('textbox', { name: 'Mermaid source' });
	await expect.element(source).toBeVisible();
	return getComputedStyle(source.element());
};

afterEach(() => {
	editor?.destroy();
	document.body.replaceChildren();
});

describe('Mermaid source editor', () => {
	// Below 16px, iOS Safari zooms the page when a field takes focus.
	it('keeps the source at 16px on a phone, so focusing it does not zoom the page', async () => {
		expect((await editSource(390)).fontSize).toBe('16px');
	});

	it('sets the source at the 13px label size, in the foreground ink, on a wide screen', async () => {
		const style = await editSource(1280);

		expect([style.fontSize, style.color]).toEqual(['13px', 'oklch(0.153 0.006 107.1)']);
	});
});
