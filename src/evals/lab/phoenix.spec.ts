import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { experimentName, suiteConfig } from './phoenix';

const revision = { sha: '6c19a1b5e2d4', dirty: false };
const section = {
	section: 'memory',
	description: 'Memory evals.',
	revision,
	acceptanceCriteria: [],
	metadata: { runId: 'run-1' }
};

describe('Phoenix suite configuration', () => {
	const previousHost = process.env.PHOENIX_HOST;
	beforeEach(() => {
		process.env.PHOENIX_HOST = 'https://phoenix.example.test';
	});
	afterEach(() => {
		if (previousHost === undefined) delete process.env.PHOENIX_HOST;
		else process.env.PHOENIX_HOST = previousHost;
	});

	it('records a whole section into its own dataset with the commit it ran', () => {
		expect(suiteConfig({ ...section, wholeSection: true })).toMatchObject({
			datasetName: 'followthrough-agent/memory',
			dryRun: false,
			metadata: { section: 'memory', commit: '6c19a1b5e2d4', dirty: false, runId: 'run-1' }
		});
	});

	it('keeps a partial section out of Phoenix so its dataset keeps every case', () => {
		expect(suiteConfig({ ...section, wholeSection: false }).dryRun).toBe(true);
	});
});

describe('experiment names', () => {
	it('say when, which profile, which model and which code ran', () => {
		expect(
			experimentName({
				startedAt: new Date('2026-12-10T21:40:12.000Z'),
				profile: 'gate',
				model: 'openai/gpt-5.6-luna',
				revision: { sha: '6c19a1b5e2d4', dirty: true }
			})
		).toBe('2026-12-10 21:40Z · gate · gpt-5.6-luna · 6c19a1b+dirty');
	});
});
