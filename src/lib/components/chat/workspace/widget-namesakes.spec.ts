import { describe, expect, it } from 'vitest';
import type { ContextChip } from '$lib/models/chat';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { namesakeProject } from './widget-namesakes';

const entry = (id: number, title: string, projectName: string) => ({
	widget: widgetBuilder({ id: testWidgetId(id), title }),
	projectName
});
const widgets = [
	entry(1, 'Checklist', 'Household finances'),
	entry(2, 'Checklist', 'Acme rebrand'),
	entry(3, 'Savings simulator', 'Household finances')
];
const chip = (id: number, name: string): ContextChip => ({
	kind: 'widget',
	id: testWidgetId(id),
	name
});

describe('which widget chips name their project', () => {
	it('names the project of a widget whose name another widget shares', () => {
		expect(namesakeProject(chip(2, 'Checklist'), widgets)).toBe('Acme rebrand');
	});
	it('names none for a widget whose name is its own', () => {
		expect(namesakeProject(chip(3, 'Savings simulator'), widgets)).toBeUndefined();
	});
});
