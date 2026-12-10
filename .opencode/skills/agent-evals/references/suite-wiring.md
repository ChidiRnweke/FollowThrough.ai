# Suite wiring

How cases become a dataset you can slice, run, and gate. Backend-agnostic in principle; the shape below is what this repo's Phoenix client expects, but the decisions carry over.

## One suite per section, one dataset per suite

Cases are grouped into sections (`memory`, `widgets`, `tool-retrieval`, …). Each section registers into its **own suite and its own dataset** (`followthrough-agent/<section>`). A run of a section is one experiment over that dataset, so the same examples line up run after run and model after model.

The client syncs a suite by replacing the dataset's current version with exactly the examples the suite declared. Two rules follow:

- **Never share a dataset between suites.** They overwrite each other, and the dataset holds only whichever ran last.
- **Record only whole sections.** A run that selects part of a section (a smoke profile, `EVAL_CASE`) would drop the unselected cases from the dataset, so it runs without Phoenix. A `-t` filter is different: it still declares the whole section, so it records an experiment whose unselected cases show as missing runs.

`splits` keep each dataset filterable by archetype.

## Archetypes

A named capability with a stable id: `time_awareness`, `memory_adherence`, `parallel_execution`, `tool_calling`. Kept in one place (a `const` object) so the split tags and the annotation names cannot drift apart. They are the slice and the gate at once: filtering the suite by `time_awareness` selects exactly the annotation you gate on.

## Splits

Every case carries `splits: [archetype, ...tags]`. Tags are things like `negative`, `regression`, `retrieval`. The archetype is always first and is mirrored into metadata, because some dataset servers persist metadata but not splits — mirror it so the dataset stays sliceable either way.

## Case shape

A case is data plus a runner:

```ts
{
  id: 'stable-id',                       // upsert key across runs
  name: 'human readable, the test name',
  splits: ['time_awareness', 'negative'],
  input: { prompt: '...' },              // recorded as the dataset example input
  expected: { ... },                     // recorded as the reference output
  metadata: { observedAt, note },        // regression provenance
  run(lab) { /* seed, drive one turn, log output, log annotation, assert */ }
}
```

The `id` is what makes the dataset *accumulate*: the same id upserts its example across runs, so historical comparisons stay aligned. Repeated samples are Phoenix repetitions of one example (`repetitions` on the test), never extra examples with a `-sample-N` suffix: extra examples give a repeated run a different dataset from a single run.

## Registration and ordering

Register each section's cases into its suite. Order cases by cost so a broken catalog or subsystem surfaces in seconds rather than after the full suite:

- cheapest first (subsystem / deterministic lanes),
- then single-turn agent cases,
- then vague multi-intent and multi-turn cases.

## Running filtered

Filter by test name — the split names are also the annotation names, so `-t "time_awareness"` and the dataset filter select the same work. A filtered run produces no samples for the other archetypes, so:

- gates must not run for archetypes that produced no samples (a filtered run would report a wall of spurious failures that buries the one result the developer asked for);
- gates engage in CI or when explicitly enabled.

## Gating

Acceptance criteria are **pass rates over repetitions**, not "one sample passed". One run is a signal; a gate is a trend. `passRate(archetype, minRate)` counts annotations with score 1 and compares against the threshold. Newly-discovered variance should be gated at a rate below 1 rather than the case deleted — the red-to-green history is the point of a canary.

## Dry-run when no backend is configured

If no tracking endpoint is configured, the suite runs locally without uploading — the assertions still hold, the accumulation does not. That keeps a developer's exploratory run working offline while CI still records.

## Naming and provenance

An experiment is named `<UTC start> · <profile> · <model> · <commit>` (with `+dirty` for an uncommitted tree), and its metadata carries the model, judge, profile, section, commit and run id. Without these, two experiments are indistinguishable in the UI. The client would name the experiment after the dataset; the repo patches it (`patches/@arizeai__phoenix-client@6.14.0.patch`) to use the suite name.

## The model under test and the judge

- The **model under test** comes from an env override that defaults to the deployed configuration, so a bare run measures what production would use, and a sweep is the same suite under a different value.
- The **judge** is pinned separately and to a stronger model. Changing it changes every historical comparison, so it is a deliberate act.
