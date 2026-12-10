import { execFileSync } from 'node:child_process';
import { config as loadDotenv } from 'dotenv';
import type { AcceptanceCriterion, SuiteConfig } from '@arizeai/phoenix-client/vitest';
import type { AgentPayloadObject } from '$lib/models/agent/payload';
import { DEFAULT_GENERATION_MODEL, DEFAULT_LANGUAGE_MODEL_BASE_URL } from '$lib/server/config';

loadDotenv({ quiet: true });

/**
 * The Phoenix client reads `PHOENIX_HOST`, while this repo's OTel setup already
 * standardised on `PHOENIX_BASE_URL`. Bridge them rather than asking for the
 * same endpoint twice under two names.
 */
if (!process.env.PHOENIX_HOST && process.env.PHOENIX_BASE_URL)
	process.env.PHOENIX_HOST = process.env.PHOENIX_BASE_URL;

/**
 * This Phoenix instance is shared across applications, so everything the agent lab creates is
 * namespaced. Each eval section has its own dataset: a run of a section is an experiment over
 * it, so one section's results line up run after run and model after model.
 */
const DATASET_PREFIX = process.env.PHOENIX_DATASET ?? 'followthrough-agent';

const datasetName = (section: string): string => `${DATASET_PREFIX}/${section}`;

export const datasetDescription = (section: string, question: string): string =>
	`FollowThrough agent evals · ${section}. ${question} One example per case; each experiment is one run of this section.`;

/** The code a run evaluated. A dirty tree is recorded as such, never as the commit it started from. */
export interface SourceRevision {
	readonly sha: string;
	readonly dirty: boolean;
}

export const sourceRevision = (): SourceRevision => ({
	sha: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
	dirty: execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() !== ''
});

/**
 * Phoenix lists experiments by name, so the name says when, under which profile, with which
 * model and on which code. The client names an experiment after its suite only through
 * `patches/@arizeai__phoenix-client@6.14.0.patch`; unpatched, it uses the dataset name.
 */
export const experimentName = (run: {
	readonly startedAt: Date;
	readonly profile: string;
	readonly model: string;
	readonly revision: SourceRevision;
}): string =>
	[
		`${run.startedAt.toISOString().slice(0, 16).replace('T', ' ')}Z`,
		run.profile,
		run.model.split('/').at(-1),
		`${run.revision.sha.slice(0, 7)}${run.revision.dirty ? '+dirty' : ''}`
	].join(' · ');

/** The model under evaluation. A sweep is the same suite under a different value. */
export const evalModel = (): string =>
	process.env.EVAL_MODEL ?? process.env.OPENROUTER_DEFAULT_MODEL ?? DEFAULT_GENERATION_MODEL;

/**
 * The judge is pinned separately from the model under test, and to a stronger
 * model than the default subject: a judge no better than the system it grades
 * cannot reliably catch that system's mistakes. Changing it changes every
 * historical comparison, so it should be a deliberate act.
 */
export const judgeModel = (): string => process.env.EVAL_JUDGE_MODEL ?? 'deepseek/deepseek-v4-pro';

export const openRouterBaseUrl = (): string =>
	process.env.OPENROUTER_BASE_URL ?? DEFAULT_LANGUAGE_MODEL_BASE_URL;

/** Phoenix tracking is skipped unless an endpoint is actually configured. */
export const phoenixConfigured = (): boolean => Boolean(process.env.PHOENIX_HOST);

/** Gate a capability on the pass rate across repetitions rather than one sample. */
export const passRate = (annotationName: string, minPassRate = 1): AcceptanceCriterion => ({
	annotationName,
	metric: 'passRate',
	passFn: (annotation) => annotation.score === 1,
	minPassRate
});

/**
 * Suite configuration for one section. A partial selection of a section runs without Phoenix:
 * the client replaces a dataset's examples with the ones a suite declares, so recording it
 * would drop the section's other cases from the dataset.
 */
export const suiteConfig = (options: {
	readonly section: string;
	readonly description: string;
	readonly wholeSection: boolean;
	readonly revision: SourceRevision;
	readonly acceptanceCriteria: AcceptanceCriterion[];
	readonly metadata: AgentPayloadObject;
}): SuiteConfig => ({
	datasetName: datasetName(options.section),
	description: options.description,
	metadata: {
		model: evalModel(),
		judgeModel: judgeModel(),
		section: options.section,
		commit: options.revision.sha,
		dirty: options.revision.dirty,
		...options.metadata
	},
	dryRun: !phoenixConfigured() || !options.wholeSection,
	// Gates are for recorded baselines and CI, not for exploratory runs. A
	// filtered run (`-t "memory"`) produces no samples for the other archetypes,
	// and gating those would report a wall of spurious failures that buries the
	// one result the developer actually asked for.
	...(gatingEnabled() ? { acceptanceCriteria: options.acceptanceCriteria } : {})
});

/** Acceptance gating: on in CI, or locally with `EVAL_GATE=1`. */
export const gatingEnabled = (): boolean =>
	process.env.EVAL_GATE === '1' || process.env.CI === 'true';
