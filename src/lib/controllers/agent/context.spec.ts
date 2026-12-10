import { describe, expect, it } from 'vitest';
import { agentContext } from '$lib/factories/agent/context';
import type { MentionableResources } from '$lib/models/chat';
import { widgetBuilder, testWidgetId } from '$lib/testing/widgets/fixtures/widgets';
import { attachmentViewBuilder } from '$lib/testing/attachments/fixtures/views';
import {
	diagramBuilder,
	projectBuilder,
	madeFromNote
} from '$lib/testing/workspace/fixtures/domain-builders';
import type { NoteId, NoteSummary } from '$lib/models/notes';
import type { SkillSummary } from '$lib/models/skills';
import { testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';

const id = (n: number): NoteId =>
	`00000000-0000-4000-8000-${String(n).padStart(12, '0')}` as unknown as NoteId;

const at = '2026-07-12T08:00:00.000Z' as unknown as NoteSummary['createdAt'];

const entry = (overrides: Partial<NoteSummary> & Pick<NoteSummary, 'id' | 'title'>): NoteSummary =>
	({
		kind: 'note',
		position: 0,
		isPinned: false,
		currentRevision: 1,
		createdAt: at,
		updatedAt: at,
		...overrides
	}) as NoteSummary;

const none: MentionableResources = { widgets: [], diagrams: [], attachments: [], projects: [] };

const skill = (name: string, noteId: NoteId): SkillSummary => ({
	name,
	noteId,
	projectId: testProjectId(),
	isPinned: false,
	slug: `skill-${noteId}`,
	description: 'Mentionable skill',
	triggerHints: [],
	allowImplicitInvocation: true,
	isEnabled: true
});

describe('mention query detection', () => {
	it('reads the word being typed after an @', () => {
		expect(agentContext.query('summarise @rese')).toBe('rese');
	});

	it('offers everything on a bare @', () => {
		expect(agentContext.query('summarise @')).toBe('');
	});

	it('closes once the tag is followed by a space', () => {
		expect(agentContext.query('summarise @Research ')).toBeUndefined();
	});

	it('ignores an @ in the middle of a word', () => {
		expect(agentContext.query('mail tester@local')).toBeUndefined();
	});
});

describe('mention candidates', () => {
	it('does not offer a partial folder as complete context', () => {
		expect(
			agentContext.candidates(
				'Research',
				[entry({ id: id(1), title: 'Research', kind: 'folder' })],
				[],
				'unknown',
				none
			)
		).toEqual([]);
	});
	const tree = [
		entry({ id: id(1), title: 'Research', kind: 'folder' }),
		entry({ id: id(2), title: 'Research notes' }),
		entry({ id: id(3), title: 'Archived research', archivedAt: at })
	] as NoteSummary[];

	it('offers folders alongside notes', () => {
		expect(
			agentContext.candidates('resea', tree, [], 'complete', none).map((chip) => chip.kind)
		).toEqual(['note', 'folder']);
	});

	it('counts the notes a folder stands for', () => {
		const tree = [
			entry({ id: id(1), title: 'Research', kind: 'folder' }),
			entry({ id: id(2), title: 'Findings', parentId: id(1) })
		] as NoteSummary[];
		expect(
			agentContext
				.candidates('research', tree, [], 'complete', none)
				.find((chip) => chip.kind === 'folder')?.noteCount
		).toBe(1);
	});

	it('leaves archived entries out', () => {
		expect(
			agentContext.candidates('research', tree, [], 'complete', none).map((chip) => chip.name)
		).not.toContain('Archived research');
	});

	it('offers matching skills', () => {
		expect(
			agentContext.candidates('analy', [], [skill('Note analyzer', id(9))], 'complete', none)[0]
				?.kind
		).toBe('skill');
	});

	it('offers widgets, diagrams and files after notes', () => {
		expect(
			agentContext
				.candidates('', [], [], 'complete', {
					widgets: [widgetBuilder()],
					diagrams: [diagramBuilder(madeFromNote())],
					attachments: [attachmentViewBuilder()],
					projects: [projectBuilder()]
				})
				.map((chip) => chip.kind)
		).toEqual(['widget', 'diagram', 'attachment', 'connections']);
	});

	it("offers a project's connection map, which sends as the connections reference", () => {
		const [chip] = agentContext.candidates('', [], [], 'complete', {
			...none,
			projects: [projectBuilder({ name: 'Launch' })]
		});
		expect({
			name: chip?.name,
			refs: chip ? agentContext.contextResourceRefOf(chip) : []
		}).toEqual({
			name: 'Connections · Launch',
			refs: [{ kind: 'connections', id: testProjectId() }]
		});
	});

	it('names a file by its file name', () => {
		expect(
			agentContext.candidates('', [], [], 'complete', {
				...none,
				attachments: [attachmentViewBuilder()]
			})[0]?.name
		).toBe('brief.pdf');
	});

	it('names an untitled diagram so it can still be picked', () => {
		expect(
			agentContext.candidates('', [], [], 'complete', {
				...none,
				diagrams: [diagramBuilder(madeFromNote())]
			})[0]?.name
		).toBe('Untitled diagram');
	});

	it('keeps one crowded kind from filling the popup', () => {
		const widgets = Array.from({ length: 9 }, (_, n) =>
			widgetBuilder({ id: testWidgetId(n + 1), title: `Widget ${n}` })
		);
		expect(agentContext.candidates('', [], [], 'complete', { ...none, widgets })).toHaveLength(4);
	});
});
