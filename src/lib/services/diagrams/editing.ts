import type { DiagramRevisionDecision, DiagramWriteDecision } from '$lib/models/diagrams';
import { diagramEtag } from '$lib/models/diagrams';
import {
	type Diagram,
	type DiagramEtag,
	type DiagramRevisionChange,
	type DiagramRevisionWrite,
	type DrawioDiagram,
	type DrawnCells
} from '$lib/models/diagrams';
import type { DateTime } from '$lib/models/workspace';
import { StaleRevisionError, ValidationError } from '$lib/errors';

/** A completed identical diagram write can be retried against its original base. */
function decideDiagramRevision(
	command: {
		readonly kind: 'save' | 'publish';
		readonly baseMatches: boolean;
		readonly contentChanged: boolean;
	},
	current: { readonly currentRevision: number; readonly publishedRevision: number }
):
	| { readonly kind: 'unchanged' }
	| { readonly kind: 'conflict' }
	| {
			readonly kind: 'write';
			readonly currentRevision: number;
			readonly publishedRevision: number;
	  } {
	if (
		!command.contentChanged &&
		(command.kind === 'save' || current.currentRevision === current.publishedRevision)
	)
		return { kind: 'unchanged' };
	if (!command.baseMatches) return { kind: 'conflict' };
	const currentRevision = current.currentRevision + (command.contentChanged ? 1 : 0);
	return {
		kind: 'write',
		currentRevision,
		publishedRevision: command.kind === 'publish' ? currentRevision : current.publishedRevision
	};
}

/**
 * An empty page never replaces a drawing. Nothing on an empty page shows what it replaced, and a
 * working revision keeps no history, so the drawing would be gone without a trace.
 */
const ERASES_DRAWING =
	'An empty page cannot replace this diagram. Undo the change, or move the diagram to the trash.';

function prepareDiagramWrite(
	current: DrawioDiagram,
	change: DiagramRevisionChange,
	baseEtag: DiagramEtag,
	timestamp: DateTime,
	drawn: DrawnCells
):
	| { readonly kind: 'unchanged'; readonly diagram: DrawioDiagram }
	| { readonly kind: 'write'; readonly write: DiagramRevisionWrite } {
	if (!baseEtag.startsWith(`diagram:${current.id}:r`))
		throw new ValidationError('The base ETag does not describe this diagram');
	if (current.archivedAt) throw new ValidationError('Archived diagrams cannot be edited');
	if (drawn.before > 0 && drawn.after === 0) throw new ValidationError(ERASES_DRAWING);
	let changed: DrawioDiagram;
	switch (change.kind) {
		case 'rename': {
			const title = change.title.trim();
			if (!title) throw new ValidationError('Diagram title is required');
			changed = { ...current, title };
			break;
		}
		case 'restore':
			changed = {
				...current,
				title: change.revision.title,
				source: change.revision.source,
				searchableText: change.revision.searchableText
			};
			break;
		case 'save':
			changed = {
				...current,
				...(change.title ? { title: change.title } : {}),
				source: change.source,
				searchableText: change.searchableText
			};
			break;
		case 'publish':
			changed = {
				...current,
				...(change.title ? { title: change.title } : {}),
				source: change.source,
				renderedSvg: change.renderedSvg,
				searchableText: change.searchableText,
				publishedAt: timestamp
			};
			break;
	}
	const decision = decideDiagramRevision(
		{
			kind: change.kind === 'publish' ? 'publish' : 'save',
			baseMatches: diagramEtag(current.id, current.currentRevision) === baseEtag,
			contentChanged: current.source !== changed.source || current.title !== changed.title
		},
		current
	);
	if (decision.kind === 'conflict')
		throw new StaleRevisionError('The diagram has changed since it was loaded');
	if (decision.kind === 'unchanged') return { kind: 'unchanged', diagram: current };
	return {
		kind: 'write',
		write: {
			diagram: {
				...changed,
				currentRevision: decision.currentRevision,
				publishedRevision: decision.publishedRevision,
				updatedAt: timestamp
			},
			expectedRevision: current.currentRevision,
			expectedPublishedRevision: current.publishedRevision
		}
	};
}

export interface DiagramEditingRules {
	revision(
		command: {
			readonly kind: 'save' | 'publish';
			readonly baseMatches: boolean;
			readonly contentChanged: boolean;
		},
		current: { readonly currentRevision: number; readonly publishedRevision: number }
	): DiagramRevisionDecision;
	/** `drawn` counts what the diagram draws now and after `change`. */
	prepare(
		current: DrawioDiagram,
		change: DiagramRevisionChange,
		baseEtag: DiagramEtag,
		timestamp: DateTime,
		drawn: DrawnCells
	): DiagramWriteDecision;
}
function decideDiagramTrash(
	action: 'archive' | 'restore' | 'delete',
	current: Pick<Diagram, 'archivedAt'>
): { kind: 'allowed' } | { kind: 'invalid'; message: string } {
	if (action === 'archive' ? Boolean(current.archivedAt) : !current.archivedAt)
		return {
			kind: 'invalid',
			message:
				action === 'archive'
					? 'The diagram is already in the trash'
					: 'The diagram is not in the trash'
		};
	return { kind: 'allowed' };
}

function diagramTrashChange(
	action: 'archive' | 'restore',
	current: Diagram,
	timestamp: DateTime
): { kind: 'invalid'; message: string } | { kind: 'change'; diagram: Diagram } {
	const decision = decideDiagramTrash(action, current);
	if (decision.kind === 'invalid') return decision;
	const { archivedAt, ...rest } = current;
	void archivedAt;
	return {
		kind: 'change',
		diagram: {
			...rest,
			updatedAt: timestamp,
			...(action === 'archive' ? { archivedAt: timestamp } : {})
		}
	};
}

export interface DiagramLifecycleRules {
	decide(
		action: 'archive' | 'restore' | 'delete',
		current: Pick<Diagram, 'archivedAt'>
	): { kind: 'allowed' } | { kind: 'invalid'; message: string };
	change(
		action: 'archive' | 'restore',
		current: Diagram,
		timestamp: DateTime
	): { kind: 'invalid'; message: string } | { kind: 'change'; diagram: Diagram };
}
/** Every diagram rule, for a caller that edits and moves diagrams to and from the trash. */
export interface DiagramRules extends DiagramEditingRules, DiagramLifecycleRules {}

/** The decisions a diagram write and a trash move must pass, shared by browser and server. */
export class DiagramRuleService implements DiagramRules {
	revision(
		command: {
			readonly kind: 'save' | 'publish';
			readonly baseMatches: boolean;
			readonly contentChanged: boolean;
		},
		current: { readonly currentRevision: number; readonly publishedRevision: number }
	): DiagramRevisionDecision {
		return decideDiagramRevision(command, current);
	}
	prepare(
		current: DrawioDiagram,
		change: DiagramRevisionChange,
		baseEtag: DiagramEtag,
		timestamp: DateTime,
		drawn: DrawnCells
	): DiagramWriteDecision {
		return prepareDiagramWrite(current, change, baseEtag, timestamp, drawn);
	}
	decide(
		action: 'archive' | 'restore' | 'delete',
		current: Pick<Diagram, 'archivedAt'>
	): { kind: 'allowed' } | { kind: 'invalid'; message: string } {
		return decideDiagramTrash(action, current);
	}
	change(
		action: 'archive' | 'restore',
		current: Diagram,
		timestamp: DateTime
	): { kind: 'invalid'; message: string } | { kind: 'change'; diagram: Diagram } {
		return diagramTrashChange(action, current, timestamp);
	}
}
