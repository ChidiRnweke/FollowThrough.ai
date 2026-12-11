import { describe, expect, it } from 'vitest';
import type { ContextChip } from '$lib/models/chat';
import { testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import { testNoteId } from '$lib/testing/workspace/fixtures/domain-builders';
import { openedToChange, promptWithoutChip, widgetBeingChanged } from './widget-focus';

const savings = testWidgetId(1);
const chip: ContextChip = { kind: 'widget', id: savings, name: 'Savings simulator' };
const keyOf = (value: Pick<ContextChip, 'kind' | 'id'>) => `${value.kind}:${value.id}`;
const titles = (id: string) => (id === savings ? 'Savings simulator' : undefined);

describe('which widget a chat is about changing', () => {
	it('is the widget "Change with agent" pinned to the chat', () => {
		expect(
			widgetBeingChanged(
				{ opened: true, chips: [chip], dismissed: undefined, openResource: undefined },
				keyOf,
				titles
			)
		).toEqual({ id: savings, title: 'Savings simulator' });
	});
	it('is none for a widget only mentioned as context', () => {
		expect(
			widgetBeingChanged(
				{ opened: false, chips: [chip], dismissed: undefined, openResource: undefined },
				keyOf,
				titles
			)
		).toBeUndefined();
	});
	it('is the open widget while its chip travels along', () => {
		expect(
			widgetBeingChanged(
				{
					opened: false,
					chips: [],
					dismissed: undefined,
					openResource: { kind: 'widget', id: savings }
				},
				keyOf,
				titles
			)
		).toEqual({ id: savings, title: 'Savings simulator' });
	});
	it('is none once the person takes the widget chip away', () => {
		expect(
			widgetBeingChanged(
				{
					opened: false,
					chips: [],
					dismissed: keyOf(chip),
					openResource: { kind: 'widget', id: savings }
				},
				keyOf,
				titles
			)
		).toBeUndefined();
	});
	it('is none for a widget no longer in the workspace', () => {
		expect(
			widgetBeingChanged(
				{
					opened: false,
					chips: [],
					dismissed: undefined,
					openResource: { kind: 'widget', id: testWidgetId(9) }
				},
				keyOf,
				titles
			)
		).toBeUndefined();
	});
});

describe('whether a chat was opened to change a widget', () => {
	it('is so when "Change with agent" handed it the widget', () => {
		expect(openedToChange({ prompt: 'Change this widget so that', chips: [chip] })).toBe(true);
	});
	it('is not so for a chat opened any other way, whatever tab is in focus', () => {
		expect(openedToChange(undefined)).toBe(false);
	});
});

describe('the prompt left when the widget chip is taken away', () => {
	const handoff = { prompt: 'Change this widget so that', chips: [chip] };

	it('goes with the chip while it stands as "Change with agent" wrote it', () => {
		expect(promptWithoutChip(' Change this widget so that', chip, handoff, keyOf)).toBe('');
	});
	it('stays once the person has written their own words into it', () => {
		expect(
			promptWithoutChip('Change this widget so that the deposit is 400', chip, handoff, keyOf)
		).toBe('Change this widget so that the deposit is 400');
	});
	it('stays when the chip taken away is not the one the prompt was written for', () => {
		const other: ContextChip = { kind: 'note', id: testNoteId(1), name: 'Planning note' };
		expect(promptWithoutChip('Change this widget so that', other, handoff, keyOf)).toBe(
			'Change this widget so that'
		);
	});
});
