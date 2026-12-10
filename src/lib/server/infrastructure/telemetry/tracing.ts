import { APIUserAbortError } from 'openai';
import {
	context,
	createContextKey,
	ROOT_CONTEXT,
	SpanStatusCode,
	trace,
	TraceFlags,
	type Attributes,
	type Context,
	type Span,
	type SpanContext
} from '@opentelemetry/api';
import {
	getInputAttributes,
	getOutputAttributes,
	setMetadata,
	setSession,
	setTags,
	setUser
} from '@arizeai/openinference-core';
import {
	MimeType,
	OpenInferenceSpanKind,
	SemanticConventions
} from '@arizeai/openinference-semantic-conventions';
import type {
	OperationObserver,
	TraceContextReader,
	WorkflowObserver,
	WorkflowTraceContext
} from '$lib/models/telemetry';
export type { WorkflowTraceContext } from '$lib/models/telemetry';

const TRACER_NAME = 'followthrough';
/**
 * Set on every context inside an application operation: a controller call or a Phoenix unit.
 * Service spans record only under it, so background helpers open no detached spans.
 */
const OPERATION_CONTEXT_KEY = createContextKey('followthrough.operation');
/**
 * Set on a context whose active span reaches Phoenix: a unit, or a step inside one. The collector
 * drops every span without an OpenInference kind before Phoenix, so a Phoenix span may only have
 * another Phoenix span as its parent; this marker is how a new span knows whether it may.
 */
const PHOENIX_CONTEXT_KEY = createContextKey('followthrough.phoenix');
/** On a unit's root: the trace of the span that started it, which Phoenix never receives. */
const CALLER_TRACE_ID = 'followthrough.caller.trace_id';
/** The event a span records when it starts a unit, naming the unit's trace for Tempo readers. */
const UNIT_EVENT = 'followthrough.unit';
const UNIT_TRACE_ID = 'followthrough.unit.trace_id';
const UNIT_NAME = 'followthrough.unit.name';

/**
 * Log verbosity is deployment policy, not configuration the secrets backend can
 * supply: LOG_LEVEL reaches the process like the OTEL_* platform keys. Unset
 * means debug in dev (you want the noise while iterating), info in prod (debug
 * records stay out of Loki until someone opts in) and error under vitest (the
 * suite would drown in operation chatter otherwise).
 */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export const resolveLogLevel = (
	env: Record<string, string | undefined> = process.env
): LogLevel => {
	const configured = env.LOG_LEVEL?.trim().toLowerCase();
	if (
		configured === 'debug' ||
		configured === 'info' ||
		configured === 'warn' ||
		configured === 'error'
	)
		return configured;
	if (env.NODE_ENV === 'production') return 'info';
	if (env.NODE_ENV === 'test') return 'error';
	return 'debug';
};

/** True when a record at `level` should be emitted under the resolved level. */
export const logLevelEnabled = (
	level: LogLevel,
	env: Record<string, string | undefined> = process.env
): boolean => LOG_LEVEL_ORDER[level] >= LOG_LEVEL_ORDER[resolveLogLevel(env)];

/**
 * Attached images ride through controller arguments as base64 data URLs; logging
 * one verbatim would bury the record. Same treatment as the span exporter's
 * elision in scripts/otel-instrumentation.js — copied, not imported, because the
 * preload runs before the app and cannot share modules with src.
 */
const BASE64_DATA_URL = /data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
const MAX_SUMMARY_CHARS = 500;
/**
 * MCP authorization codes and tokens (`ftc_`, `fta_`, `ftr_`) are credentials. Controller
 * results carry them — an approval redirect holds a code, a token exchange holds both
 * tokens — and a log record must never hold one.
 */
const MCP_CREDENTIAL = /\b(ftc|fta|ftr)_[A-Za-z0-9_-]+/g;

/**
 * One-line rendering of a log record's context: JSON, capped, base64 elided, credentials
 * redacted. It renders whatever it is given, content included, so a line that must carry no
 * content passes it metadata only.
 */
