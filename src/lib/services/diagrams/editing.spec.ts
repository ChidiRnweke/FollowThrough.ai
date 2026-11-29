import { describe, expect, it } from 'vitest';
import { ValidationError } from '$lib/errors';
import { diagramEtag } from '$lib/models/diagrams';
import { drawioBuilder } from '$lib/testing/diagrams/fakes/in-memory-diagram-skills';
import { testNow } from '$lib/testing/workspace/fixtures/domain-builders';
import { DiagramRuleService } from './editing';

/** A write that keeps a drawing a drawing, as almost every write does. */
const drawing = { before: 3, after: 3 };

it('preserves publication state when restoring an untitled revision as a draft', () => {
	const current = drawioBuilder({ currentRevision: 4, publishedRevision: 2, title: 'Later title' });
	const result = new DiagramRuleService().prepare(
		current,
		{
			kind: 'restore',
			revision: { source: current.source, searchableText: current.searchableText }
		},
		diagramEtag(current.id, current.currentRevision),
		testNow,
		drawing
	);
	expect(result).toEqual({
		kind: 'write',
		write: {
			diagram: { ...current, title: undefined, currentRevision: 5, updatedAt: testNow },
			expectedRevision: 4,
			expectedPublishedRevision: 2
		}
	});
});

it('does not treat an unchanged unpublished draft as an already completed publication', () => {
	expect(
		new DiagramRuleService().revision(
			{ kind: 'publish', baseMatches: false, contentChanged: false },
			{ currentRevision: 4, publishedRevision: 2 }
		)
	).toEqual({ kind: 'conflict' });
});

it('keeps the original preview on a completed publication retry', () => {
	const current = drawioBuilder({
		currentRevision: 4,
		publishedRevision: 4,
		renderedSvg: '<svg>original</svg>'
	});
	expect(
		new DiagramRuleService().prepare(
			current,
			{
				kind: 'publish',
				source: current.source,
				searchableText: current.searchableText,
				renderedSvg: '<svg>different</svg>'
			},
			diagramEtag(current.id, 3),
			testNow,
			drawing
		)
	).toEqual({ kind: 'unchanged', diagram: current });
});

describe('an empty page replacing a drawing', () => {
	const current = drawioBuilder({ currentRevision: 4, publishedRevision: 4 });
	const blank =
		'<mxfile><diagram id="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
	const write = (
		change: Parameters<DiagramRuleService['prepare']>[1],
		drawn: { before: number; after: number }
	) =>
		new DiagramRuleService().prepare(
			current,
			change,
			diagramEtag(current.id, current.currentRevision),
			testNow,
			drawn
		);

	it('is refused for a save, a publication and a restore alike', () => {
		const erasing = { before: 3, after: 0 };
		const attempts = [
			() => write({ kind: 'save', source: blank, searchableText: '' }, erasing),
			() =>
				write(
					{ kind: 'publish', source: blank, searchableText: '', renderedSvg: '<svg/>' },
					erasing
				),
			() => write({ kind: 'restore', revision: { source: blank, searchableText: '' } }, erasing)
		];
		expect(
			attempts.map((attempt) => {
				try {
					attempt();
					return 'written';
				} catch (error) {
					return error instanceof ValidationError ? error.message : 'other failure';
				}
			})
		).toEqual(
			Array(3).fill(
				'An empty page cannot replace this diagram. Undo the change, or move the diagram to the trash.'
			)
		);
	});

	it('is allowed when the diagram already drew nothing', () => {
		expect(
			write({ kind: 'save', source: blank, searchableText: '' }, { before: 0, after: 0 }).kind
		).toBe('write');
	});
});
