import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import type { NewNoteBodies, NoteMarkdownReader } from '$lib/models/note-markdown';

const codec = new NoteMarkdownCodec();

/**
 * The approval card's reader of new-note bodies: the real codec unless a spec gives another
 * reader, and every reported failure recorded, so a spec can see what reached an operator.
 */
export const recordingNoteBodies = (
	read: NoteMarkdownReader['read'] = (markdown) => codec.read(markdown)
): { readonly bodies: NewNoteBodies; readonly reported: readonly Error[] } => {
	const reported: Error[] = [];
	return { bodies: { read, reportFailure: (error) => void reported.push(error) }, reported };
};
