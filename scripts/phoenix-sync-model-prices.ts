/**
 * Keeps Phoenix's custom model prices in step with OpenRouter for every model this application
 * sends: configured defaults and their `OPENROUTER_*` overrides, eval models, and every model
 * name Phoenix recorded for this application in the last 30 days. `--catalog` adds every
 * tool-capable model a user can pick in chat. Phoenix prices an LLM span at ingest from its
 * `llm.model_name` and token counts, so a price added now applies to new spans only.
 *
 * Dry run by default: prints one row per model with its pattern, prices and action. `--apply`
 * creates or updates custom models through Phoenix's GraphQL API. It never deletes and never
 * changes a built-in model. Model prices are global to a Phoenix instance, which other
 * applications share, so every pattern matches whole OpenRouter ids only, and the script refuses
 * to write when any known model name would match no custom model, or another one.
 *
 *   bun scripts/phoenix-sync-model-prices.ts [--apply] [--catalog]
 */
import 'dotenv/config';
import { z } from 'zod';
import {
	APPLICATION_DEFAULTS,
	DEFAULT_GENERATION_MODEL,
	DEFAULT_OCR_MODEL
} from '../src/lib/server/config.ts';
import { DEFAULT_EMBEDDING_MODEL } from '../src/lib/models/knowledge-search/embeddings.ts';
import { DEFAULT_RERANK_MODEL } from '../src/lib/models/knowledge-search/index.ts';
import { DEFAULT_SEARCH_QUERY_MODEL } from '../src/lib/models/knowledge-search/query-generation.ts';
import { DEFAULT_PROMISE_MODEL } from '../src/lib/models/todos/index.ts';
import { evalModel, judgeModel } from '../src/evals/lab/phoenix.ts';

const APPLY = process.argv.includes('--apply');
const CATALOG = process.argv.includes('--catalog');
const PROJECTS = ['followthrough', 'followthrough-dev'];
const SEEN_DAYS = 30;
const OPENROUTER = 'https://openrouter.ai/api/v1';
/** Not billed per token: Phoenix cannot price them, so they are reported, never given a price. */
const NOT_PER_TOKEN = new Map([
	[DEFAULT_RERANK_MODEL, 'rerank: billed per search, not per token'],
	[DEFAULT_OCR_MODEL, 'OCR: billed per page by Mistral, not per token']
]);
if (process.env.MISTRAL_OCR_MODEL)
	NOT_PER_TOKEN.set(
		process.env.MISTRAL_OCR_MODEL,
		'OCR: billed per page by Mistral, not per token'
	);

// --- OpenRouter: prices in USD per token, as decimal strings. -----------------------------------

/** A negative price marks a router whose price depends on the model it picks. */
const price = z.string().transform(Number).pipe(z.number());
const openRouterModelSchema = z.object({
	id: z.string(),
	supported_parameters: z.array(z.string()).optional(),
	pricing: z.object({
		prompt: price,
		completion: price,
		input_cache_read: price.optional(),
		input_cache_write: price.optional(),
		internal_reasoning: price.optional(),
		/** Tiers by prompt length or by time of day; Phoenix has one price per token type. */
		overrides: z
			.array(
				z.object({ min_prompt_tokens: z.number().optional(), utc_start: z.number().optional() })
			)
			.optional()
	})
});
type OpenRouterModel = z.infer<typeof openRouterModelSchema>;
const openRouterListSchema = z.object({ data: z.array(openRouterModelSchema) });

const openRouterModels = async (path: string): Promise<readonly OpenRouterModel[]> => {
	const response = await fetch(`${OPENROUTER}${path}`);
	if (!response.ok) throw new Error(`OpenRouter ${path} answered ${response.status}`);
	return openRouterListSchema.parse(await response.json()).data;
};

// --- Phoenix GraphQL. ---------------------------------------------------------------------------

const phoenixBase = process.env.PHOENIX_BASE_URL;
const phoenixKey = process.env.PHOENIX_API_KEY;
if (!phoenixBase || !phoenixKey)
	throw new Error('PHOENIX_BASE_URL and PHOENIX_API_KEY are required');

