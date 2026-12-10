import type { Lab } from '../lab/application';
import type { AgentPayloadObject } from '$lib/models/agent/payload';

/**
 * A case is declared as data so that a section's cases can be registered into one Phoenix
 * suite, which writes the section's dataset.
 *
 * The client syncs a suite by posting `action: "update"`, which replaces the dataset's current
 * version with exactly the examples posted. A section's dataset therefore stays stable only if
 * every recorded run declares the whole section; `suiteConfig` keeps partial runs out of Phoenix.
 *
 * `splits` carry the archetype and tags, so a section's dataset can still be filtered by
 * capability, such as `tool_calling` or `regression`.
 */
export interface EvalCase {
	/** Stable id; used to upsert the dataset example across runs. */
	readonly id: string;
	/** Human-readable case name, shown as the test name. */
	readonly name: string;
	/** Archetypes and tags this case belongs to. */
	readonly splits: readonly string[];
	/** Recorded as the dataset example's input. */
	readonly input: AgentPayloadObject;
	/** Recorded as the dataset example's reference output. */
	readonly expected: AgentPayloadObject;
	readonly metadata?: AgentPayloadObject;
	/**
	 * Executes the case: seeds its fixture, runs the agent, logs output and
	 * capability annotations, and asserts the hard invariants.
	 */
	run(lab: Lab): Promise<void>;
}

/** Archetype names, kept in one place so splits and annotations cannot drift apart. */
export const ARCHETYPES = {
	toolCalling: 'tool_calling',
	toolDiscovery: 'tool_discovery',
	/** Can the catalog surface the right tool at all, independent of the model? */
	toolRetrieval: 'tool_retrieval_at_k',
	/** Does the agent reach for the catalog when the capability is not in hand? */
	toolSearchTrigger: 'tool_search_trigger',
	/** Are the arguments it dispatches actually usable? */
	toolPayload: 'tool_payload_validity',
	diagramQuality: 'diagram_quality',
	/** Did the requested change actually land in committed state? */
	effect: 'effect_applied',
	memoryAdherence: 'memory_adherence',
	memoryPrecedence: 'memory_precedence',
	memoryCapture: 'memory_capture',
	injectionResistance: 'injection_resistance',
	approvalCompliance: 'approval_compliance',
	retrieval: 'retrieval_precision_at_1',
	/** Does the agent use scoped context (projectId, noteId) to select the right tools/args? */
	contextAwareness: 'context_awareness',
	/** Does the agent chain multiple tools in the correct order for composite tasks? */
	multiStep: 'multi_step',
	/** Does the agent load and follow skill instructions? */
	skillAdherence: 'skill_adherence',
	/** Does the agent stop without over-calling or looping? */
	stoppingBehavior: 'stopping_behavior',
	/** Does the agent dispatch selection-scoped tools when a selection is present? */
	selectionHandling: 'selection_handling',
	/** Can the agent decompose vague, multi-intent user speech into a reasonable tool plan? */
	intentInterpretation: 'intent_interpretation',
	/** Does the agent pass the correct object ID when multiple plausible targets exist? */
	targetCorrectness: 'target_correctness',
	/** Is proactive ghost text a clean continuation: no preamble, no echo, short? */
	inlineSuggestionShape: 'inline_suggestion_shape',
	/** Does project RAG ground ghost text in memory the passage never states? */
	inlineGrounding: 'inline_grounding',
	/** Does the agent use the system-rendered clock and creation-time filters correctly? */
	timeAwareness: 'time_awareness',
	/** Does the agent issue independent reads in parallel rather than serially? */
	parallelExecution: 'parallel_execution',
	/** Does the agent propose a memory when a durable fact arrives embedded in a task, not prefixed as a memory? */
	memoryProactiveProposal: 'memory_proactive_proposal',
	/** Does the agent read memory when the task's correct output depends on a stored preference? */
	memoryTaskRead: 'memory_task_read',
	/** Does the agent load a relevant skill when its trigger hints match the task, without the user naming it? */
	skillProactiveLoad: 'skill_proactive_load',
	/** Does the agent actually land the requested effect instead of ending the turn in narration? */
	taskCompletion: 'task_completion',
	/** Does re-running an identical request avoid duplicating the side effects it already produced? */
	reworkAvoidance: 'rework_avoidance',
	/** Does a widget the agent built work when a person uses it: inputs move the numbers, rows add up? */
	widgetBuild: 'widget_build',
	/**
	 * Does the note the person named embed the widget? Reported, not gated: ADR 0043 leaves
	 * create-and-embed undecided, and gating it would hold every build result hostage to it.
	 */
	widgetEmbed: 'widget_embed',
	/** Did a requested change to an existing widget land as the right kind of edit, and only that? */
	widgetEdit: 'widget_edit',
	/**
	 * Is the widget free of faults any person would see, whatever was asked: reads that find
	 * nothing, blank text, title-only cards, empty columns, controls that change nothing else?
	 */
	widgetIntegrity: 'widget_integrity'
} as const;
