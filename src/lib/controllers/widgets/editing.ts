import type { DateTime } from '$lib/models/workspace';
import { widgetCatalog } from '$lib/models/widgets';
import type {
	WidgetEditorReader,
	WidgetEditorPreview,
	Widget,
	WidgetChange,
	WidgetEdit,
	WidgetCatalog,
	WidgetDraft,
	WidgetCreation,
	WidgetEditResult,
	WidgetCandidateReader,
	WidgetCandidate,
	WidgetContent,
	WidgetLayout
} from '$lib/models/widgets';
import type { IWidgetEditingService, IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';
import type { IWidgetPatchService } from '$lib/services/widgets/patches';

export interface WidgetEditingController {
	/** The changes that give a widget a new name, its data's bound title included. */
	renameChanges(widget: Widget, title: string): readonly WidgetChange[];
	/** A template or other draft under a chosen name, its data's bound title included. */
	namedDraft(draft: WidgetDraft, title: string): WidgetDraft;
	validate(candidate: WidgetCandidate, catalog: WidgetCatalog): WidgetEditResult;
	/** The JSON editor's document read and applied to `widget`, or the problems that stop it. */
	previewText(widget: Widget, text: string, now: DateTime): WidgetEditorPreview;
	createWidget(
		draft: WidgetDraft,
		creation: WidgetCreation,
		catalog: WidgetCatalog
	): WidgetEditResult;
	applyWidgetChange(
		widget: Widget,
		change: WidgetChange,
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult;
	applyWidgetEdit(
		widget: Widget,
		edit: WidgetEdit,
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult;
	applyWidgetChanges(
		widget: Widget,
		changes: readonly WidgetChange[],
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult;
	preview(
		widget: Widget,
		next: WidgetContent,
		catalog: WidgetCatalog,
		now: DateTime
	): { readonly changes: readonly WidgetChange[]; readonly result: WidgetEditResult };
}

/** One synchronous write operation shared by previews, offline commands and server writes. */
export class WidgetEdits implements WidgetEditingController {
	constructor(
		private readonly patches: IWidgetPatchService,
		private readonly reader: WidgetCandidateReader,
		private readonly editing: IWidgetEditingService,
		private readonly editorReader: WidgetEditorReader,
		private readonly evaluation: IWidgetEvaluationService,
		private readonly inspection: IWidgetInspectionService
	) {}

	/**
	 * The rename and, when it would land, the data write that keeps the layout's title in step.
	 * Both are tried together here, before anything is staged: a data write the widget's checks
	 * would refuse (a stored layout the catalog no longer accepts, say) is left out, so the two
	 * halves never land apart and the rename never reports a failure it cannot fix.
	 */
	renameChanges(widget: Widget, title: string): readonly WidgetChange[] {
		const changes = this.patches.renameChanges(widget, title);
		if (changes.length < 2) return changes;
		const tried = this.applyWidgetChanges(widget, changes, widgetCatalog, widget.updatedAt);
		return tried.kind === 'applied' ? changes : changes.slice(0, 1);
	}

	namedDraft(draft: WidgetDraft, title: string): WidgetDraft {
		return this.patches.namedDraft(draft, title);
	}

	validate(candidate: WidgetCandidate, catalog: WidgetCatalog): WidgetEditResult {
		const read = this.reader.read(candidate, catalog);
		return read.kind === 'invalid' ? read : this.editing.decide(read.widget, read.issues);
	}

	createWidget(
		draft: WidgetDraft,
		creation: WidgetCreation,
		catalog: WidgetCatalog
	): WidgetEditResult {
		const widget = this.editing.create(draft, creation, catalog.version);
		return this.inspected(this.validate(widget, catalog));
	}

	/**
	 * Write-time inspection (ADR 0043). A create is refused for a structural fault, a choice on
	 * none of its options, or a key no row of a read-only table or chart holds. A layout write to
	 * a stored widget is refused only for such findings it introduces, judged against the stored
	 * layout on the same data, so a fault the write does not touch never blocks it and a value
	 * that is nothing right now never refuses anything. The sources' rows are not known here.
	 */
	private inspected(result: WidgetEditResult, stored?: Widget): WidgetEditResult {
		if (result.kind !== 'applied') return result;
		const { layout, data } = result.widget;
		const findings = (on: WidgetLayout) =>
			this.inspection.findings(
				on,
				this.evaluation.resolve(
					on,
					data,
					Object.fromEntries(Object.keys(on.sources ?? {}).map((name) => [name, []]))
				),
				'unknown'
			);
		const issues = stored
			? this.inspection.introduced(findings(stored.layout), findings(layout))
			: this.inspection.rejections(findings(layout));
		return issues.length > 0 ? { kind: 'invalid', issues } : result;
	}

	applyWidgetChange(
		widget: Widget,
		change: WidgetChange,
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult {
		if (change.kind === 'parts') {
			const data = this.patches.propose(
				widget,
				{ kind: 'data', patch: change.data },
				catalog.version,
				now
			);
			if (data.kind === 'invalid') return data;
			const read = this.reader.read(data.widget, catalog);
			if (read.kind === 'invalid') return read;
			// Preserve data-shape failure precedence. Semantic and catalog issues belong
			// to the completed pair: the new layout may repair an intermediate issue.
			return this.applyWidgetChange(
				read.widget,
				{ kind: 'layout', patch: change.layout },
				catalog,
				now
			);
		}
		const proposal = this.patches.propose(widget, change, catalog.version, now);
		if (proposal.kind === 'invalid') return proposal;
		// Renaming has never revalidated an unchanged stored layout or data.
		if (proposal.change === 'rename') return { kind: 'applied', widget: proposal.widget };
		const validated = this.validate(proposal.widget, catalog);
		return proposal.change === 'layout' ? this.inspected(validated, widget) : validated;
	}

	applyWidgetEdit(
		widget: Widget,
		edit: WidgetEdit,
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult {
		const stale = this.editing.revision(widget, edit);
		return stale ?? this.applyWidgetChange(widget, edit, catalog, now);
	}

	applyWidgetChanges(
		widget: Widget,
		changes: readonly WidgetChange[],
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult {
		let result: WidgetEditResult = { kind: 'applied', widget };
		for (const change of changes) {
			if (result.kind !== 'applied') return result;
			result = this.applyWidgetChange(result.widget, change, catalog, now);
		}
		return result;
	}

	preview(
		widget: Widget,
		next: WidgetContent,
		catalog: WidgetCatalog,
		now: DateTime
	): { readonly changes: readonly WidgetChange[]; readonly result: WidgetEditResult } {
		const changes = this.patches.changesBetween(widget, next);
		return { changes, result: this.applyWidgetChanges(widget, changes, catalog, now) };
	}
	previewText(widget: Widget, text: string, now: DateTime): WidgetEditorPreview {
		const read = this.editorReader.read(widget.title, text);
		if (read.kind === 'invalid') return read;
		const { changes, result } = this.preview(widget, read.content, widgetCatalog, now);
		if (result.kind === 'applied') return { kind: 'ready', changes, preview: result.widget };
		return {
			kind: 'invalid',
			issues:
				result.kind === 'invalid'
					? result.issues
					: [{ path: `/${result.part}`, message: 'The widget changed. Reopen the editor.' }]
		};
	}
}
