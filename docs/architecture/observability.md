# Observability

FollowThrough writes logs and traces through OpenTelemetry. `scripts/otel-instrumentation.js`
bridges `console.*` to the collector, which sends logs to Loki and traces to Tempo and Phoenix.
Each log record carries the active span's trace id, so a log line and its trace can be joined.

## One canonical line per operation

The controller boundary (`src/lib/server/infrastructure/telemetry/controller-boundary.ts`) wraps
every public controller method. Each call writes one line when it completes:

| Outcome                           | Level | Content                                                                                   |
| --------------------------------- | ----- | ----------------------------------------------------------------------------------------- |
| The method returned               | info  | user, argument shape, outcome (`kind`, item count or `value`), duration                   |
| It returned `{ kind: 'failure' }` | warn  | user, argument shape, the failure's `error`, `code`, `reason`, `description` or `message` |
| It threw a `DomainError`          | warn  | the error, user, argument shape                                                           |
| It threw anything else            | error | the error, user, argument shape                                                           |

These lines carry metadata, never content. The argument shape keeps uuids, short lowercase
tokens (enum values, slugs, codes: at most 32 characters of `a-z 0-9 _ . -`), numbers, booleans
and `null` as they are. Any other string becomes `{ "length": n }`, an array, map or set
`{ "items": n }`, binary data `{ "bytes": n }`, and an object the shape of its fields. The walk
stops after 32 fields or three levels, so a large argument costs no more than a small one. A note
body, a chat prompt or a todo title therefore reaches the info line as its length.

The start of a call, with its full arguments, and its full result are logged at debug, which is
off in production. A per-user composition names its user in every line; authentication, OAuth
and system work name none.

One line per operation, written at the end, is the line an operator reads first: it states what
was asked, what happened and how long it took. A start line at info doubles the volume and says
nothing about the outcome.

## Phoenix traces

The collector sends a span to Phoenix only when it carries `openinference.span.kind`
(`filter/openinference` in `otel-collector-config.yaml`). Boundary and service spans carry no
kind, so Phoenix never receives them. A Phoenix span whose parent is one of them would have no
root in Phoenix: its Root Spans filter, its trace list and its sessions all start from spans
whose parent is empty. `src/lib/server/infrastructure/telemetry/tracing.ts` therefore keeps one
rule: a span that reaches Phoenix has another such span as its parent, or no parent at all.

Phoenix receives three kinds of span:

| Kind | Started by                         | Parent                                                    |
| ---- | ---------------------------------- | --------------------------------------------------------- |
| Unit | `traceWorkflow`, `agentTurnTracer` | none: a new root, unless it is nested in another unit     |
| Step | `traceOperation` (services)        | the unit it runs in; outside a unit it is not traced      |
| SDK  | the OpenAI Agents SDK's processor  | `agent.turn` or `diagram.agent-turn`, through the context |

A unit is work an operator reads as one thing. These are the units, and their roots:

| Root                      | Kind  | Session          | What is below it                                                        |
| ------------------------- | ----- | ---------------- | ----------------------------------------------------------------------- |
| `agent.turn`              | CHAIN | the conversation | `Agent workflow`, its agent, model and tool spans, retrieval            |
| `diagram.agent-turn`      | CHAIN | the conversation | the diagram agent's SDK trace                                           |
| `inline.suggestion`       | CHAIN | none             | `inline.context` (retrieval, embedding, rerank), `inline.generate`      |
| `knowledge_indexing.pass` | CHAIN | none             | one `knowledge_indexing.source` per source, its `embedding.batch` spans |
| `promise.extraction`      | CHAIN | none             | `promise.extract` (LLM)                                                 |
| `relationship.discovery`  | CHAIN | none             | retrieval, `relationship.classify` (LLM) per candidate                  |
| `reference.discovery`     | CHAIN | none             | `reference.search` (LLM, web search)                                    |
| `attachment.extraction`   | CHAIN | none             | `attachments.ocr` (LLM kind, priced per page)                           |

A conversation turn is always a root, even inside another unit, because Phoenix builds a
session's turn list, first input and last output from root spans. Any other unit started inside
a unit is its child, so an extraction an agent tool runs stays inside the turn. A scheduled run
is an agent run: each of its turns is an `agent.turn` in the conversation the schedule writes
to. Only conversations have sessions; inline suggestions and indexing passes have none.

### Joining Tempo and Phoenix

A unit's root links to the span that was active when it started, usually the controller
boundary, and records that span's trace id as `followthrough.caller.trace_id`. While the
boundary span is still open, it records a `followthrough.unit` event with the unit's trace id
(`followthrough.unit.trace_id`) and name. From a log line, open its trace in Tempo and read the
event or the link; from Phoenix, search Tempo for the caller trace id. Inside a unit, a
controller call's boundary span is a leaf in the unit's trace, so the log lines of those calls
carry the unit's trace id.

### Agent turns and approvals

Every turn of an agent run is its own trace. A run stores the traceparent of the span its next
turn follows (`agent_runs.traceparent`): the submitting operation's span at submit or retry, then
the turn's own span whenever the run parks for approval. The next turn records it as a link,
never as its parent. A run parked before this rule holds its submission's span there, and its
resumed turn links to that span in the same way. A resumed turn's input is the decisions it
resumed on, such as `Approved edit_note.`, rather than the original prompt; its tags end in
`approval`, a prompted turn's in `prompt`. Turns of one run share `session.id` and
`metadata.runId`.

