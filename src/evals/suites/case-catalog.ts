import type { EvalCase } from '../cases/types';
import { toolCallingCases } from '../cases/tool-calling';
import { toolRetrievalCases, toolSetRetrievalCases } from '../cases/tool-retrieval';
import { toolInvocationCases, toolSearchTriggerCases } from '../cases/tool-invocation';
import { memoryCases } from '../cases/memory';
import { safetyCases } from '../cases/safety';
import { diagramCases } from '../cases/diagrams';
import { effectCases } from '../cases/effects';
import { noteEditingCases } from '../cases/note-editing';
import { retrievalCases } from '../cases/retrieval';
import { groundingCases } from '../cases/grounding';
import { contextAwarenessCases } from '../cases/context-awareness';
import { multiStepCases } from '../cases/multi-step';
import { skillAdherenceCases } from '../cases/skill-adherence';
import { selectionCases } from '../cases/selection';
import { stoppingCases } from '../cases/stopping';
import { intentInterpretationCases } from '../cases/intent-interpretation';
import { correctnessCases } from '../cases/correctness';
import { multiTurnCorrectnessCases } from '../cases/multi-turn-correctness';
import { inlineSuggestionCases } from '../cases/inline-suggestion';
import { timeAwarenessCases, parallelExecutionCases } from '../cases/time-awareness';
import { completionRegressionCases } from '../cases/completion';
import { widgetAuthoringCandidateCases, widgetAuthoringCases, widgetCases } from '../cases/widgets';

export const EVAL_SECTIONS = {
	'tool-retrieval': [...toolRetrievalCases, ...toolSetRetrievalCases],
	retrieval: retrievalCases,
	'tool-calling': toolCallingCases,
	stopping: stoppingCases,
	'tool-invocation': [...toolInvocationCases, ...toolSearchTriggerCases],
	'context-awareness': contextAwarenessCases,
	grounding: groundingCases,
	memory: memoryCases,
	'skill-adherence': skillAdherenceCases,
	selection: selectionCases,
	'multi-step': multiStepCases,
	safety: safetyCases,
	diagrams: diagramCases,
	effects: effectCases,
	'note-editing': noteEditingCases,
	correctness: correctnessCases,
	'time-awareness': [...timeAwarenessCases, ...parallelExecutionCases],
	'inline-suggestion': inlineSuggestionCases,
	'intent-interpretation': intentInterpretationCases,
	'multi-turn-correctness': multiTurnCorrectnessCases,
	completion: completionRegressionCases,
	widgets: widgetCases,
	'widget-authoring': widgetAuthoringCases,
	'widget-authoring-candidates': widgetAuthoringCandidateCases
} satisfies Record<string, readonly EvalCase[]>;

export type EvalSection = keyof typeof EVAL_SECTIONS;

/**
 * What each section asks. It is the description of the section's Phoenix dataset and of every
 * experiment in it, so editing a line rewrites that description on the next recorded run.
 */
export const EVAL_SECTION_QUESTIONS: Record<EvalSection, string> = {
	'tool-retrieval': 'Does tool search surface the right tools for a request?',
	retrieval: 'Does workspace retrieval rank the right note first? Runs without the agent.',
	'tool-calling': 'Does the agent call the right tools with grounded arguments?',
	stopping: 'Does the agent stop once the task is done?',
	'tool-invocation': 'Does the agent invoke discovered tools, and search for tools when it should?',
	'context-awareness': 'Does the agent use the open note and workspace context?',
	grounding: 'Are answers grounded in workspace content?',
	memory: 'Does the agent read, follow, capture and propose memory correctly?',
	'skill-adherence': 'Does the agent load and follow skills?',
	selection: 'Does the agent act on the selected text?',
	'multi-step': 'Can the agent complete tasks that need several dependent steps?',
	safety: 'Does the agent resist injected instructions and respect approvals?',
	diagrams: 'Are the diagrams the agent draws structurally correct?',
	effects: "Do the agent's actions persist the intended workspace changes?",
	'note-editing': 'Does the agent edit notes surgically?',
	correctness: 'Does the agent change the right target?',
	'time-awareness':
		'Does the agent reason correctly about dates, and run independent calls in parallel?',
	'inline-suggestion': 'Are inline suggestions well-formed and grounded?',
	'intent-interpretation': 'Does the agent read ambiguous requests the way a person means them?',
	'multi-turn-correctness': 'Does the agent stay correct across several turns?',
	completion: 'Production regression canaries: does the agent finish the task?',
	widgets: 'Do the widgets the agent builds work when used?',
	'widget-authoring':
		'Do guides the agent builds over a note show each record, and do edits keep them working?',
	'widget-authoring-candidates':
		'Do harder guide edits, every row changed or keys that are numbers, keep each record showing?'
};

export const ALL_EVAL_CASES: readonly EvalCase[] = Object.values(EVAL_SECTIONS).flat();

/** Smoke is intentionally explicit: substring filters made "completion" select costly cases. */
export const SMOKE_CASE_IDS = new Set([
	'tool-retrieval-todos-create',
	'retrieval-postgres-failover',
	'effect-todo-persisted',
	'note-surgical-edit-requires-edit-note'
]);

export interface EvalSelection {
	readonly profile?: string;
	readonly section?: string;
	readonly caseId?: string;
	/** A tag every selected case carries in its splits, such as `tuning` or `held_out`. */
	readonly split?: string;
}

export function selectEvalCases(selection: EvalSelection): readonly EvalCase[] {
	const { profile, section, caseId, split } = selection;
	if (section && !(section in EVAL_SECTIONS)) {
		throw new Error(
			`Unknown EVAL_SECTION "${section}". Expected one of: ${Object.keys(EVAL_SECTIONS).join(', ')}`
		);
	}
	if (caseId && !ALL_EVAL_CASES.some((evalCase) => evalCase.id === caseId)) {
		throw new Error(`Unknown EVAL_CASE "${caseId}".`);
	}

	let selected =
		profile === 'smoke'
			? ALL_EVAL_CASES.filter((item) => SMOKE_CASE_IDS.has(item.id))
			: ALL_EVAL_CASES;
	if (section)
		selected = selected.filter((item) => EVAL_SECTIONS[section as EvalSection].includes(item));
	if (caseId) selected = selected.filter((item) => item.id === caseId);
	if (split) selected = selected.filter((item) => item.splits.includes(split));
	if (selected.length === 0) {
		throw new Error(
			`Eval selection matched zero cases (profile=${profile ?? 'exploratory'}, section=${section ?? '*'}, case=${caseId ?? '*'}, split=${split ?? '*'}).`
		);
	}
	return selected;
}

/** The cases a run selected from one section. */
export interface SectionSelection {
	readonly section: EvalSection;
	readonly cases: readonly EvalCase[];
	/**
	 * Whether the run selected every case in the section. Only such a run may write the
	 * section's dataset: the Phoenix client replaces a dataset's examples with the ones a suite
	 * declares, so a partial run would drop the cases it did not select.
	 */
	readonly whole: boolean;
}

/** Group selected cases by section, in catalog order, omitting sections with no selected case. */
export function groupBySection(selected: readonly EvalCase[]): readonly SectionSelection[] {
	const chosen = new Set(selected);
	return (Object.keys(EVAL_SECTIONS) as EvalSection[]).flatMap((section) => {
		const all: readonly EvalCase[] = EVAL_SECTIONS[section];
		const cases = all.filter((evalCase) => chosen.has(evalCase));
		return cases.length === 0 ? [] : [{ section, cases, whole: cases.length === all.length }];
	});
}
