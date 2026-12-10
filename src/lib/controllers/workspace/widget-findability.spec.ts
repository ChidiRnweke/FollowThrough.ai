import { describe, expect, it } from 'vitest';
import type { WorkspaceRecord } from '$lib/models/workspace-records';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import { widgetTemplates } from '$lib/models/widgets';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import {
	projectBuilder,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';

const { workspaceRecordIdentity, workspaceResourceKey } = new WorkspaceCommandRulesService();

const household = projectBuilder({ id: testProjectId(1), name: 'Household finances' });
const rebrand = projectBuilder({ id: testProjectId(2), name: 'Acme rebrand' });
const archived = projectBuilder({ id: testProjectId(3), name: 'Old', archivedAt: testNow });

/** Two same-named checklists in two projects, a status board, and widgets that must not show. */
const views = () => {
	const records: WorkspaceRecord[] = [
		{ type: 'projects', value: household },
		{ type: 'projects', value: rebrand },
		{ type: 'projects', value: archived },
		{ type: 'widgets', value: widgetBuilder({ id: testWidgetId(1), projectId: household.id }) },
		{ type: 'widgets', value: widgetBuilder({ id: testWidgetId(2), projectId: rebrand.id }) },
		{
			type: 'widgets',
			value: widgetBuilder({
				id: testWidgetId(3),
				projectId: household.id,
				title: 'Launch status',
				layout: widgetTemplates.status.layout,
				data: widgetTemplates.status.data
			})
		},
		{
			type: 'widgets',
			value: widgetBuilder({ id: testWidgetId(4), projectId: household.id, archivedAt: testNow })
		},
		{ type: 'widgets', value: widgetBuilder({ id: testWidgetId(5), projectId: archived.id }) }
	];
	return createWorkspaceViews(
		new Map(
			records.map((record) => [workspaceResourceKey(workspaceRecordIdentity(record)), record])
		)
	);
};

const literal = (text: string) => ({ text, regex: false, caseSensitive: false });
const hitsOf = (result: ReturnType<ReturnType<typeof views>['findWidgets']>) =>
	result.kind === 'hits' ? result.hits : [];

describe('finding widgets on this device', () => {
	it('names the project of each same-named widget', () => {
		expect(
			hitsOf(views().findWidgets(literal('checklist'))).map((hit) => [
				hit.widget.id,
				hit.projectName
			])
		).toEqual([
			[testWidgetId(1), 'Household finances'],
			[testWidgetId(2), 'Acme rebrand']
		]);
	});
	it('finds a widget by what it shows and says which line matched', () => {
		expect(
			hitsOf(views().findWidgets(literal('at risk'))).map((hit) => [hit.widget.title, hit.match])
		).toEqual([['Launch status', { kind: 'content', line: 'At risk' }]]);
	});
	it('searches a project gallery by content as well as by name', () => {
		expect(
			views()
				.widgets(household.id, 'second step')
				.map((widget) => widget.id)
		).toEqual([testWidgetId(1)]);
	});
	it('reads a regular expression as note search does, escapes and all', () => {
		expect(
			hitsOf(views().findWidgets({ text: 'second\\ step', regex: true, caseSensitive: false })).map(
				(hit) => hit.widget.id
			)
		).toEqual([testWidgetId(1), testWidgetId(2)]);
	});
	it('reports a pattern that does not compile instead of finding nothing', () => {
		expect(views().findWidgets({ text: 'step(', regex: true, caseSensitive: false }).kind).toBe(
			'failure'
		);
	});
});
