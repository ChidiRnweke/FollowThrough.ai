import type { Attributes } from '@opentelemetry/api';
import type { MimeType, OpenInferenceSpanKind } from '@arizeai/openinference-semantic-conventions';
import type { AgentPayloadObject } from '$lib/models/agent/payload';

/**
 * What a service says about an operation it is asking to have traced.
 *
 * It lives here rather than beside the tracer because a service may not import
 * another service, and nine of them need to name it. They each declared a
 * private observer port taking `unknown` instead, and the tracer then asserted
 * this exact type back out of it — one shape, ten declarations, none of them
 * checked against the others.
 *
 * Pure data: the vendor imports are type-only, so nothing here runs.
 */
export interface WorkflowTraceContext {
	readonly input?: string;
	readonly inputMimeType?: MimeType;
	readonly outputMimeType?: MimeType;
	/** OpenInference span kind; CHAIN when omitted. Every span traced this way reaches Phoenix. */
	readonly kind?: OpenInferenceSpanKind;
	readonly sessionId?: string;
	readonly userId?: string;
	readonly metadata?: AgentPayloadObject;
	readonly tags?: readonly string[];
	readonly attributes?: Attributes;
}

/**
 * The seam a service uses to trace one step of a unit: a model call, an embedding
 * batch, a rerank. The step is a child of the unit that is running; outside a unit
 * it runs untraced, because a lone step is not a trace.
 *
 * Declared once, next to the context it carries. `describeOutput` and
 * `describeAttributes` are the two hooks a caller uses to turn its own result
 * into span data, so the result type stays the caller's.
 */
export interface OperationObserver {
	run<T>(
		name: string,
		context: WorkflowTraceContext,
		body: () => Promise<T>,
		describeOutput?: (result: T) => string,
		describeAttributes?: (result: T) => Attributes
	): Promise<T>;
}

/**
 * The seam a controller or the worker uses to open a unit: a trace a user would
 * recognise as one piece of work (an inline suggestion, an indexing pass, a
 * promise extraction). Unlike `OperationObserver`, it always records. Outside a
 * unit it starts a new root linked to the span that started it; inside one it
 * is a child, unless it carries a session, because a conversation turn is
 * always a root.
 */
export interface WorkflowObserver {
	run<T>(
		name: string,
		context: WorkflowTraceContext,
		body: () => Promise<T>,
		describeOutput?: (result: T) => string
	): Promise<T>;
}

/** Reads the W3C traceparent of the active operation, so a later turn of a run can link to it. */
export interface TraceContextReader {
	activeTraceparent(): string | undefined;
}
