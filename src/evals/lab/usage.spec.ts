import { describe, expect, it } from 'vitest';
import { costOf, UsageMeter, usageSince, type PriceList } from './usage';

/** A generation span as the agents SDK ends it for a chat completion it traced in full. */
const generation = (model: string, prompt: number, completion: number, cached: number) => ({
	spanData: {
		type: 'generation',
		model,
		output: [
			{
				usage: {
					prompt_tokens: prompt,
					completion_tokens: completion,
					total_tokens: prompt + completion,
					prompt_tokens_details: { cached_tokens: cached }
				}
			}
		]
	}
});

const prices: PriceList = {
	kind: 'prices',
	prices: new Map([['openai/gpt-6-luna', { prompt: 0.1e-6, completion: 0.5e-6 }]])
};

describe('metering a case’s model calls', () => {
	it('sums what each generation reported, and prices one case’s share', async () => {
		const meter = new UsageMeter();
		await meter.onSpanEnd(generation('openai/gpt-6-luna', 1_000, 100, 0));
		const before = meter.read();
		await meter.onSpanEnd(generation('openai/gpt-6-luna', 20_000, 2_000, 5_000));
		await meter.onSpanEnd({ spanData: { type: 'function', name: 'create_widget' } });
		meter.add({ model: 'openai/gpt-6-luna', prompt: 10_000, completion: 1_000, cached: 0 });
		const usage = usageSince(before, meter.read());
		const cost = costOf(usage, prices);
		expect({ usage, usd: cost.kind === 'priced' ? Number(cost.usd.toFixed(6)) : cost }).toEqual({
			usage: {
				calls: 2,
				promptTokens: 30_000,
				completionTokens: 3_000,
				cachedPromptTokens: 5_000,
				byModel: { 'openai/gpt-6-luna': { prompt: 30_000, completion: 3_000 } }
			},
			usd: 0.0045
		});
	});

	it('says a model it has no price for is unpriced instead of costing nothing', async () => {
		const meter = new UsageMeter();
		await meter.onSpanEnd(generation('vendor/unlisted', 10, 1, 0));
		expect(costOf(meter.read(), prices)).toEqual({
			kind: 'unpriced',
			reason: 'no price for vendor/unlisted'
		});
	});
});
