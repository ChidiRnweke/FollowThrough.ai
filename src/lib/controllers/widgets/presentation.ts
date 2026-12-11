import {
	WIDGET_PROBLEM_TYPE,
	type JsonPatch,
	type WidgetData,
	type WidgetDataChange,
	type WidgetIssue,
	type WidgetLayout,
	type WidgetProposalAction,
	type WidgetValueChange,
	type WidgetSourceRows,
	type WidgetSourcesKnown,
	type WidgetState
} from '$lib/models/widgets';
import type { IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetPatchService } from '$lib/services/widgets/patches';
import type { IWidgetActionService } from '$lib/services/widgets/actions';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';
import type { IWidgetDescriptionService } from '$lib/services/widgets/descriptions';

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
	/** What a layout places, in words: "4 inputs, 2 figures, a chart and a table". */
	summarizeContents(layout: WidgetLayout): string;
	/** Each value a data change moves, named by the control or column that shows it. */
	valueChanges(
		layout: WidgetLayout,
		before: WidgetData,
		after: WidgetData
	): readonly WidgetDataChange[];
	/** What a layout change adds, removes or changes, part by part. */
	layoutChanges(before: WidgetLayout, after: WidgetLayout): readonly WidgetValueChange[];
	/** One sentence saying why the widget check refused a proposal. */
	refusalReason(issues: readonly WidgetIssue[], action: WidgetProposalAction): string;
	/**
	 * What the inspection notices on a widget's own data that does not refuse it (a blank
	 * heading, a table with no rows), one sentence each. The sources' rows are not known here, so
	 * nothing that reads them is reported.
	 */
	noticed(layout: WidgetLayout, data: WidgetData): readonly string[];
}

export class WidgetPresentation implements WidgetPresentationController {
	constructor(
		private readonly evaluation: IWidgetEvaluationService,
		private readonly patches: IWidgetPatchService,
		private readonly actions: IWidgetActionService,
		private readonly inspection: IWidgetInspectionService,
		private readonly descriptions: IWidgetDescriptionService
	) {}
	view(
		layout: WidgetLayout,
		state: WidgetState,
		sources: WidgetSourcesKnown
	): WidgetPresentationView {
		const inPlace = new Map<string, string[]>();
		const problems: string[] = [];
		/** Each part that closes a loop, by the part whose children it is listed in. */
		const looping = new Map<string, Set<string>>();
		for (const { finding, says, placement } of this.inspection.stated(layout, state, sources)) {
			if (finding.kind === 'cycle') {
				const holder = finding.loop.at(-2) ?? finding.element;
				looping.set(holder, (looping.get(holder) ?? new Set()).add(finding.element));
			}
			if (placement === 'listed' || !('element' in finding)) problems.push(says);
			else inPlace.set(finding.element, [...(inPlace.get(finding.element) ?? []), says]);
		}
		// A stored layout can still hold a loop (new writes refuse one). The renderer walks
		// children without a guard and would recurse until the stack runs out, so the child that
		// closes the loop is dropped here; the loop stays listed under the widget.
		const unlooped: WidgetLayout =
			looping.size === 0
				? layout
				: {
						...layout,
						elements: Object.fromEntries(
							Object.entries(layout.elements).map(([key, element]) => {
								const closing = looping.get(key);
								return [
									key,
									closing
										? {
												...element,
												children: element.children.filter((child) => !closing.has(child))
											}
										: element
								];
							})
						)
					};
		const rendered = this.actions.rendered(unlooped);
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
	noticed(layout: WidgetLayout, data: WidgetData): readonly string[] {
		const state = this.evaluation.resolve(
			layout,
			data,
			Object.fromEntries(Object.keys(layout.sources ?? {}).map((name) => [name, []]))
		);
		return this.inspection
			.findings(layout, state, 'unknown')
			.map((finding) => this.inspection.describe(finding));
	}
	changes(before: WidgetData, after: WidgetData): JsonPatch {
		return this.patches.diffData(before, after);
	}
	summarizeContents(layout: WidgetLayout): string {
		return this.descriptions.summarizeContents(layout);
	}
	valueChanges(
		layout: WidgetLayout,
		before: WidgetData,
		after: WidgetData
	): readonly WidgetDataChange[] {
		return this.descriptions.valueChanges(layout, before, after);
	}
	layoutChanges(before: WidgetLayout, after: WidgetLayout): readonly WidgetValueChange[] {
		return this.descriptions.layoutChanges(before, after);
	}
	refusalReason(issues: readonly WidgetIssue[], action: WidgetProposalAction): string {
		return this.descriptions.refusalReason(issues, action);
	}
}
