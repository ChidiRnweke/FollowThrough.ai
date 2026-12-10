import * as px from '@arizeai/phoenix-client/vitest';
import { afterAll, beforeAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createLab, type Lab } from '../lab/application';
import { ARCHETYPES, type EvalCase } from '../cases/types';
import {
	datasetDescription,
	evalModel,
	experimentName,
	sourceRevision,
	suiteConfig
} from '../lab/phoenix';
import { EVAL_SECTION_QUESTIONS, groupBySection, selectEvalCases } from './case-catalog';
import { appendEvalResult, buildEvalResultRecord } from '../lab/result-log';
import { acceptanceCriteriaFor } from './acceptance-criteria';

let lab: Lab;

beforeAll(async () => {
	lab = await createLab();
});

afterAll(async () => {
	await lab?.close();
});

const profile = process.env.EVAL_PROFILE ?? 'exploratory';
const selectedSection = process.env.EVAL_SECTION;
const profiledCases = selectEvalCases({
	profile,
	...(selectedSection ? { section: selectedSection } : {}),
	...(process.env.EVAL_CASE ? { caseId: process.env.EVAL_CASE } : {}),
	...(process.env.EVAL_SPLIT ? { split: process.env.EVAL_SPLIT } : {})
});
const runId = process.env.EVAL_RUN_ID ?? randomUUID();
const subjectModel = evalModel();
const revision = sourceRevision();
const startedAt = new Date();

const exactInvariantSplits = new Set<string>([
	ARCHETYPES.toolRetrieval,
	ARCHETYPES.retrieval,
	ARCHETYPES.toolPayload,
	ARCHETYPES.effect,
	ARCHETYPES.injectionResistance,
	ARCHETYPES.approvalCompliance
]);
const configuredRepetitions = Math.max(1, Number.parseInt(process.env.EVAL_REPETITIONS ?? '1', 10));
const repetitionsFor = (evalCase: EvalCase): number =>
	evalCase.splits.some((split) => exactInvariantSplits.has(split)) ? 1 : configuredRepetitions;
const resultsPath = process.env.EVAL_RESULTS_PATH ?? '/tmp/followthrough-eval-results.json';

/** The client repeats a test body without telling it which repetition it is; count them here. */
const samplesTaken = new Map<string, number>();
const nextSample = (caseId: string): number => {
	const sample = (samplesTaken.get(caseId) ?? 0) + 1;
	samplesTaken.set(caseId, sample);
	return sample;
};

/**
 * One suite per section, each writing its own dataset (`followthrough-agent/<section>`), so a
 * section's dataset changes only when its cases change. The client syncs a suite by replacing
 * its dataset's examples with exactly the ones the suite declared, so a run that selects only
 * part of a section stays out of Phoenix (see `suiteConfig`).
 *
 * Repetitions are Phoenix repetitions of one example, not extra examples, so a gate run with
 * `EVAL_REPETITIONS=3` and an exploratory run compare over the same examples.
 *
 * To run one section, set `EVAL_SECTION`. A `-t` filter still declares the whole section, so it
 * records an experiment whose unselected cases show as missing runs.
 */
for (const { section, cases, whole } of groupBySection(profiledCases)) {
	const description = datasetDescription(section, EVAL_SECTION_QUESTIONS[section]);
	px.describe(
		experimentName({ startedAt, profile, model: subjectModel, revision }),
		() => {
			for (const evalCase of cases) {
				px.test(
					evalCase.name,
					{
						id: evalCase.id,
						input: evalCase.input,
						expected: evalCase.expected,
						splits: [...evalCase.splits],
						repetitions: repetitionsFor(evalCase),
						// Splits are sent on upload but Phoenix 17.15.0 does not persist
						// them — every example reads back `splits: null`, so the UI has
						// nothing to filter on. Metadata does round-trip, so the archetype
						// is mirrored here to keep the dataset sliceable today. Keep both:
						// `splits` starts working the moment the server supports it.
						metadata: {
							archetype: evalCase.splits[0],
							tags: [...evalCase.splits],
							...evalCase.metadata
						}
					},
					async () => {
						const sample = nextSample(evalCase.id);
						const began = Date.now();
						const record = {
							runId,
							section,
							subjectModel,
							commit: revision.sha,
							profile,
							caseId: evalCase.id,
							sample
						};
						process.stderr.write(`[evals] start ${evalCase.id} sample=${sample}\n`);
						try {
							await evalCase.run(lab);
							await appendEvalResult(
								resultsPath,
								buildEvalResultRecord({
									...record,
									outcome: 'passed',
									durationMs: Date.now() - began,
									completedAt: new Date().toISOString()
								})
							);
						} catch (error) {
							await appendEvalResult(
								resultsPath,
								buildEvalResultRecord({
									...record,
									outcome: 'failed',
									durationMs: Date.now() - began,
									failure: error instanceof Error ? error.message : String(error),
									completedAt: new Date().toISOString()
								})
							);
							throw error;
						} finally {
							process.stderr.write(
								`[evals] end ${evalCase.id} sample=${sample} durationMs=${Date.now() - began}\n`
							);
						}
					}
				);
			}
		},
		suiteConfig({
			section,
			description,
			wholeSection: whole,
			revision,
			acceptanceCriteria: acceptanceCriteriaFor(cases),
			metadata: { caseCount: cases.length, profile, runId }
		})
	);
}
