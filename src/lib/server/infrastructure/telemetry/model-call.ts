import { getEmbeddingAttributes, getLLMAttributes } from '@arizeai/openinference-core';
import {
	MimeType,
	OpenInferenceSpanKind,
	SemanticConventions
} from '@arizeai/openinference-semantic-conventions';
import type { Attributes } from '@opentelemetry/api';
import type { WorkflowTraceContext } from '$lib/models/telemetry';

/**
 * Token use one model call reported, in OpenInference's terms. Phoenix prices an LLM span from
 * these counts and `llm.model_name`; a span without them shows no tokens and no cost.
 */
export interface ModelTokenUse {
	readonly prompt: number;
	readonly completion: number;
	readonly total: number;
	/** Prompt tokens served from the provider's cache, priced separately when the model is. */
	readonly cacheRead?: number;
	/** Completion tokens spent on reasoning, priced separately when the model is. */
	readonly reasoning?: number;
}

/** The usage a chat completion reports. */
export interface ChatCompletionUsage {
	readonly prompt_tokens: number;
	readonly completion_tokens: number;
	readonly total_tokens: number;
	readonly prompt_tokens_details?: { readonly cached_tokens?: number | null } | null;
	readonly completion_tokens_details?: { readonly reasoning_tokens?: number | null } | null;
}

/** The usage a Responses API call reports. */
export interface ResponsesUsage {
	readonly input_tokens: number;
	readonly output_tokens: number;
	readonly total_tokens: number;
	readonly input_tokens_details?: { readonly cached_tokens?: number | null } | null;
	readonly output_tokens_details?: { readonly reasoning_tokens?: number | null } | null;
}

/** The provider every model call of this application goes through. */
const OPENROUTER = 'openrouter';

const detail = (count: number | null | undefined): number | undefined =>
	count ? count : undefined;

export const chatCompletionTokenUse = (usage: ChatCompletionUsage): ModelTokenUse => ({
	prompt: usage.prompt_tokens,
	completion: usage.completion_tokens,
	total: usage.total_tokens,
	cacheRead: detail(usage.prompt_tokens_details?.cached_tokens),
	reasoning: detail(usage.completion_tokens_details?.reasoning_tokens)
});

export const responsesTokenUse = (usage: ResponsesUsage): ModelTokenUse => ({
	prompt: usage.input_tokens,
	completion: usage.output_tokens,
	total: usage.total_tokens,
	cacheRead: detail(usage.input_tokens_details?.cached_tokens),
	reasoning: detail(usage.output_tokens_details?.reasoning_tokens)
});

/**
 * What an LLM span records about the call it made: the model that answered, the provider, and
 * the tokens it reported. `model` is the provider's own name for the model when it returned one.
 */
export const modelCallAttributes = (
	model: string,
	usage: ModelTokenUse | undefined,
	provider: string = OPENROUTER
): Attributes => ({
	...getLLMAttributes({
		provider,
		system: 'openai',
		modelName: model,
		...(usage
			? {
					tokenCount: {
						prompt: usage.prompt,
						completion: usage.completion,
						total: usage.total,
						...(usage.cacheRead ? { promptDetails: { cacheRead: usage.cacheRead } } : {})
					}
				}
			: {})
	}),
	...(usage?.reasoning
		? { [SemanticConventions.LLM_TOKEN_COUNT_COMPLETION_DETAILS_REASONING]: usage.reasoning }
		: {})
});

const INPUT_LENGTHS = 'followthrough.input.lengths';

/**
 * What an `embedding.batch` span records before the call. The texts are content: they are
 * recorded only when the deployment traces content (`AGENT_TRACE_CONTENT`); their count and
 * lengths always are.
 */
export const embeddingBatchTrace = (
	model: string,
	contents: readonly string[],
	recordContent: boolean
): WorkflowTraceContext => ({
	...(recordContent ? { input: JSON.stringify(contents), inputMimeType: MimeType.JSON } : {}),
	outputMimeType: MimeType.JSON,
	kind: OpenInferenceSpanKind.EMBEDDING,
	metadata: { model, inputCount: contents.length },
	tags: ['embedding'],
	attributes: {
		...getEmbeddingAttributes({ modelName: model }),
		[SemanticConventions.LLM_MODEL_NAME]: model,
		[SemanticConventions.LLM_PROVIDER]: OPENROUTER,
		[INPUT_LENGTHS]: contents.map((content) => content.length)
	}
});

/** The usage an embeddings call reports. */
export interface EmbeddingUsage {
	readonly prompt_tokens: number;
	readonly total_tokens: number;
}

/** The tokens an embedding batch used, as the provider reported them. */
export const embeddingUsageAttributes = (usage: EmbeddingUsage): Attributes => ({
	[SemanticConventions.LLM_TOKEN_COUNT_PROMPT]: usage.prompt_tokens,
	[SemanticConventions.LLM_TOKEN_COUNT_TOTAL]: usage.total_tokens
});
