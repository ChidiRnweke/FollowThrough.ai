import type {
	Diagram,
	DrawioEmbedResolution,
	DrawioPreview,
	DrawioPreviewSize
} from '$lib/models/diagrams';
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

/** A length on a stored preview's root element: a number of pixels, with or without the unit. */
const PIXELS = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/;

/**
 * The size a stored preview states on its root element, so a reader can hold the drawing's
 * shape before the image decodes. draw.io writes a viewBox; a width and height in pixels serve
 * when it does not. The SVG was sanitised when it was stored, so this only reads two attributes.
 */
const previewSize = (svg: string): DrawioPreviewSize => {
	const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
	const attribute = (name: string) =>
		new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(root)?.[1];
	const box =
		attribute('viewBox')
			?.trim()
			.split(/[\s,]+/)
			.map(Number) ?? [];
	const [, , boxWidth, boxHeight] = box;
	if (box.length === 4 && boxWidth! > 0 && boxHeight! > 0)
		return { kind: 'sized', width: boxWidth!, height: boxHeight! };
	const width = Number(PIXELS.exec(attribute('width') ?? '')?.[1]);
	const height = Number(PIXELS.exec(attribute('height') ?? '')?.[1]);
	return width > 0 && height > 0 ? { kind: 'sized', width, height } : { kind: 'unsized' };
};

const preview = (svg: string | undefined): DrawioPreview =>
	svg ? { kind: 'stored', svg, size: previewSize(svg) } : { kind: 'unpublished' };

export class DrawioEmbedRuleService implements DrawioEmbedRules {
	resolve(projectId: ProjectId, found: Diagram | undefined): DrawioEmbedResolution {
		if (!found || found.kind !== 'drawio' || found.projectId !== projectId)
			return { kind: 'unavailable' };
		return found.archivedAt
			? { kind: 'trashed', diagram: found }
			: { kind: 'resolved', diagram: found, preview: preview(found.renderedSvg) };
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
