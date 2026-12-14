import type { Note } from '$lib/models/notes';
export interface NoteMarkdownReader {
	read(markdown: string): Pick<Note, 'document' | 'plainText'>;
}
export interface NoteMarkdownWriter {
	write(document: Note['document']): string;
}
export interface NoteMarkdown extends NoteMarkdownReader, NoteMarkdownWriter {}

/**
 * How an approval card reads a proposed new note's body, and where it reports a read that
 * failed for a reason other than this device's limits: a bug in the reader, which an operator
 * has to hear about although the person can still approve.
 */
export interface NewNoteBodies extends NoteMarkdownReader {
	reportFailure(error: Error): void;
}
