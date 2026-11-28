import { describe, expect, it } from 'vitest';
import { importedNotesFixture } from '$lib/testing/notes/fixtures/import';
import { testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';

describe('creating a note with its first body', () => {
	it('stores and indexes the body given at creation, so no second write is needed', async () => {
		const { controller, records, consequences } = importedNotesFixture();
		const { note } = await controller.create({
			projectId: testProjectId(),
			title: 'Gateway design',
			markdown: '# Gateway\n\nRoutes every model call.'
		});
		expect({
			text: records.notes.find((stored) => stored.id === note.id)?.plainText,
			returned: note.plainText,
			indexed: consequences.indexedNoteIds.includes(note.id)
		}).toEqual({
			text: 'Gateway\n\nRoutes every model call.',
			returned: 'Gateway\n\nRoutes every model call.',
			indexed: true
		});
	});

	it('leaves no empty note behind when its body cannot be saved', async () => {
		const { controller, records } = importedNotesFixture();
		records.saveFailures.add('Gateway design');
		const created = controller.create({
			projectId: testProjectId(),
			title: 'Gateway design',
			markdown: '# Gateway'
		});
		await expect(created).rejects.toThrow('Note body could not be stored');
		expect(records.notes.map((note) => note.title)).toEqual([]);
	});

	it('leaves a note created without a body empty at its first revision', async () => {
		const { controller } = importedNotesFixture();
		const { note } = await controller.create({ projectId: testProjectId(), title: 'Blank' });
		expect({ text: note.plainText, revision: note.currentRevision }).toEqual({
			text: '',
			revision: 1
		});
	});
});
