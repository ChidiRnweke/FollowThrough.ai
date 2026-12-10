import { describe, expect, it } from 'vitest';
import { widgetCatalog } from '$lib/models/widgets';
import { widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { topicGuideData, topicGuideLayout } from '$lib/testing/widgets/fixtures/topic-guide';
import { CatalogWidgetCandidateReader } from './candidate-reader';

const reader = new CatalogWidgetCandidateReader();

describe('Widget candidate reader', () => {
	it('accepts a guide built from callouts, numbered steps, captions and option checkboxes', () => {
		const guide = widgetBuilder({ layout: topicGuideLayout, data: topicGuideData('request') });

		const read = reader.read(guide, widgetCatalog);

		expect({ kind: read.kind, issues: read.issues }).toEqual({ kind: 'read', issues: [] });
	});

	it('refuses a step without a title', () => {
		const steps = widgetBuilder({
			layout: {
				root: 'steps',
				elements: { steps: { type: 'Steps', props: { items: [{ text: 'Go' }] }, children: [] } }
			},
			data: {}
		});

		const paths = reader.read(steps, widgetCatalog).issues.map((issue) => issue.path);

		expect(paths).toEqual(['/layout/elements/steps/props/items']);
	});
});
