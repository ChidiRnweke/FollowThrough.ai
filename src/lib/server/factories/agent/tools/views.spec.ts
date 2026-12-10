import { describe, expect, it } from 'vitest';
import { notePreviewResult } from './views';
import { testNoteId } from '$lib/testing/workspace/fixtures/domain-builders';
import { testWidgetId } from '$lib/testing/widgets/fixtures/widgets';

/**
 * `preview_note` reports each widget a note embeds. It writes nothing, so a widget whose report
 * cannot be read is described as it is, without the create tool's warning not to make it again.
 */
describe('a note preview with a widget whose report could not be read', () => {
	it('says what could not be read, and nothing of creating the widget again', () => {
		const { report } = notePreviewResult({
			noteId: testNoteId(),
			title: 'Support',
			entries: [
				{
					kind: 'widget',
					widgetId: testWidgetId(),
					outcome: {
						kind: 'resolved',
						title: 'Todos',
						report: { kind: 'failure', reason: 'The todo store did not answer' }
					}
				}
			]
		});
		expect(report.embeds).toEqual([
			{
				kind: 'widget',
				widgetId: testWidgetId(),
				status: 'shown_with_problems',
				title: 'Todos',
				report: 'What this widget shows could not be read: The todo store did not answer.'
			}
		]);
	});
});
