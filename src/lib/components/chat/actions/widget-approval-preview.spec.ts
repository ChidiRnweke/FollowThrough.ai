import { describe, expect, it } from 'vitest';
import { widgetTemplates } from '$lib/models/widgets';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import { approvalPreview, askAgainMessage } from './tool-approval-preview';

const tick = JSON.stringify([{ op: 'replace', path: '/items/0/done', value: true }]);

const savings = () =>
	widgetBuilder({
		title: 'Savings simulator',
		layout: widgetTemplates.savings.layout,
		data: widgetTemplates.savings.data
	});

const createWidget = (layout: string, data = '{}') =>
	approvalPreview(
		'create_widget',
		{ title: 'Critical-path simulator', layout, data },
		{ kind: 'none' }
	);

describe('widget approval preview', () => {
	it('shows a data edit as the widget before and after', () => {
		const preview = approvalPreview(
			'edit_widget_data',
			{ widgetId: testWidgetId(), expectedDataRevision: 1, patch: tick },
			{ kind: 'widget', widget: widgetBuilder(), saved: widgetBuilder() }
		);
		expect(
			preview.kind === 'widget' &&
				preview.change.kind === 'edited' && [
					preview.change.before.dataRevision,
					preview.change.after.dataRevision
				]
		).toEqual([1, 2]);
	});
	it('names each value a data edit moves by the label the widget shows for it', () => {
		const preview = approvalPreview(
			'edit_widget_data',
			{
				widgetId: testWidgetId(),
				expectedDataRevision: 1,
				patch: JSON.stringify([
					{ op: 'replace', path: '/monthly', value: 400 },
					{ op: 'replace', path: '/years', value: 15 }
				])
			},
			{ kind: 'widget', widget: savings(), saved: savings() }
		);
		expect(
			preview.kind === 'widget' && preview.change.kind === 'edited' && preview.change.changes
		).toMatchObject([
			{ kind: 'changed', label: 'Monthly deposit', from: '250', to: '400' },
			{ kind: 'changed', label: 'Years', from: '20', to: '15' }
		]);
	});
	it('refuses an edit made against an older revision, keeping the stale message', () => {
		const preview = approvalPreview(
			'edit_widget_data',
			{ widgetId: testWidgetId(), expectedDataRevision: 1, patch: tick },
			{
				kind: 'widget',
				widget: widgetBuilder({ dataRevision: 4 }),
				saved: widgetBuilder({ dataRevision: 4 })
			}
		);
		expect(
			preview.kind === 'widget' && preview.change.kind === 'refused' && preview.change.reason
		).toBe("The widget's data changed since the agent read it, so this edit would be refused.");
	});
	it('shows a created widget as it would be saved, with what it contains', () => {
		const preview = approvalPreview(
			'create_widget',
			{
				title: 'Savings simulator',
				layout: JSON.stringify(widgetTemplates.savings.layout),
				data: JSON.stringify(widgetTemplates.savings.data)
			},
			{ kind: 'none' }
		);
		expect(
			preview.kind === 'widget' && preview.change.kind === 'created' && preview.change.contents
		).toBe('4 inputs, 2 figures, a chart and a table');
	});
	it('refuses a layout outside the catalog with a reason a person can read', () => {
		const preview = createWidget(
			JSON.stringify({ root: 'a', elements: { a: { type: 'Timeline', props: {}, children: [] } } })
		);
		expect(
			preview.kind === 'widget' &&
				preview.change.kind === 'refused' && {
					reason: preview.change.reason,
					problems: preview.change.problems
				}
		).toEqual({
			reason:
				"The agent's widget uses “Timeline”, which widgets cannot show yet, so it cannot be added as written.",
			problems: ['/layout/elements/a/type: Timeline is not in the widget catalog']
		});
	});
	it('refuses a layout that is not complete JSON without quoting the parser as the reason', () => {
		const preview = createWidget('{"root": "a", "elements": {');
		expect(
			preview.kind === 'widget' && preview.change.kind === 'refused' && preview.change.reason
		).toBe("The agent's widget layout is cut off or garbled, so it cannot be added as written.");
	});
	it("states a fault the widget inspection finds in the inspection's own words", () => {
		const preview = createWidget(
			JSON.stringify({
				root: 'a',
				elements: { a: { type: 'Text', props: { text: { $state: '/nothing' } }, children: [] } }
			})
		);
		expect(
			preview.kind === 'widget' &&
				preview.change.kind === 'refused' &&
				preview.change.reason.startsWith('`/nothing` reads `nothing`')
		).toBe(true);
	});
	it("asks the agent again with the check's own words", () => {
		const preview = createWidget(
			JSON.stringify({ root: 'a', elements: { a: { type: 'Timeline', props: {}, children: [] } } })
		);
		expect(
			preview.kind === 'widget' &&
				preview.change.kind === 'refused' &&
				askAgainMessage(preview.change)
		).toBe(
			[
				'The widget check refused this widget before the user could approve it. What the check found:',
				'/layout/elements/a/type: Timeline is not in the widget catalog',
				'Fix these problems and propose the widget again.'
			].join('\n')
		);
	});
	it('is not sure of a stale edit while the newer copy is a change of its own not yet saved', () => {
		const preview = approvalPreview(
			'edit_widget_data',
			{ widgetId: testWidgetId(), expectedDataRevision: 1, patch: tick },
			{
				kind: 'widget',
				widget: widgetBuilder({ dataRevision: 2 }),
				saved: widgetBuilder({ dataRevision: 1 })
			}
		);
		expect(
			preview.kind === 'widget' && preview.change.kind === 'refused' && preview.change.certainty
		).toBe('unsaved');
	});
	it('does not judge an edit made against a newer revision than this device holds', () => {
		const preview = approvalPreview(
			'edit_widget_data',
			{ widgetId: testWidgetId(), expectedDataRevision: 2, patch: tick },
			{
				kind: 'widget',
				widget: widgetBuilder({ dataRevision: 1 }),
				saved: widgetBuilder({ dataRevision: 1 })
			}
		);
		expect(preview.kind === 'widget' && preview.change.kind).toBe('unchecked');
	});
	it('says the widget is not here yet when the device has no copy', () => {
		const preview = approvalPreview(
			'edit_widget_layout',
			{ widgetId: testWidgetId(), expectedLayoutRevision: 1, patch: tick },
			{ kind: 'none' }
		);
		expect(preview.kind === 'widget' && preview.change.kind).toBe('unavailable');
	});
});
