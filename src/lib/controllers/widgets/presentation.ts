import {
	WIDGET_PROBLEM_TYPE,
	type JsonPatch,
	type WidgetData,
	type WidgetFinding,
	type WidgetLayout,
	type WidgetSourceRows,
	type WidgetSourcesKnown,
	type WidgetState
} from '$lib/models/widgets';
import type { IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetPatchService } from '$lib/services/widgets/patches';
import type { IWidgetActionService } from '$lib/services/widgets/actions';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';

/**
 * Faults that leave a part blank, which it states in place. A choice on none of its options
 * stays a choice a person can set, and a column no row holds stays beside the columns that show.
 */
const IN_PLACE: ReadonlySet<WidgetFinding['kind']> = new Set([
	'unresolved',
	'member-syntax',
	'unclosed-template'
]);

export interface WidgetPresentationController {
	render(layout: WidgetLayout, data: WidgetData, sources: WidgetSourceRows): WidgetState;
	/**
	 * The layout the renderer is given: its actions read what the layout means, and each part
	 * whose reads find nothing on `state` is put in place as a problem that says so.
	 */
	spec(layout: WidgetLayout, state: WidgetState, sources: WidgetSourcesKnown): WidgetLayout;
	changes(before: WidgetData, after: WidgetData): JsonPatch;
}

export class WidgetPresentation implements WidgetPresentationController {
	constructor(
		private readonly evaluation: IWidgetEvaluationService,
		private readonly patches: IWidgetPatchService,
		private readonly actions: IWidgetActionService,
		private readonly inspection: IWidgetInspectionService
	) {}
	spec(layout: WidgetLayout, state: WidgetState, sources: WidgetSourcesKnown): WidgetLayout {
		const rendered = this.actions.rendered(layout);
		const reasons = new Map<string, string[]>();
		for (const finding of this.inspection.findings(layout, state, sources))
			if (IN_PLACE.has(finding.kind) && 'element' in finding)
				reasons.set(finding.element, [
					...(reasons.get(finding.element) ?? []),
					this.inspection.describe(finding)
				]);
		if (reasons.size === 0) return rendered;
		return {
			...rendered,
			elements: Object.fromEntries(
				Object.entries(rendered.elements).map(([key, element]) => {
					const said = reasons.get(key);
					return [
						key,
						said
							? {
									type: WIDGET_PROBLEM_TYPE,
									props: { title: 'This part of the widget shows nothing.', reasons: said },
									children: []
								}
							: element
					];
				})
			)
		};
	}
	render(layout: WidgetLayout, data: WidgetData, sources: WidgetSourceRows): WidgetState {
		return this.evaluation.resolve(layout, data, sources);
	}
	changes(before: WidgetData, after: WidgetData): JsonPatch {
		return this.patches.diffData(before, after);
	}
}
