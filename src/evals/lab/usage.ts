import { getGlobalTraceProvider, setTraceProcessors, type TracingProcessor } from '@openai/agents';
import { z } from 'zod';

/**
 * Tokens and spend of the model calls a case made, read from what the provider reported.
 *
 * The agent's model calls are chat completions through the agents SDK, whose generation span
 * carries the response and its `usage` when tracing records content, as the lab's does
 * (`agentTraceContent`). The lab registers this meter as the SDK's only trace processor, so
 * nothing is sent to any tracing backend, and sums what each generation reported. The MCP host
 * calls the provider itself and adds its own usage. Prices are OpenRouter's public list, read once.
 */
export interface ModelUsage {
	readonly calls: number;
	readonly promptTokens: number;
	readonly completionTokens: number;
	readonly cachedPromptTokens: number;
	/** Tokens per model, so a run can be priced per model. */
	readonly byModel: Readonly<
		Record<string, { readonly prompt: number; readonly completion: number }>
	>;
}

export const NO_USAGE: ModelUsage = {
	calls: 0,
	promptTokens: 0,
	completionTokens: 0,
	cachedPromptTokens: 0,
	byModel: {}
};

const usageSchema = z.object({
	prompt_tokens: z.number(),
	completion_tokens: z.number(),
	prompt_tokens_details: z.object({ cached_tokens: z.number().nullish() }).nullish()
});

const generationSchema = z.object({
	type: z.literal('generation'),
	model: z.string().optional(),
	output: z.array(z.object({ usage: usageSchema.optional() }).passthrough()).optional()
});

/** What one call reported, in the units the meter sums. */
export interface CallUsage {
	readonly model: string;
	readonly prompt: number;
	readonly completion: number;
	readonly cached: number;
}

export const addUsage = (total: ModelUsage, call: CallUsage): ModelUsage => {
	const before = total.byModel[call.model] ?? { prompt: 0, completion: 0 };
	return {
		calls: total.calls + 1,
		promptTokens: total.promptTokens + call.prompt,
		completionTokens: total.completionTokens + call.completion,
		cachedPromptTokens: total.cachedPromptTokens + call.cached,
		byModel: {
			...total.byModel,
			[call.model]: {
				prompt: before.prompt + call.prompt,
				completion: before.completion + call.completion
			}
		}
	};
};

/** What `later` added to `earlier`: one case's share of the process's running total. */
export const usageSince = (earlier: ModelUsage, later: ModelUsage): ModelUsage => ({
	calls: later.calls - earlier.calls,
	promptTokens: later.promptTokens - earlier.promptTokens,
	completionTokens: later.completionTokens - earlier.completionTokens,
	cachedPromptTokens: later.cachedPromptTokens - earlier.cachedPromptTokens,
	byModel: Object.fromEntries(
		Object.entries(later.byModel).flatMap(([model, tokens]) => {
			const before = earlier.byModel[model] ?? { prompt: 0, completion: 0 };
			const prompt = tokens.prompt - before.prompt;
			const completion = tokens.completion - before.completion;
			return prompt === 0 && completion === 0 ? [] : [[model, { prompt, completion }]];
		})
	)
});

/** The process's running total of model usage, fed by the SDK's spans and the MCP host. */
export class UsageMeter implements TracingProcessor {
	private total: ModelUsage = NO_USAGE;

	/** A call the provider reported outside the agents SDK. */
	add(call: CallUsage): void {
		this.total = addUsage(this.total, call);
	}

	read(): ModelUsage {
		return this.total;
	}

	async onSpanEnd(span: { readonly spanData: object }): Promise<void> {
		const generation = generationSchema.safeParse(span.spanData);
		if (!generation.success) return;
		for (const response of generation.data.output ?? []) {
			if (!response.usage) continue;
			this.add({
				model: generation.data.model ?? 'unknown',
				prompt: response.usage.prompt_tokens,
				completion: response.usage.completion_tokens,
				cached: response.usage.prompt_tokens_details?.cached_tokens ?? 0
			});
		}
	}

	async onTraceStart(): Promise<void> {}
	async onTraceEnd(): Promise<void> {}
	async onSpanStart(): Promise<void> {}
	async shutdown(): Promise<void> {}
	async forceFlush(): Promise<void> {}
}

export const usageMeter = new UsageMeter();

/**
 * Meter the agents SDK in this process. The SDK turns tracing off under `NODE_ENV=test`, which
 * vitest sets, and its default processor would export to OpenAI's backend; the meter replaces it.
 */
export const meterAgentUsage = (): void => {
	getGlobalTraceProvider().setDisabled(false);
	setTraceProcessors([usageMeter]);
};

/** USD per token for each model OpenRouter lists, or why there is no price list. */
export type PriceList =
	| {
			readonly kind: 'prices';
			readonly prices: ReadonlyMap<
				string,
				{ readonly prompt: number; readonly completion: number }
			>;
	  }
	| { readonly kind: 'failure'; readonly reason: string };

const priceListSchema = z.object({
	data: z.array(
		z.object({
			id: z.string(),
			pricing: z.object({ prompt: z.string(), completion: z.string() })
		})
	)
});

/** OpenRouter's public model list: a read of prices, not a model call. */
export async function readPriceList(baseURL: string): Promise<PriceList> {
	try {
		const response = await fetch(`${baseURL}/models`);
		if (!response.ok)
			return { kind: 'failure', reason: `the model list answered ${response.status}` };
		const parsed = priceListSchema.safeParse(await response.json());
		if (!parsed.success) return { kind: 'failure', reason: 'the model list did not parse' };
		return {
			kind: 'prices',
			prices: new Map(
				parsed.data.data.map((model) => [
					model.id,
					{ prompt: Number(model.pricing.prompt), completion: Number(model.pricing.completion) }
				])
			)
		};
	} catch (error) {
		return { kind: 'failure', reason: error instanceof Error ? error.message : String(error) };
	}
}

/** What a case's usage cost, or why it cannot be priced. Cached tokens are priced as prompt. */
export type UsageCost =
	| { readonly kind: 'priced'; readonly usd: number }
	| { readonly kind: 'unpriced'; readonly reason: string };

export const costOf = (usage: ModelUsage, prices: PriceList): UsageCost => {
	if (prices.kind === 'failure') return { kind: 'unpriced', reason: prices.reason };
	let usd = 0;
	for (const [model, tokens] of Object.entries(usage.byModel)) {
		const price = prices.prices.get(model);
		if (!price) return { kind: 'unpriced', reason: `no price for ${model}` };
		usd += tokens.prompt * price.prompt + tokens.completion * price.completion;
	}
	return { kind: 'priced', usd };
};