const graphql = async <T>(
	schema: z.ZodType<T>,
	query: string,
	variables: Readonly<Record<string, string | number | object | null>> = {}
): Promise<T> => {
	const response = await fetch(`${phoenixBase}/graphql`, {
		method: 'POST',
		headers: { authorization: `Bearer ${phoenixKey}`, 'content-type': 'application/json' },
		body: JSON.stringify({ query, variables })
	});
	if (!response.ok) throw new Error(`Phoenix GraphQL answered ${response.status}`);
	const body = z
		.object({
			data: schema.nullish(),
			errors: z.array(z.object({ message: z.string() })).optional()
		})
		.parse(await response.json());
	if (body.errors?.length) throw new Error(body.errors.map((error) => error.message).join('; '));
	if (body.data === undefined || body.data === null) throw new Error('Phoenix answered no data');
	return body.data;
};

const tokenPriceSchema = z.object({
	tokenType: z.string(),
	kind: z.enum(['PROMPT', 'COMPLETION']),
	costPerMillionTokens: z.number()
});
const phoenixModelSchema = z.object({
	id: z.string(),
	name: z.string(),
	namePattern: z.string(),
	kind: z.enum(['BUILT_IN', 'CUSTOM']),
	provider: z.string().nullable(),
	startTime: z.string().nullable(),
	tokenPrices: z.array(tokenPriceSchema)
});
type PhoenixModel = z.infer<typeof phoenixModelSchema>;
type TokenPrice = z.infer<typeof tokenPriceSchema>;

const phoenixModels = async (): Promise<readonly PhoenixModel[]> =>
	(
		await graphql(
			z.object({
				generativeModels: z.object({
					edges: z.array(z.object({ node: phoenixModelSchema })),
					pageInfo: z.object({ hasNextPage: z.boolean() })
				})
			}),
			`
				{
					generativeModels(first: 5000) {
						pageInfo {
							hasNextPage
						}
						edges {
							node {
								id
								name
								namePattern
								kind
								provider
								startTime
								tokenPrices {
									tokenType
									kind
									costPerMillionTokens
								}
							}
						}
					}
				}
			`
		)
	).generativeModels.edges.map((edge) => edge.node);

/** The model names a span records; everything else in its attributes is ignored. */
const spanModelSchema = z
	.string()
	.transform((json) => JSON.parse(json))
	.pipe(
		z.object({
			llm: z.object({ model_name: z.string().optional() }).optional(),
			embedding: z.object({ model_name: z.string().optional() }).optional()
		})
	);

const spanPageSchema = z.object({
	node: z.object({
		spans: z.object({
			pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
			edges: z.array(z.object({ node: z.object({ attributes: spanModelSchema }) }))
		})
	})
});
const SPAN_PAGE_QUERY = `query($id: ID!, $start: DateTime!, $after: String) { node(id: $id) { ... on Project {
	spans(timeRange: { start: $start }, first: 1000, after: $after,
		filterCondition: "span_kind == 'LLM' or span_kind == 'EMBEDDING'") {
		pageInfo { hasNextPage endCursor } edges { node { attributes } } } } } }`;

const seenModelNames = async (): Promise<ReadonlySet<string>> => {
	const start = new Date(Date.now() - SEEN_DAYS * 86_400_000).toISOString();
	const names = new Set<string>();
	for (const projectName of PROJECTS) {
		const project = await graphql(
			z.object({ getProjectByName: z.object({ id: z.string() }).nullable() }),
			'query($name: String!) { getProjectByName(name: $name) { id } }',
			{ name: projectName }
		);
		if (!project.getProjectByName) continue;
		let after: string | null = null;
		do {
			const page = await graphql(spanPageSchema, SPAN_PAGE_QUERY, {
				id: project.getProjectByName.id,
				start,
				after
			});
			for (const { node } of page.node.spans.edges)
				for (const name of [node.attributes.llm?.model_name, node.attributes.embedding?.model_name])
					if (name) names.add(name);
			after = page.node.spans.pageInfo.hasNextPage ? page.node.spans.pageInfo.endCursor : null;
		} while (after);
	}
	return names;
};

// --- The plan. ----------------------------------------------------------------------------------

