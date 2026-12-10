import { AgentToolCatalogService } from '$lib/services/agent/tool-catalog';
const toolCatalogRules = new AgentToolCatalogService();
import { describe, expect, it } from 'vitest';
import { TOOL_RETRIEVAL_GOALS } from '../cases/tool-retrieval';
import { ALL_EVAL_CASES, SMOKE_CASE_IDS, groupBySection, selectEvalCases } from './case-catalog';

describe('eval case selection', () => {
	it('keeps every stable case id unique', () => {
		expect(new Set(ALL_EVAL_CASES.map((evalCase) => evalCase.id)).size).toBe(ALL_EVAL_CASES.length);
	});

	it('covers every long-tail tool with a retrieval goal', () => {
		const covered = new Set(TOOL_RETRIEVAL_GOALS.map((goal) => goal.expected));
		expect(
			toolCatalogRules
				.discoverable()
				.filter((tool) => !covered.has(tool.name))
				.map((tool) => tool.name)
		).toEqual([]);
	});

	it('selects every case in an exact section', () => {
		expect(selectEvalCases({ section: 'retrieval' }).map((evalCase) => evalCase.id)).toEqual([
			'retrieval-postgres-failover',
			'retrieval-cache-pressure',
			'retrieval-tls-expiry',
			'retrieval-hard-cache-pressure-with-leak-distractor',
			'retrieval-hard-certificate-with-secret-distractor',
			'retrieval-hard-failover-negative-evidence'
		]);
	});

	it('selects one exact stable case id', () => {
		expect(
			selectEvalCases({ caseId: 'retrieval-cache-pressure' }).map((evalCase) => evalCase.id)
		).toEqual(['retrieval-cache-pressure']);
	});

	// Tuning reads failures from the tuning split only; the held-out split must stay unread.
	it('selects the widget authoring cases of one split', () => {
		expect(
			selectEvalCases({ section: 'widget-authoring', split: 'held_out' }).map(
				(evalCase) => evalCase.id
			)
		).toEqual([
			'widget-guide-playbook',
			'widget-guide-english-note-dutch-request',
			'widget-guide-keyed-by-station-number',
			'widget-guide-edit-replace-section',
			'widget-guide-edit-section-columns',
			'widget-guide-playbook-mcp'
		]);
	});

	it('rejects an unknown section', () => {
		expect(() => selectEvalCases({ section: 'retrievel' })).toThrow('Unknown EVAL_SECTION');
	});

	it('rejects an unknown case id', () => {
		expect(() => selectEvalCases({ caseId: 'retrieval-missing' })).toThrow('Unknown EVAL_CASE');
	});

	it('rejects selectors whose intersection contains no cases', () => {
		expect(() =>
			selectEvalCases({ section: 'retrieval', caseId: 'effect-todo-persisted' })
		).toThrow('matched zero cases');
	});

	it('keeps the explicit smoke case set unchanged', () => {
		expect(selectEvalCases({ profile: 'smoke' }).map((evalCase) => evalCase.id)).toEqual(
			ALL_EVAL_CASES.filter((evalCase) => SMOKE_CASE_IDS.has(evalCase.id)).map(
				(evalCase) => evalCase.id
			)
		);
	});
});

describe('eval section grouping', () => {
	it('marks a section run as the whole section', () => {
		expect(
			groupBySection(selectEvalCases({ section: 'retrieval' })).map(({ section, whole }) => ({
				section,
				whole
			}))
		).toEqual([{ section: 'retrieval', whole: true }]);
	});

	it('marks one case of a larger section as partial', () => {
		expect(
			groupBySection(selectEvalCases({ caseId: 'retrieval-cache-pressure' })).map(
				({ section, whole }) => ({ section, whole })
			)
		).toEqual([{ section: 'retrieval', whole: false }]);
	});

	it('marks no section of the smoke profile as whole', () => {
		expect(
			groupBySection(selectEvalCases({ profile: 'smoke' })).filter(({ whole }) => whole)
		).toEqual([]);
	});
});