The harness starts the SDK run inside the turn, so the SDK's `Agent workflow` span is a child of
`agent.turn`, and OpenInference context propagation (`setSession`, `setUser`, `setMetadata`)
gives every SDK span the session, user and run.

### Model calls and cost

Phoenix prices a span when it is an LLM span with `llm.model_name` and token counts, from a model
price table matched against the name (`pnpm trace:prices` keeps that table). Every LLM step
records the model the provider answered with, `llm.provider`, and the prompt, completion and
total tokens it reported, with cache reads and reasoning tokens when the provider reports them
(`src/lib/server/infrastructure/telemetry/model-call.ts`). `embedding.batch` records
`llm.model_name`, `llm.provider` and the prompt and total tokens from the provider's `usage`.
Phoenix 17 computes cost and stores token columns for LLM spans only, so an embedding span shows
its tokens as attributes and no cost. Rerank and OCR calls are not billed per token and carry no
token counts.

## Service spans

Every server service constructed in a factory is wrapped by `tracedService`
(`src/lib/server/infrastructure/telemetry/service-boundary.ts`). Each public method call records
a `Service.method` span under the active controller or unit span: timing and failure only, no
arguments, no results and no log line. Outside a controller call or a unit the call runs
untouched, so background work opens no detached roots.

Service spans are leaves, and so is a controller boundary span inside a unit. Phoenix never
receives them, so a span that parented Phoenix spans would split one Phoenix trace into
orphans. Spans a service starts stay children of the unit; Tempo shows the service span beside
them, with its duration.

## Returned failures are warnings

Expected refusals are returned as `{ kind: 'failure', … }` values rather than thrown (Chisel's
`fail-loudly:silent-catch` rule). The boundary logs them as warnings, so a refusal that never
throws — an OAuth `invalid_grant`, a client metadata document that cannot be used — is visible in
production, where debug records are dropped.

## What is never logged

- Arguments or results of a method marked `'redacted'` in `controller-surfaces.ts`. Mark every
  method whose arguments or result carry a credential: session ids, bearer headers, OAuth codes
  and tokens, connector secrets. Its failure reason fields are still logged, because none of them
  carries the credential.
- MCP authorization codes and tokens anywhere in a summary: `summarize` replaces `ftc_`, `fta_` and
  `ftr_` values with `<redacted>`.
- Base64 data URLs, which `summarize` elides. Every summary is capped at 500 characters.
- Argument content at info, warn or error: those lines carry the argument shape only.

The masking happens before `console.*` is called, so the stdout line and the OTLP log record
carry the same masked text. The trace exporter (`scripts/span-masking.js`) applies the same
credential redaction to every string span attribute, and elides inline base64 images longer
than 1024 characters.

## Content in agent traces

Phoenix exists to inspect agent runs (ADR 0030), so agent traces carry content by default: the
prompt and the answer on the `agent.turn` root, and the messages and tool payloads on the SDK's
model and tool spans. `AGENT_TRACE_CONTENT=false` removes that text. The turn root then carries
`followthrough.input.length` and `followthrough.output.length` beside the session, user, run and
model; the SDK spans keep their names, timing and token use (`traceIncludeSensitiveData: false`).
`embedding.batch` spans then omit the embedded text and keep its count (`metadata.inputCount`)
and lengths (`followthrough.input.lengths`). The setting is an application key, default `true`,
read once at composition. The inline-suggestion, promise-extraction and other step spans still
record the text they were given.

## Entry points

An entry point logs a request it refuses before any controller runs once, at debug, through
`logRefusal` (`src/lib/server/infrastructure/http/refusal-log.ts`): an oversized or unparseable
OAuth registration, token, authorization or browser error request, and a cross-site form post
that `hooks.server.ts` refuses. The line carries the path and the reason only, never request
content. Anyone can send most of these requests, so their volume must not decide log volume in
production; the deployment's edge rate limits count them instead. Everything that reaches a
controller is logged by the boundary.

`/mcp` is the exception. Its transport refuses a request only after the bearer check passes, so
each refusal comes from an authenticated client and is logged at warn
(`src/lib/server/infrastructure/http/mcp-transport.ts`). The line carries the transport's reason,
such as a wrong `Host` header, and never the request body. Without it, a client that is refused on
every request leaves only 403 spans in production.

## Browser error reports

`/api/client-errors` writes each admitted browser report as one error line, with the user and,
when repeats were dropped since the user's previous line, `suppressed=n`. The `telemetry`
controller admits a report against a per-user budget kept in Postgres
(`CLIENT_ERROR_REPORTS_PER_WINDOW` per `CLIENT_ERROR_WINDOW_SECONDS`). A report whose message
and stack match one admitted inside the window is dropped with a 204 and not logged. A report past
the budget is answered 429 with `Retry-After`. The browser reads no answer and retries nothing.
`reportClientError` is outside the boundary (`false` in `controller-surfaces.ts`): a boundary
line per call would log every repeat the budget drops.

## Levels

`LOG_LEVEL` is a platform key: debug in development, info in production, error under vitest. Use
debug inside services for decision detail, warn for degraded behaviour that continues, and error
only for a failure someone has to fix.

## Reading production logs

The Grafana instance at `grafana.chidinweke.be` holds the Loki and Tempo data sources. With `gcx`
configured for it:

```bash
gcx datasources list
gcx logs query -d <loki-uid> '{service_name="followthrough"} |~ "mcpAuthorization|oauth"' --since 1h
gcx logs query -d <loki-uid> '{service_name="followthrough"} | detected_level="warn"' --since 1h
```