/** Every model id the application's configuration and evals can send. */
const configuredModels = (): ReadonlySet<string> => {
	const ids = new Set([
		DEFAULT_GENERATION_MODEL,
		DEFAULT_SEARCH_QUERY_MODEL,
		DEFAULT_PROMISE_MODEL,
		DEFAULT_EMBEDDING_MODEL,
		DEFAULT_RERANK_MODEL,
		DEFAULT_OCR_MODEL,
		evalModel(),
		judgeModel()
	]);
	const modelKey = /^(OPENROUTER_.*_MODELS?|EVAL_.*MODEL|OPENAI_AGENT_MODEL|MISTRAL_OCR_MODEL)$/;
	// The defaults and this environment's overrides both: a deployment may run either.
	for (const settings of [APPLICATION_DEFAULTS, process.env])
		for (const [key, value] of Object.entries(settings))
			if (modelKey.test(key) && typeof value === 'string')
				for (const id of value.split(',')) if (id.trim()) ids.add(id.trim());
	return ids;
};

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A dated snapshot name such as `openai/gpt-5.6-luna-20261101` belongs to its base id. */
const DATED = /^-(\d{8}|\d{4}-\d{2}-\d{2})$/;

const perMillion = (perToken: number) => Number((perToken * 1_000_000).toPrecision(12));

const costs = (model: OpenRouterModel): readonly TokenPrice[] => {
	const { pricing } = model;
	const optional = (
		tokenType: string,
		kind: TokenPrice['kind'],
		value: number | undefined
	): TokenPrice[] => (value ? [{ tokenType, kind, costPerMillionTokens: perMillion(value) }] : []);
	return [
		{ tokenType: 'input', kind: 'PROMPT', costPerMillionTokens: perMillion(pricing.prompt) },
		{
			tokenType: 'output',
			kind: 'COMPLETION',
			costPerMillionTokens: perMillion(pricing.completion)
		},
		...optional('cache_read', 'PROMPT', pricing.input_cache_read),
		...optional('cache_write', 'PROMPT', pricing.input_cache_write),
		...optional('reasoning', 'COMPLETION', pricing.internal_reasoning)
	];
};

interface Entry {
	readonly id: string;
	readonly names: readonly string[];
	readonly pattern: string;
	readonly costs: readonly TokenPrice[];
	readonly tiered: boolean;
	/** The custom model this entry updates, when one already prices these names. */
	readonly existing: PhoenixModel | undefined;
}

const samePrices = (left: readonly TokenPrice[], right: readonly TokenPrice[]) =>
	left.length === right.length &&
	left.every((price) =>
		right.some(
			(other) =>
				other.tokenType === price.tokenType &&
				other.kind === price.kind &&
				Math.abs(other.costPerMillionTokens - price.costPerMillionTokens) < 1e-9
		)
	);

const action = (entry: Entry): 'create' | 'update' | 'unchanged' => {
	if (!entry.existing) return 'create';
	return entry.existing.namePattern === entry.pattern &&
		entry.existing.provider === 'openrouter' &&
		samePrices(entry.existing.tokenPrices, entry.costs)
		? 'unchanged'
		: 'update';
};