export const summarize = (value: unknown, maxChars: number = MAX_SUMMARY_CHARS): string => {
	let rendered: string;
	if (value instanceof Error) rendered = `${value.name}: ${value.message}`;
	else {
		try {
			rendered = JSON.stringify(value) ?? String(value);
			// chisel-ignore fail-loudly:silent-catch -- telemetry formatting must not fail the operation; the explicit marker states that the value was lost.
		} catch {
			return '[unserializable]';
		}
	}
	rendered = rendered
		.replace(
			BASE64_DATA_URL,
			(match) => `${match.slice(0, 64)}…<base64 elided, ${match.length} chars>`
		)
		.replace(MCP_CREDENTIAL, '$1_<redacted>');
	if (rendered.length > maxChars)
		return `${rendered.slice(0, maxChars)}…<truncated, ${rendered.length} chars>`;
	return rendered;
};

/**
 * W3C `traceparent` of the currently active span, or `undefined` when no valid
 * span is active (telemetry off, or outside any span). Used to carry the caller's
 * trace into work that outlives the active context — e.g. an agent run queued by
 * this request but executed after the transaction commits.
 */
export const activeTraceparent = (): string | undefined => {
	const spanContext = recordedContext(trace.getSpan(context.active()));
	return spanContext && toTraceparent(spanContext);
};

const errorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

const isExpectedCancellation = (error: unknown): boolean =>
	error instanceof Error && (error.name === 'AbortError' || error instanceof APIUserAbortError);

const recordError = (span: Span, error: unknown): void => {
	if (isExpectedCancellation(error)) {
		span.setAttribute(SemanticConventions.OUTPUT_VALUE, 'cancelled');
		span.setAttribute(SemanticConventions.OUTPUT_MIME_TYPE, MimeType.TEXT);
		span.setStatus({ code: SpanStatusCode.OK });
		return;
	}
	span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage(error) });
	if (error instanceof Error) span.recordException(error);
};

const spanAttributes = (params: WorkflowTraceContext): Attributes => ({
	[SemanticConventions.OPENINFERENCE_SPAN_KIND]: params.kind ?? OpenInferenceSpanKind.CHAIN,
	...getInputAttributes(
		params.input === undefined
			? undefined
			: { value: params.input, mimeType: params.inputMimeType ?? MimeType.TEXT }
	),
	...(params.sessionId ? { [SemanticConventions.SESSION_ID]: params.sessionId } : {}),
	...(params.userId ? { [SemanticConventions.USER_ID]: params.userId } : {}),
	...(params.metadata ? { [SemanticConventions.METADATA]: JSON.stringify(params.metadata) } : {}),
	...(params.tags ? { [SemanticConventions.TAG_TAGS]: [...params.tags] } : {}),
	...params.attributes
});

/** A span's context when telemetry recorded it; telemetry off yields an all-zero context. */
const recordedContext = (span: Span | undefined): SpanContext | undefined => {
	const spanContext = span?.spanContext();
	return spanContext && trace.isSpanContextValid(spanContext) ? spanContext : undefined;
};

interface UnitStart {
	readonly name: string;
	readonly attributes: Attributes;
	/**
	 * Whether the unit is a conversation turn. Phoenix builds a session's turns, first input and
	 * last output from root spans, so a turn is a root even when another unit is active.
	 */
	readonly turn: boolean;
	/** A span this unit follows without belonging to it, such as the turn that parked its run. */
	readonly follows?: SpanContext;
}

/**
 * Starts a unit: a Phoenix trace an operator recognises as one piece of work. Inside another unit,
 * a unit that is not a turn is a child, so one user action stays one trace. Anywhere else it is a
 * root. The active span there (a controller boundary, a request) never reaches Phoenix, because
 * the collector drops spans without an OpenInference kind; a unit parented to it would have no
 * root in Phoenix. The root links to that span and records its trace id, and the span records
 * the unit's trace id as an event, so Tempo and Phoenix can be joined from either side.
 */
