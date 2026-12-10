import {
	WIDGET_PROBLEM_TYPE,
	type JsonPatch,
	type WidgetData,
	type WidgetLayout,
	type WidgetSourceRows,
	type WidgetSourcesKnown,
	type WidgetState
} from '$lib/models/widgets';
import type { IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetPatchService } from '$lib/services/widgets/patches';
import type { IWidgetActionService } from '$lib/services/widgets/actions';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';

/** What the renderer is given, and the faults the widget states once under itself. */
export interface WidgetPresentationView {
	readonly layout: WidgetLayout;
	readonly problems: readonly string[];
}

export interface WidgetPresentationController {
	render(layout: WidgetLayout, data: WidgetData, sources: WidgetSourceRows): WidgetState;
	/**
	 * What the renderer is given (ADR 0043): the layout, whose actions read what the layout
	 * means, with a structural fault stated in place of a plain leaf, and every other structural
	 * fault listed once. A value that is nothing on `state` changes nothing here.
	 */
	view(
		layout: WidgetLayout,
		state: WidgetState,
		sources: WidgetSourcesKnown
	): WidgetPresentationView;
	changes(before: WidgetData, after: WidgetData): JsonPatch;
}

export class WidgetPresentation implements WidgetPresentationController {
	constructor(
		private readonly evaluation: IWidgetEvaluationService,
		private readonly patches: IWidgetPatchService,
		private readonly actions: IWidgetActionService,
		private readonly inspection: IWidgetInspectionService
	) {}
	view(
		layout: WidgetLayout,
		state: WidgetState,
		sources: WidgetSourcesKnown
	): WidgetPresentationView {
		const rendered = this.actions.rendered(layout);
		const inPlace = new Map<string, string[]>();
		const problems: string[] = [];
		for (const finding of this.inspection.findings(layout, state, sources)) {
			const placement = this.inspection.placement(layout, finding);
			if (placement === 'none' || !('element' in finding)) continue;
			const said = this.inspection.describe(finding);
			if (placement === 'listed') problems.push(said);
			else inPlace.set(finding.element, [...(inPlace.get(finding.element) ?? []), said]);
		}
		return {
			problems,
			layout:
				inPlace.size === 0
					? rendered
					: {
							...rendered,
							elements: Object.fromEntries(
								Object.entries(rendered.elements).map(([key, element]) => {
									const said = inPlace.get(key);
									return [
										key,
										said
											? {
													...element,
													type: WIDGET_PROBLEM_TYPE,
													props: { title: 'This part of the widget shows nothing.', reasons: said }
												}
											: element
									];
								})
							)
						}
		};
	}
	render(layout: WidgetLayout, data: WidgetData, sources: WidgetSourceRows): WidgetState {
		return this.evaluation.resolve(layout, data, sources);
	}
	changes(before: WidgetData, after: WidgetData): JsonPatch {
		return this.patches.diffData(before, after);
	}
}