const main = async () => {
	const [chat, embeddings, models, seen] = await Promise.all([
		openRouterModels('/models'),
		openRouterModels('/embeddings/models'),
		phoenixModels(),
		seenModelNames()
	]);
	const catalog = new Map([...chat, ...embeddings].map((model) => [model.id, model]));
	const known = new Set([...configuredModels(), ...seen]);
	if (CATALOG)
		for (const model of chat)
			if (model.supported_parameters?.includes('tools')) known.add(model.id);

	const namesById = new Map<string, string[]>();
	const unpriced = new Map<string, string>();
	for (const name of [...known].sort()) {
		const reason = NOT_PER_TOKEN.get(name);
		if (reason) {
			unpriced.set(name, reason);
			continue;
		}
		const id = catalog.has(name)
			? name
			: [...catalog.keys()].find(
					(candidate) => DATED.test(name.slice(candidate.length)) && name.startsWith(candidate)
				);
		if (!id) {
			unpriced.set(name, 'not in the OpenRouter catalog');
			continue;
		}
		const pricing = catalog.get(id)?.pricing;
		if (!pricing || pricing.prompt < 0 || pricing.completion < 0) {
			unpriced.set(name, 'OpenRouter lists no fixed price');
			continue;
		}
		namesById.set(id, [...(namesById.get(id) ?? []), name]);
	}

	const custom = models.filter((model) => model.kind === 'CUSTOM');
	const matches = (pattern: string, name: string) => new RegExp(pattern).test(name);
	const refusals: string[] = [];
	const entries: Entry[] = [...namesById].map(([id, names]) => {
		const model = catalog.get(id);
		if (!model) throw new Error(`No catalog entry for ${id}`);
		const owners = custom.filter(
			(existing) =>
				existing.name === id || names.some((name) => matches(existing.namePattern, name))
		);
		if (owners.length > 1)
			refusals.push(
				`${id}: matched by several custom models (${owners.map((o) => o.name).join(', ')})`
			);
		const alternatives = names.map(literal);
		return {
			id,
			names,
			pattern:
				alternatives.length === 1 ? `^${alternatives[0]}$` : `^(?:${alternatives.join('|')})$`,
			costs: costs(model),
			tiered: Boolean(model.pricing.overrides?.length),
			existing: owners[0]
		};
	});

	// Phoenix picks a custom model over a built-in one; among custom models the most specific
	// pattern wins. Requiring exactly one custom match after the plan makes that choice certain.
	const adopted = new Set(entries.flatMap((entry) => (entry.existing ? [entry.existing.id] : [])));
	const finalPatterns = [
		...custom
			.filter((model) => !adopted.has(model.id))
			.map((model) => ({ owner: model.name, pattern: model.namePattern })),
		...entries.map((entry) => ({ owner: entry.id, pattern: entry.pattern }))
	];
	for (const entry of entries)
		for (const name of entry.names) {
			const owners = finalPatterns
				.filter((candidate) => matches(candidate.pattern, name))
				.map((c) => c.owner);
			if (owners.length !== 1 || owners[0] !== entry.id)
				refusals.push(`${name}: would be priced by [${owners.join(', ')}], expected [${entry.id}]`);
		}
	for (const name of unpriced.keys()) {
		const owners = entries.filter((entry) => matches(entry.pattern, name)).map((entry) => entry.id);
		if (owners.length) refusals.push(`${name}: unpriced, yet matched by [${owners.join(', ')}]`);
	}

	const price = (entry: Entry, type: string) =>
		entry.costs.find((cost) => cost.tokenType === type)?.costPerMillionTokens.toString() ?? '-';
	console.log(
		`Mode: ${APPLY ? 'apply' : 'dry run'}${CATALOG ? ', with the selectable catalog' : ''}`
	);
	console.log(
		`Known model names: ${known.size} (${seen.size} seen in Phoenix in ${SEEN_DAYS} days)`
	);
	console.log('Prices are USD per million tokens. Tiered models are priced at their base tier.');
	console.table(
		entries.map((entry) => ({
			name: entry.id,
			pattern: entry.pattern,
			input: price(entry, 'input'),
			output: price(entry, 'output'),
			cache_read: price(entry, 'cache_read'),
			cache_write: price(entry, 'cache_write'),
			reasoning: price(entry, 'reasoning'),
			action: action(entry),
			note: [
				entry.tiered ? 'tiered: base tier' : '',
				entry.existing && entry.existing.name !== entry.id ? `updates "${entry.existing.name}"` : ''
			]
				.filter(Boolean)
				.join('; ')
		}))
	);
	console.log('Unpriced:');
	console.table([...unpriced].map(([name, reason]) => ({ name, reason })));
	if (refusals.length) {
		console.error(`Refusing to write: ${refusals.length} pattern problem(s).`);
		for (const refusal of refusals) console.error(`  ${refusal}`);
		process.exit(1);
	}
	if (!APPLY) return;

	const resultSchema = z.object({ model: z.object({ id: z.string(), name: z.string() }) });
	for (const entry of entries) {
		const kind = action(entry);
		if (kind === 'unchanged') continue;
		const costInput = entry.costs.map(({ tokenType, kind, costPerMillionTokens }) => ({
			tokenType,
			kind,
			costPerMillionTokens
		}));
		if (kind === 'create') {
			const created = await graphql(
				z.object({ createModel: resultSchema }),
				'mutation($input: CreateModelMutationInput!) { createModel(input: $input) { model { id name } } }',
				{
					input: {
						name: entry.id,
						provider: 'openrouter',
						namePattern: entry.pattern,
						costs: costInput
					}
				}
			);
			console.log(`created ${created.createModel.model.name}`);
		} else if (entry.existing) {
			const updated = await graphql(
				z.object({ updateModel: resultSchema }),
				'mutation($input: UpdateModelMutationInput!) { updateModel(input: $input) { model { id name } } }',
				{
					input: {
						id: entry.existing.id,
						name: entry.existing.name,
						provider: 'openrouter',
						namePattern: entry.pattern,
						costs: costInput,
						startTime: entry.existing.startTime
					}
				}
			);
			console.log(`updated ${updated.updateModel.model.name}`);
		}
	}
};

await main();