const startUnit = (unit: UnitStart): { readonly span: Span; readonly base: Context } => {
	const active = context.active();
	const tracer = trace.getTracer(TRACER_NAME);
	if (active.getValue(PHOENIX_CONTEXT_KEY) && !unit.turn)
		return {
			span: tracer.startSpan(unit.name, { attributes: unit.attributes }, active),
			base: active
		};
	const caller = trace.getSpan(active);
	const callerContext = recordedContext(caller);
	const linked = [callerContext, unit.follows].flatMap((spanContext) =>
		spanContext ? [spanContext] : []
	);
	const span = tracer.startSpan(
		unit.name,
		{
			root: true,
			links: linked
				.filter(
					(spanContext, index) =>
						linked.findIndex((other) => other.spanId === spanContext.spanId) === index
				)
				.map((spanContext) => ({ context: spanContext })),
			attributes: {
				...unit.attributes,
				...(callerContext ? { [CALLER_TRACE_ID]: callerContext.traceId } : {})
			}
		},
		active
	);
	const started = recordedContext(span);
	if (started && caller?.isRecording())
		caller.addEvent(UNIT_EVENT, { [UNIT_TRACE_ID]: started.traceId, [UNIT_NAME]: unit.name });
	return { span, base: ROOT_CONTEXT };
};

/** The context a unit's body runs in: the unit's span, its OpenInference attributes, both markers. */
const unitContext = (base: Context, span: Span, params: WorkflowTraceContext): Context => {
	let active = trace.setSpan(base, span);
	if (params.sessionId) active = setSession(active, { sessionId: params.sessionId });
	if (params.userId) active = setUser(active, { userId: params.userId });
	if (params.metadata) active = setMetadata(active, params.metadata);
	if (params.tags) active = setTags(active, [...params.tags]);
	return active.setValue(OPERATION_CONTEXT_KEY, true).setValue(PHOENIX_CONTEXT_KEY, true);
};

/** Runs `body` with `span` active, records its output and outcome, and ends the span. */
async function runInSpan<T>(
	span: Span,
	spanContext: Context,
	name: string,
	body: () => Promise<T>,
	outputMimeType: MimeType | undefined,
	describeOutput?: (result: T) => string,
	describeAttributes?: (result: T) => Attributes
): Promise<T> {
	const debug = logLevelEnabled('debug');
	const startedAt = performance.now();
	if (debug) console.debug('[operation] started:', name);
	try {
		const result = await context.with(spanContext, body);
		const output = describeOutput?.(result);
		if (output !== undefined)
			span.setAttributes(
				getOutputAttributes({ value: output, mimeType: outputMimeType ?? MimeType.TEXT })
			);
		const attributes = describeAttributes?.(result);
		if (attributes) span.setAttributes(attributes);
		span.setStatus({ code: SpanStatusCode.OK });
		if (debug)
			console.debug(
				`[operation] completed: ${name} in ${Math.round(performance.now() - startedAt)}ms`
			);
		return result;
	} catch (error) {
		recordError(span, error);
		throw error;
	} finally {
		span.end();
	}
}

/**
 * Traces a unit of product work that has no conversation behind it: an inline suggestion, an
 * indexing pass, a promise extraction. See `startUnit` for where it sits. All downstream
 * operations and auto-instrumented provider calls must run inside `body`.
 */
export async function traceWorkflow<T>(
	name: string,
	params: WorkflowTraceContext,
	body: () => Promise<T>,
	describeOutput?: (result: T) => string
): Promise<T> {
	const { span, base } = startUnit({
		name,
		attributes: spanAttributes(params),
		turn: params.sessionId !== undefined
	});
	return runInSpan(
		span,
		unitContext(base, span, params),
		name,
		body,
		params.outputMimeType,
		describeOutput
	);
}

/**
 * Traces one step of a unit (a model call, an embedding batch, a rerank) as a child of the
 * nearest Phoenix span. Outside a unit the body runs untraced: a lone step is not a trace, and a
 * step parented to a span Phoenix never receives would have no root there.
 */
export async function traceOperation<T>(
	name: string,
	params: WorkflowTraceContext,
	body: () => Promise<T>,
	describeOutput?: (result: T) => string,
	describeAttributes?: (result: T) => Attributes
): Promise<T> {
	const active = context.active();
	if (!active.getValue(PHOENIX_CONTEXT_KEY)) return body();
	const span = trace
		.getTracer(TRACER_NAME)
		.startSpan(name, { attributes: spanAttributes(params) }, active);
	return runInSpan(
		span,
		trace.setSpan(active, span),
		name,
		body,
		params.outputMimeType,
		describeOutput,
		describeAttributes
	);
}

