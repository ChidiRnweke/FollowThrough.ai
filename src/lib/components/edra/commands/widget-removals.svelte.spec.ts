import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NodeSelection } from '@tiptap/pm/state';
import { WidgetNodeBase } from './nodes';
import { WidgetRemovals, type WidgetRemoval } from './WidgetRemovals';

const WIDGET_ID = '00000000-0000-4000-8099-000000000001';

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const document = {
	type: 'doc',
	content: [
		paragraph('Before the 25th.'),
		{ type: 'widgetNode', attrs: { widgetId: WIDGET_ID } },
		paragraph('Receipts go in the shared folder.')
	]
};

/** An editor holding one widget embed between two paragraphs, recording every removal. */
const editorWithEmbed = () => {
	const removals: WidgetRemoval[] = [];
	const ended: WidgetRemoval[] = [];
	const editor = new Editor({
		element: window.document.createElement('div'),
		extensions: [
			StarterKit,
			WidgetNodeBase,
			WidgetRemovals.configure({
				onRemove: (removal) => void removals.push(removal),
				onEnd: (removal) => void ended.push(removal)
			})
		],
		content: document
	});
	return { editor, removals, ended };
};

/** How many embeds the note holds now. */
const embeds = (editor: Editor) =>
	(editor.getJSON().content ?? []).filter((node) => node.type === 'widgetNode').length;

/** Where the embed sits: after the first paragraph. */
const embedPosition = (editor: Editor) => editor.state.doc.child(0).nodeSize;

describe('Taking a widget embed out of a note', () => {
	it('reports the removal of the widget it named', () => {
		const { editor, removals } = editorWithEmbed();
		editor.chain().setNodeSelection(embedPosition(editor)).deleteSelection().run();
		expect(removals.map((removal) => removal.widgetId)).toEqual([WIDGET_ID]);
	});

	it('puts the embed back where it was, even after the text around it changed', () => {
		const { editor, removals } = editorWithEmbed();
		editor.chain().setNodeSelection(embedPosition(editor)).deleteSelection().run();
		editor.chain().insertContentAt(1, 'Note: ').run();
		const restored = removals[0]?.restore();
		expect({ restored, order: editor.getJSON().content?.map((node) => node.type) }).toEqual({
			restored: { kind: 'restored' },
			order: ['paragraph', 'widgetNode', 'paragraph']
		});
	});

	it('does not report an embed moved within the note', () => {
		const { editor, removals } = editorWithEmbed();
		const from = embedPosition(editor);
		const node = editor.state.doc.nodeAt(from)!;
		const tr = editor.state.tr.delete(from, from + node.nodeSize);
		tr.insert(tr.doc.content.size, node);
		tr.setSelection(NodeSelection.create(tr.doc, tr.doc.content.size - node.nodeSize));
		editor.view.dispatch(tr);
		expect(removals).toEqual([]);
	});

	it('ends the removal when the history brings the embed back, so Undo cannot add a second one', () => {
		const { editor, removals, ended } = editorWithEmbed();
		editor.chain().setNodeSelection(embedPosition(editor)).deleteSelection().run();
		editor.commands.undo();
		const restored = removals[0]?.restore();
		expect({ embeds: embeds(editor), ended: ended.length, restored: restored?.kind }).toEqual({
			embeds: 1,
			ended: 1,
			restored: 'failure'
		});
	});

	it('treats a cut and a paste of the same embed as a move', () => {
		const { editor, removals, ended } = editorWithEmbed();
		const from = embedPosition(editor);
		const node = editor.state.doc.nodeAt(from)!;
		editor.view.dispatch(
			editor.state.tr.delete(from, from + node.nodeSize).setMeta('uiEvent', 'cut')
		);
		editor.view.dispatch(
			editor.state.tr.insert(editor.state.doc.content.size, node).setMeta('uiEvent', 'paste')
		);
		removals[0]?.restore();
		expect({ embeds: embeds(editor), ended: ended.length }).toEqual({ embeds: 1, ended: 1 });
	});

	it('does not report an undo or a redo as a removal', () => {
		const { editor, removals } = editorWithEmbed();
		editor.commands.setTextSelection(editor.state.doc.content.size - 1);
		editor.commands.setWidget('00000000-0000-4000-8099-000000000002');
		editor.commands.undo();
		editor.commands.redo();
		editor.commands.undo();
		expect(removals).toEqual([]);
	});

	it('says the embed cannot come back once the note is closed', () => {
		const { editor, removals } = editorWithEmbed();
		editor.chain().setNodeSelection(embedPosition(editor)).deleteSelection().run();
		editor.destroy();
		expect(removals[0]?.restore().kind).toBe('failure');
	});

	it('forgets removals when the whole document is replaced from elsewhere', () => {
		const { editor, removals, ended } = editorWithEmbed();
		editor.chain().setNodeSelection(embedPosition(editor)).deleteSelection().run();
		editor.commands.setContent(document);
		editor.commands.forgetWidgetRemovals();
		const restored = removals[0]?.restore();
		expect({ embeds: embeds(editor), ended: ended.length, restored: restored?.kind }).toEqual({
			embeds: 1,
			ended: 1,
			restored: 'failure'
		});
	});

	it('keeps the removal of one of two embeds of a widget open while the other stays', () => {
		const { editor, removals, ended } = editorWithEmbed();
		editor.commands.insertContentAt(editor.state.doc.content.size, {
			type: 'widgetNode',
			attrs: { widgetId: WIDGET_ID }
		});
		editor.chain().setNodeSelection(embedPosition(editor)).deleteSelection().run();
		editor.chain().insertContentAt(1, 'Note: ').run();
		expect({ removals: removals.length, ended: ended.length, embeds: embeds(editor) }).toEqual({
			removals: 1,
			ended: 0,
			embeds: 1
		});
	});

	it('restores each of two embeds of one widget removed together, one Undo each', () => {
		const { editor, removals } = editorWithEmbed();
		editor.commands.insertContentAt(editor.state.doc.content.size, {
			type: 'widgetNode',
			attrs: { widgetId: WIDGET_ID }
		});
		const embedded = editor.getJSON();
		editor.commands.setContent({
			...embedded,
			content: (embedded.content ?? []).filter((node) => node.type !== 'widgetNode')
		});
		const restored = removals.map((removal) => removal.restore().kind);
		expect({ restored, embeds: embeds(editor) }).toEqual({
			restored: ['restored', 'restored'],
			embeds: 2
		});
	});
});
