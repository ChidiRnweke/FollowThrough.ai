import type { Diagram, DrawioEmbedResolution } from '$lib/models/diagrams';
import type { ProjectId } from '$lib/models/projects';

export interface DrawioEmbedRules {
	/**
	 * Which diagram a draw.io embed in a note of `projectId` shows. `found` is the record the
	 * embed's id names among the actor's diagrams in active projects, or undefined when no such
	 * record exists. Where the diagram came from (a note, a conversation, an MCP client) does not
	 * matter: a project's diagrams are for any of its notes.
	 */
	resolve(projectId: ProjectId, found: Diagram | undefined): DrawioEmbedResolution;
	/**
	 * The diagrams a note lists: those made from it that are not in the trash, and those its
	 * draw.io embeds resolve to. Each diagram appears once, oldest first.
	 */
	noteDiagrams(
		madeFromNote: readonly Diagram[],
		embeds: readonly DrawioEmbedResolution[]
	): readonly Diagram[];
}

export class DrawioEmbedRuleService implements DrawioEmbedRules {
	resolve(projectId: ProjectId, found: Diagram | undefined): DrawioEmbedResolution {
		if (!found || found.kind !== 'drawio' || found.projectId !== projectId)
			return { kind: 'unavailable' };
		return found.archivedAt
			? { kind: 'trashed', diagram: found }
			: { kind: 'resolved', diagram: found };
	}

	noteDiagrams(
		madeFromNote: readonly Diagram[],
		embeds: readonly DrawioEmbedResolution[]
	): readonly Diagram[] {
		const shown = embeds.flatMap((embed) => (embed.kind === 'resolved' ? [embed.diagram] : []));
		const byId = new Map<string, Diagram>();
		for (const diagram of [...madeFromNote, ...shown]) byId.set(diagram.id, diagram);
		return [...byId.values()].sort(
			(a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
		);
	}
}