/**
 * The controller boundary's span: no OpenInference kind, so it reaches Tempo and never Phoenix.
 * Outside a unit it opens the operation, and the work below it, logs included, nests under it.
 * Inside a unit it is a leaf, like a service span: its body runs in the unit's context, so the
 * Phoenix spans the call starts stay children of the unit instead of a span Phoenix drops.
 */
export async function traceBoundary<T>(name: string, body: () => Promise<T>): Promise<T> {
	const active = context.active();
	const withinUnit = Boolean(active.getValue(PHOENIX_CONTEXT_KEY));
	const parent = withinUnit || active.getValue(OPERATION_CONTEXT_KEY) ? active : ROOT_CONTEXT;
	const span = trace.getTracer(TRACER_NAME).startSpan(name, {}, parent);
	const bodyContext = withinUnit
		? active
		: trace.setSpan(parent, span).setValue(OPERATION_CONTEXT_KEY, true);
	try {
		const result = await context.with(bodyContext, body);
		span.setStatus({ code: SpanStatusCode.OK });
		return result;
	} catch (error) {
		recordError(span, error);
		throw error;
	} finally {
		span.end();
	}
}

/** Adapter injected into services so observability does not become a service-to-service dependency. */
export const operationObserver: OperationObserver = {
	run<T>(
		name: string,
		params: WorkflowTraceContext,
		body: () => Promise<T>,
		describeOutput?: (result: T) => string,
		describeAttributes?: (result: T) => Attributes
	): Promise<T> {
		return traceOperation(name, params, body, describeOutput, describeAttributes);
	}
};

/** Adapter injected into controllers and the worker that open their own unit. */
export const workflowObserver: WorkflowObserver = {
	run<T>(
		name: string,
		params: WorkflowTraceContext,
		body: () => Promise<T>,
		describeOutput?: (result: T) => string
	): Promise<T> {
		return traceWorkflow(name, params, body, describeOutput);
	}
};

/** Adapter injected into controllers that persist a trace link for later resumption. */
export const traceContextReader: TraceContextReader = {
	activeTraceparent: () => activeTraceparent()
};

export interface AgentTurnSpanParams {
	readonly input: string;
	readonly sessionId: string;
	readonly model: string;
	/** What started the turn: the user's prompt, or decisions on calls the run parked on. */
	readonly trigger: 'prompt' | 'approval';
	readonly userId?: string;
	readonly runId?: string;
	/**
	 * W3C traceparent of the span this turn follows: the operation that submitted the run, or the
	 * turn that parked it for approval. Recorded as a link, never as the parent, so every turn is a
	 * root of its own trace. A malformed value costs the link, never the turn.
	 */
	readonly follows?: string;
	/** Receives this turn's own traceparent, so the caller can persist it for the next turn. */
	readonly onStart?: (traceparent: string) => void;
}

const TRACE_FLAG_SAMPLED = '01';

/** Serializes a span context as a W3C `traceparent`. */
const toTraceparent = ({ traceId, spanId }: SpanContext): string =>
	`00-${traceId}-${spanId}-${TRACE_FLAG_SAMPLED}`;

/** Reads a stored `traceparent`; anything malformed yields nothing. */
const fromTraceparent = (traceparent: string): SpanContext | undefined => {
	const [version, traceId, spanId, flags] = traceparent.split('-');
	if (version !== '00' || traceId === undefined || spanId === undefined) return undefined;
	const spanContext: SpanContext = {
		traceId,
		spanId,
		traceFlags: flags === TRACE_FLAG_SAMPLED ? TraceFlags.SAMPLED : TraceFlags.NONE,
		isRemote: true
	};
	return trace.isSpanContextValid(spanContext) ? spanContext : undefined;
};

const INPUT_LENGTH = 'followthrough.input.length';
const OUTPUT_LENGTH = 'followthrough.output.length';

