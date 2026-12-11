import { describe, expect, it } from 'vitest';
import { agentPreferencesBuilder } from '$lib/testing/workspace/fixtures/domain-builders';
import { noteBuilder } from '$lib/testing/workspace/fixtures/domain-builders';
import type { AgentPayloadObject } from '$lib/models/agent/payload';
import type { NoteChangeReview } from '$lib/models/notes';
import { approvalPreview, bundleApproveLabel, type WidgetRefusal } from './tool-approval-preview';

const note = noteBuilder({
	title: 'Release',
	document: {
		type: 'doc',
		content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Monday' }] }]
	}
});
const review: NoteChangeReview = {
	kind: 'prepared',
	change: {
		noteId: note.id,
		base: { revision: 1, title: note.title, document: note.document },
		result: {
			document: {
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Tuesday' }] }]
			},
			plainText: 'Tuesday'
		},
		operation: { kind: 'replace' }
	}
};

describe('Previewing the saved note review', () => {
	it.each(['save_skill', 'edit_skill'])('shows the stored skill change for %s', (name) => {
		expect(approvalPreview(name, {}, { kind: 'note_review', review })).toMatchObject({
			kind: 'note',
			change: {
				kind: 'prepared',
				title: 'Release',
				revision: 1,
				body: { base: note.document, candidate: review.change.result.document }
			}
		});
	});
	it.each(['save_skill', 'edit_skill'])(
		'requires a saved review before displaying a %s approval',
		(name) => {
			expect(approvalPreview(name, {}, { kind: 'none' })).toMatchObject({
				kind: 'note',
				change: { kind: 'failure' }
			});
		}
	);
	it('renders the prepared pair and revision without loading a current note', () => {
		const preview = approvalPreview(
			'save_note',
			{ noteId: note.id, markdown: 'Different text' },
			{ kind: 'note_review', review }
		);
		expect(preview).toMatchObject({
			kind: 'note',
			change: {
				kind: 'prepared',
				title: 'Release',
				revision: 1,
				body: { base: note.document, candidate: review.change.result.document }
			}
		});
	});
	it('does not rerun targeted edits while rendering a review', () => {
		expect(
			approvalPreview(
				'edit_note',
				{ noteId: note.id, edits: [{ oldText: 'missing', newText: 'Different' }] },
				{ kind: 'note_review', review }
			)
		).toMatchObject({
			kind: 'note',
			change: { body: { candidate: review.change.result.document } }
		});
	});
	it('shows explicit preparation failures', () => {
		expect(
			approvalPreview(
				'edit_note',
				{},
				{ kind: 'note_review', review: { kind: 'failure', problems: ['Anchor was not found.'] } }
			)
		).toMatchObject({ kind: 'note', change: { problems: ['Anchor was not found.'] } });
	});
	it('requires fresh review for legacy calls instead of inventing a before-image', () => {
		expect(approvalPreview('save_note', { markdown: 'New' }, { kind: 'none' })).toMatchObject({
			kind: 'note',
			change: {
				kind: 'failure',
				problems: ['This approval has no saved review. Reject this call and request a new review.']
			}
		});
	});
	it('leaves unrelated tools on their argument presentation', () => {
		expect(approvalPreview('create_todo', { title: 'Renew certs' }, { kind: 'none' })).toEqual({
			kind: 'arguments'
		});
	});
});

/**
 * "Default model: openai/gpt-5.6" cannot be approved on its own terms: it does not say
 * whether that is a change at all, let alone from what. The card holds the preferences in
 * force, so the question it asks can name both sides.
 */
describe('reviewing a change to the settings the agent runs under', () => {
	const preferences = agentPreferencesBuilder({ defaultModel: 'openai/gpt-5.6' });

	const settings = (args: AgentPayloadObject) =>
		approvalPreview('update_agent_preferences', args, { kind: 'preferences', preferences });

	it('states the model being replaced alongside the one replacing it', () => {
		const preview = settings({ defaultModel: 'anthropic/claude-sonnet-4.5' });
		expect(preview.kind === 'settings' && preview.change.changes).toEqual([
			{ label: 'Default model', from: 'openai/gpt-5.6', to: 'anthropic/claude-sonnet-4.5' }
		]);
	});

	it('says so rather than pointing an arrow at itself when nothing would move', () => {
		const preview = settings({ defaultModel: 'openai/gpt-5.6' });
		expect(preview.kind === 'settings' && preview.change.notice).toBeDefined();
	});

	it('drops the fields already holding the proposed value', () => {
		const preview = settings({ defaultModel: 'openai/gpt-5.6', agentMaxTurns: 20 });
		expect(preview.kind === 'settings' && preview.change.changes.map((c) => c.label)).toEqual([
			'Agent max turns'
		]);
	});

	it('links to the tab that owns the field, not the settings page in general', () => {
		const preview = settings({ agentMaxTurns: 20 });
		expect(preview.kind === 'settings' && preview.change.settingsHref).toBe('/settings?tab=agents');
	});

	it('states a value with no stored counterpart on its own', () => {
		const preview = settings({ inlineModel: 'openai/gpt-5.6-mini' });
		expect(preview.kind === 'settings' && preview.change.changes[0]?.from).toBeUndefined();
	});
});

/**
 * The server decides; the browser only predicts. Approve answers every call of a bundle, so its
 * label says "will be refused" only of a refusal the server is bound to make, and of a predicted
 * one only what the card says: it did not pass the check here.
 */
describe('the Approve label of a bundle with refused calls', () => {
	const refusal = (certainty: WidgetRefusal['certainty']): WidgetRefusal => ({
		kind: 'refused',
		action: 'edit',
		title: 'Savings simulator',
		reason: 'The widget changed since the agent read it.',
		problems: ['The data is at revision 3; the agent read revision 2.'],
		certainty
	});

	it.each([
		[3, [], 'Approve all (3)'],
		[3, ['certain'], 'Approve 2 · 1 will be refused'],
		[3, ['predicted'], 'Approve all (3) · 1 did not pass the check'],
		[2, ['unsaved'], 'Approve all (2) · 1 did not pass the check'],
		[4, ['certain', 'predicted'], 'Approve 3 (1 did not pass the check) · 1 will be refused'],
		[5, ['certain', 'predicted'], 'Approve 4 (1 did not pass the check) · 1 will be refused'],
		[
			5,
			['certain', 'certain', 'unsaved'],
			'Approve 3 (1 did not pass the check) · 2 will be refused'
		],
		[2, ['certain', 'certain'], 'Approve anyway · all 2 will be refused']
	] as const)('of %i calls with refusals %j reads "%s"', (calls, certainties, label) => {
		expect(bundleApproveLabel(calls, certainties.map(refusal))).toBe(label);
	});
});
