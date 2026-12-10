---
title: 'ADR 0056: Root each Phoenix unit in its own trace and link it to its caller'
description: An agent turn, an inline suggestion or an indexing pass is the root of its own trace. It links to the controller span that started it, which only Tempo receives.
---

## Status

Accepted. Amends [ADR 0024](../0024-trace-each-agent-run-from-the-user-action-to-the-saved-result/):
the user action, the agent run and its turns are no longer one trace. They are linked traces.

## Context

ADR 0024 chose one trace from the click to the saved result. Every controller call opens a
boundary span, and an agent turn parented to the span of the call that submitted its run.

The collector sends a span to Phoenix only when it carries an OpenInference kind (ADR 0029,
ADR 0030). The boundary span carries none, so Phoenix never receives it. Every span below it then
had a parent Phoenix did not know. On 2026-12-10, 0 of 1,658 spans in the production Phoenix
project had an empty parent. Phoenix starts its Root Spans filter, its trace list and its
sessions from such spans, so:

- the Root Spans filter showed nothing;
- each session showed no first input, no last output and no turns;
- the trace list showed a lone `embedding.batch` per indexed source and an `inline.suggestion`
  without its root;
- the SDK's `Agent workflow` span was a sibling of `agent.turn`, not its child, so the model and
  tool spans carried no session or user.

## Decision

- A unit is work an operator reads as one thing: an agent turn, a diagram turn, an inline
  suggestion, an indexing pass, a promise extraction, a relationship or reference discovery, an
  attachment extraction. A unit is the root of its own trace. It links to the span that was
  active when it started and records that span's trace id as `followthrough.caller.trace_id`; the
  open span records a `followthrough.unit` event with the unit's trace id.
- A span that reaches Phoenix has another such span as its parent, or no parent. A step inside a
  unit (a model call, an embedding batch, a rerank) is a child of the unit; outside a unit it is
  not traced. A controller boundary span inside a unit is a leaf.
- A conversation turn is always a root, because Phoenix builds a session from root spans. Each
  turn of an agent run is its own trace. A turn that resumes a parked run links to the turn that
  parked it, keeps the same `session.id` and `metadata.runId`, and records the decisions it
  resumed on as its input. The run's stored traceparent names the span the next turn links to.
- The harness starts the SDK run inside the turn, so the SDK's trace is a child of `agent.turn`
  and carries its session and user.
- An indexing pass of the worker is one trace with a span per source and the source's embedding
  batches below it.

## Consequences

- Phoenix shows one root per trace, sessions with their turns, and the final answer of a run
  that parked for approval.
- One user action that runs an agent is several traces: the request in Tempo, and one Phoenix
  trace per turn. Links and `followthrough.caller.trace_id` join them; neither backend draws them
  as one tree.
- A run parked before this decision stores its submission's span. Its resumed turn links to that
  span; nothing is migrated.
- A model step outside a unit, such as the rerank of a palette search, is not in Phoenix. It
  reaches Tempo only as its service span.

## Evidence

- `src/lib/server/infrastructure/telemetry/tracing.ts` holds the rule: `traceWorkflow`,
  `traceOperation`, `traceBoundary` and `agentTurnTracer`.
- `src/lib/server/infrastructure/telemetry/trace-roots.spec.ts` applies the collector's filter
  to what each unit exports and checks that each trace has one root and no orphan.
- `docs/architecture/observability.md` lists the units and what each root carries.