/**
 * The agent turn observer under a deployment's content policy (`AGENT_TRACE_CONTENT`). When it
 * records content, the turn root carries the prompt and the answer for Phoenix. When it does not,
 * the root carries their lengths beside the session, user, run and model that place the turn.
 */
export const agentTurnTracer =
	(recordContent: boolean) =>
	<T>(
		params: AgentTurnSpanParams,
		body: () => AsyncIterable<T>,
		getOutput: () => string
	): AsyncGenerator<T> =>
		traceAgentTurn(params, body, getOutput, recordContent);

/**
 * Drives an async agent stream with the turn root active for every iterator step. The body
 * starts the SDK run inside the first step, so the OpenAI Agents SDK processor opens its
 * `Agent workflow` span, and the AGENT/LLM/TOOL hierarchy below it, under this root, and every
 * one of them inherits the conversation session, the user and the run metadata.
 */
async function* traceAgentTurn<T>(
	params: AgentTurnSpanParams,
	body: () => AsyncIterable<T>,
	getOutput: () => string,
	recordContent: boolean
): AsyncGenerator<T> {
	const workflowParams: WorkflowTraceContext = {
		...(recordContent ? { input: params.input } : {}),
		attributes: { [INPUT_LENGTH]: params.input.length },
		kind: OpenInferenceSpanKind.CHAIN,
		sessionId: params.sessionId,
		...(params.userId ? { userId: params.userId } : {}),
		metadata: {
			model: params.model,
			...(params.runId ? { runId: params.runId } : {})
		},
		tags: ['agent', 'turn', params.trigger]
	};
	const follows = params.follows === undefined ? undefined : fromTraceparent(params.follows);
	const { span, base } = startUnit({
		name: 'agent.turn',
		attributes: spanAttributes(workflowParams),
		turn: true,
		...(follows ? { follows } : {})
	});
	const started = recordedContext(span);
	if (started) params.onStart?.(toTraceparent(started));
	const turnContext = unitContext(base, span, workflowParams);
	let errored = false;
	try {
		const iterator = body()[Symbol.asyncIterator]();
		for (;;) {
			const result = await context.with(turnContext, () => iterator.next());
			if (result.done) break;
			yield result.value;
		}
	} catch (error) {
		errored = true;
		recordError(span, error);
		throw error;
	} finally {
		if (!errored) {
			const output = getOutput();
			span.setAttribute(OUTPUT_LENGTH, output.length);
			if (output && recordContent) {
				span.setAttribute(SemanticConventions.OUTPUT_VALUE, output);
				span.setAttribute(SemanticConventions.OUTPUT_MIME_TYPE, MimeType.TEXT);
			}
			span.setStatus({ code: SpanStatusCode.OK });
		}
		span.end();
	}
}

/**
 * One span around a service call, recorded under the operation or workflow that made it. Outside
 * a trace the call runs untouched, so background helpers open no detached roots. A synchronous
 * call stays synchronous; a promise ends its span when it settles. No arguments or results are
 * recorded: the controller boundary logs those, and a span only adds timing and failure.
 *
 * The span is a leaf: the body runs in the caller's context, not the span's. The collector drops
 * spans without an OpenInference kind before Phoenix, so a service span that parented LLM or
 * tool spans would split one Phoenix trace into orphans. Spans the service starts stay children
 * of the operation, and Tempo shows the service span beside them.
 */
export function traceServiceCall<T>(name: string, body: () => T): T {
	const active = context.active();
	if (!active.getValue(OPERATION_CONTEXT_KEY)) return body();
	const span = trace.getTracer(TRACER_NAME).startSpan(name, {}, active);
	const settle = (): void => {
		span.setStatus({ code: SpanStatusCode.OK });
		span.end();
	};
	const fail = (error: unknown): never => {
		recordError(span, error);
		span.end();
		throw error;
	};
	let result: T;
	try {
		result = body();
	} catch (error) {
		recordError(span, error);
		span.end();
		throw error;
	}
	if (result instanceof Promise)
		return result.then((value) => {
			settle();
			return value;
		}, fail) as T;
	settle();
	return result;
}
