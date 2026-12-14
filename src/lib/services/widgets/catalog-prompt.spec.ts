import { CatalogWidgetCandidateReader } from '$lib/infrastructure/widgets/candidate-reader';
import { WidgetCatalogService } from '$lib/services/widgets/catalog-prompt';
import { describe, expect, it } from 'vitest';
import { widgetCatalog, widgetRecordPickerExample } from '$lib/models/widgets';

describe('widget catalog prompt', () => {
	it('names the catalog version it describes', () => {
		expect(
			new WidgetCatalogService().describe(
				new CatalogWidgetCandidateReader().readCatalog(widgetCatalog)
			)
		).toContain(`version ${widgetCatalog.version}`);
	});

	// Agents built guides with one element per row and lost steps on the way; the example shows
	// the shape whole, records in the data and one table for a record's rows.
	it('shows a whole widget that picks one record at a time', () => {
		expect(
			new WidgetCatalogService().describe(
				new CatalogWidgetCandidateReader().readCatalog(widgetCatalog)
			)
		).toContain(JSON.stringify(widgetRecordPickerExample, null, 1));
	});
});
