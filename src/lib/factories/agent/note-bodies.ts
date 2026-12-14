import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import { BrowserNewNoteBodies } from '$lib/client/notes/new-note-bodies';
import type { NewNoteBodies } from '$lib/models/note-markdown';

/** A chat approval's reader of new-note bodies: the server's codec, faults reported. */
export const newNoteBodies: NewNoteBodies = new BrowserNewNoteBodies(new NoteMarkdownCodec());
