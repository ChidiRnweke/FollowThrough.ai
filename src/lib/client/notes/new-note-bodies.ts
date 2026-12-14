import { describeClientError, reportClientError } from '$lib/client/observability/report-error';
import type { NewNoteBodies, NoteMarkdownReader } from '$lib/models/note-markdown';

/**
 * How a chat approval reads a proposed new note in the browser: with the reader the server
 * uses, and a read that failed by a fault reported to the collector as any other browser error
 * is, so it reaches an operator although the person can still approve.
 */
export class BrowserNewNoteBodies implements NewNoteBodies {
	constructor(private readonly reader: NoteMarkdownReader) {}

	read(markdown: string): ReturnType<NoteMarkdownReader['read']> {
		return this.reader.read(markdown);
	}

	reportFailure(error: Error): void {
		const described = describeClientError(error);
		console.error(`[client] approval preview: ${described}`);
		reportClientError({
			message: `Approval preview: ${described}`,
			stack: error.stack,
			pathname: location.pathname
		});
	}
}
