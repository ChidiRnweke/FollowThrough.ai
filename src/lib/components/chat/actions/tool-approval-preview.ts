import type { Note, NoteChangeReview, NoteId } from '$lib/models/notes';
import type { NoteMarkdownReader } from '$lib/models/note-markdown';
import type { AgentPreferenceValues } from '$lib/models/agent';
import type { AgentPayloadObject } from '$lib/models/agent/payload';
import type { FieldChange } from '$lib/components/agent';
import { argumentLabel } from './tool-approval-fields';
import { createDiagramReviews } from '$lib/factories/diagrams/reviews';
import type { DiagramChange } from '$lib/models/diagrams/drawio-labels';
const diagramReviews = createDiagramReviews();
import {
	jsonPatchSchema,
	widgetCatalog,
	widgetDataSchema,
	widgetLayoutSchema,
	type Widget,
	type WidgetEdit,
	type WidgetId,
	type WidgetIssue,
	type WidgetPart,
	type WidgetProposalAction,
	type WidgetValueChange
} from '$lib/models/widgets';
import type { UserId } from '$lib/models/identity';
import type { ProjectId } from '$lib/models/projects';
import type { DateTime } from '$lib/models/workspace';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { createWidgetPresentationController } from '$lib/factories/widgets/presentation';
const widgetEditing = createWidgetEditingController();
const widgetPresentation = createWidgetPresentationController();
import { readJsonText } from '$lib/client/widgets/json-text';

/**
 * What an approval card should show for a pending tool call.
 *
 * Note changes carry a saved domain review. Rendering never reapplies the agent's
 * arguments to a newer note. Other tools retain their existing argument presentation.
 */

/** Tools whose payload rewrites a note body, and so deserve a real before/after. */
const NOTE_BODY_TOOLS = new Set(['save_note', 'edit_note', 'save_skill', 'edit_skill']);

/** The tool that rewrites the agent's own defaults, whose before-image the card already holds. */
const PREFERENCES_TOOL = 'update_agent_preferences';

/**
 * What the card was given to compare the proposal against.
 *
 * One value rather than a `Note` beside an `AgentPreferenceValues`, because those two
 * were never both meaningful: a note baseline says nothing about a settings
 * change, and the pair made `{ note, preferences }` sayable for a tool that
 * touches neither. The arm names which tool is being approved, so a diagram edit
 * cannot be handed a note to diff against.
 */
export type ApprovalBaseline =
	/** Nothing to compare — still loading, or this tool has no before-image. */
	| { readonly kind: 'none' }
	| { readonly kind: 'note_review'; readonly review: NoteChangeReview }
	/** A new note: its body is read on this device, with the reader the server uses. */
	| { readonly kind: 'new_note'; readonly bodies: NoteMarkdownReader }
	| { readonly kind: 'diagram'; readonly labels: readonly string[]; readonly title: string }
	| { readonly kind: 'preferences'; readonly preferences: AgentPreferenceValues }
	/** The widget an edit names, as this device holds it now. */
	| {
			readonly kind: 'widget';
			readonly widget: Widget;
			/**
			 * The widget as the server last confirmed it to this device; null when none is known.
			 * Ahead of it, this device's copy holds a change of its own the server does not have.
			 */
			readonly saved: Widget | null;
	  };

/**
 * What a diagram approval shows.
 *
 * Labels, not a picture: the server cannot render draw.io, and a card that waited
 * for the browser to draw one would show nothing at the moment the user decides.
 * Labels are the part of a diagram a person recognises anyway.
 *
 * Two arms because creating and editing are different questions. Creating asks
 * "should this exist", so it lists what the diagram will contain. Editing asks
 * "should this change", so it shows the delta. One shape with an optional
 * `removed` would make an empty removal mean both "nothing was removed" and
 * "there was nothing to remove from".
 */
/**
 * What a widget approval shows: the widget as the shared rule would leave it, and for an edit what
 * it is now. A proposal the rule would refuse says why in plain words and cannot be approved; the
 * check's own words stay with it, for the reader who opens them and for the agent asked again.
 */
export type WidgetApprovalChange =
	| {
			readonly kind: 'created';
			readonly after: Widget;
			/** What the widget holds, worked out from its layout: "4 inputs, a chart and a table". */
			readonly contents: string;
			/** What the check notices that does not refuse it, such as a heading that shows nothing. */
			readonly noticed: readonly string[];
	  }
	| {
			readonly kind: 'edited';
			readonly part: WidgetPart;
			readonly before: Widget;
			readonly after: Widget;
			/** Each value or part that moves, in the words the widget shows. */
			readonly changes: readonly WidgetValueChange[];
			/** What the check notices after the edit that it did not before, and that does not refuse it. */
			readonly noticed: readonly string[];
	  }
	| {
			readonly kind: 'refused';
			readonly action: WidgetProposalAction;
			/** The proposed widget's title, or the edited widget's. */
			readonly title: string;
			/** One sentence a person can read. */
			readonly reason: string;
			/** The check's own words, one finding per line. */
			readonly problems: readonly string[];
			/**
			 * `certain` when the server is bound to refuse too: the server itself has confirmed a
			 * revision past the one the agent read, and a server never goes back. `predicted` when
			 * this tab's check could be wrong (an older tab, an older catalog). `unsaved` when the
			 * copy here is newer only through a change of this device's own that the server does
			 * not have yet, so the server may still accept the edit.
			 */
			readonly certainty: 'certain' | 'predicted' | 'unsaved';
	  }
	/**
	 * This device's copy of the edited widget is older than the one the agent read, so this
	 * device cannot check the change. The server can; the approval stays offered.
	 */
	| { readonly kind: 'unchecked'; readonly part: WidgetPart; readonly title: string }
	/** The edited widget is not on this device, so there is nothing to check against. */
	| { readonly kind: 'unavailable'; readonly part: WidgetPart };

export type WidgetRefusal = Extract<WidgetApprovalChange, { kind: 'refused' }>;

export type ApprovalPreview =
	| { readonly kind: 'note'; readonly change: NoteChange }
	| { readonly kind: 'widget'; readonly change: WidgetApprovalChange }
	| { readonly kind: 'diagram'; readonly change: DiagramChange }
	/**
	 * A change to the agent's own settings. "Default model: openai/gpt-5.6" cannot be
	 * approved on its own terms — it does not say whether that is a change at all, let
	 * alone from what — and the card holds the current preferences already, so it can say.
	 */
	| { readonly kind: 'settings'; readonly change: SettingsChange }
	/** Nothing note-shaped to diff — the card describes the arguments instead. */
	| { readonly kind: 'arguments' };

export interface SettingsChange {
	/** The fields that actually move, as `from → to`. */
	readonly changes: readonly FieldChange[];
	/** The Settings tab that owns these fields, so the card can hand the user the real control. */
	readonly settingsHref: string;
	/** Set when every proposed value is already the stored one. */
	readonly notice?: string;
}

/**
 * Which Settings tab owns a preference. The split mirrors the two forms the page posts —
 * `saveModelPreferences` and `saveAgentPreferences` — so the link lands on the control that
 * sets the same field rather than on the page in general.
 */
const AGENT_TAB_FIELDS = new Set([
	'webSearchEngine',
	'webSearchMaxResults',
	'webSearchMaxTotalResults',
	'agentMaxTurns',
	'executionMode'
]);

const settingsHref = (keys: readonly string[]): string =>
	keys.length > 0 && keys.every((key) => AGENT_TAB_FIELDS.has(key))
		? '/settings?tab=agents'
		: '/settings?tab=models';

/**
 * The proposed settings against the ones in force. Fields already holding the proposed value
 * are dropped rather than rendered as an arrow pointing at itself: a model that re-sends the
 * whole preference record would otherwise bury the one field it means to move.
 */
const settingsChange = (
	args: AgentPayloadObject,
	baseline: AgentPreferenceValues | undefined
): SettingsChange => {
	const proposed = Object.entries(args).filter(
		([, value]) => value !== undefined && value !== null
	);
	const changes = proposed
		.filter(([key, value]) => {
			const current = baseline?.[key as keyof AgentPreferenceValues];
			return current === undefined || String(current) !== String(value);
		})
		.map(([key, value]) => {
			const current = baseline?.[key as keyof AgentPreferenceValues];
			return {
				label: argumentLabel(key),
				...(current === undefined ? {} : { from: String(current) }),
				to: String(value)
			};
		});
	const href = settingsHref(proposed.map(([key]) => key));
	if (proposed.length > 0 && changes.length === 0)
		return {
			changes: [],
			settingsHref: href,
			notice: 'These settings already have these values, so nothing would change.'
		};
	return { changes, settingsHref: href };
};

/**
 * What a note approval shows. Each arm names where the note lives, so the card can say which
 * diagram each draw.io embed in it shows by the same rule as the note's editor.
 */
export type NoteChange =
	/** A change to a note's body, as the server reviewed it. */
	| {
			readonly kind: 'prepared';
			readonly noteId: NoteId;
			readonly title: string;
			readonly body: { readonly base: Note['document']; readonly candidate: Note['document'] };
			readonly revision: number;
	  }
	/** A new note with a body, read from the Markdown the server will read it from. */
	| {
			readonly kind: 'created';
			readonly projectId: ProjectId;
			readonly title: NewNoteTitle;
			readonly document: Note['document'];
	  }
	/**
	 * A new note whose Markdown this device did not read into a note. The server reads it again
	 * and decides; the browser only predicts, so the person can still approve. The card says
	 * why there is no preview and shows the Markdown as it was sent.
	 */
	| {
			readonly kind: 'unpreviewed';
			readonly why: UnpreviewedBody;
			readonly title: NewNoteTitle;
			readonly markdown: string;
	  }
	| { readonly kind: 'failure'; readonly problems: readonly string[] };

/** Why a new note's body was not read into a preview here. */
export type UnpreviewedBody =
	/** Too large to read without stalling the page. */
	| { readonly kind: 'too_large' }
	/** Nested past this browser's stack; the server's reader need not overflow. */
	| { readonly kind: 'too_deep' }
	/** The reader failed for another reason: a bug, kept for the card to report. */
	| { readonly kind: 'failed'; readonly error: Error };

/**
 * The title a new note was sent with, as sent. A blank one is no title: the server trims it
 * and refuses the note, so the card says so rather than naming the note itself.
 */
export type NewNoteTitle =
	{ readonly kind: 'titled'; readonly text: string } | { readonly kind: 'untitled' };

/**
 * The longest body this device reads into a preview. The codec is super-linear and runs on
 * the main thread while the card renders; measured with it in the review of #554: 100 KB in
 * 100 ms, 300 KB in 774 ms, 1 MB in 8.2 s. At 200,000 characters a preview costs a few hundred
 * milliseconds at most; past it the card says the note is too large to preview here.
 */
const PREVIEWABLE_MARKDOWN = 200_000;

/** A new note's body as this device reads it, with the reader the server uses. */
const readNewBody = (
	markdown: string,
	bodies: NoteMarkdownReader
):
	| { readonly kind: 'read'; readonly document: Note['document'] }
	| { readonly kind: 'failure'; readonly why: UnpreviewedBody } => {
	if (markdown.length > PREVIEWABLE_MARKDOWN)
		return { kind: 'failure', why: { kind: 'too_large' } };
	try {
		return { kind: 'read', document: bodies.read(markdown).document };
	} catch (error) {
		// A body nested past this browser's stack overflows it here, where the server's reader
		// need not. Anything else is a fault in the reader, not a limit of this device: it is
		// kept for the card to report and to say plainly. Rethrown, it took down the whole turn,
		// Approve and Reject with it, and a pending call nobody can answer stalls the run.
		return {
			kind: 'failure',
			why:
				error instanceof RangeError
					? { kind: 'too_deep' }
					: { kind: 'failed', error: error instanceof Error ? error : new Error(String(error)) }
		};
	}
};

const createdNote = (args: AgentPayloadObject, bodies: NoteMarkdownReader): ApprovalPreview => {
	const { projectId, title, markdown } = args;
	// A note without a body is its title and place, which the argument fields already say; a
	// call without a project fails on the server, which lists the projects to choose from.
	if (typeof markdown !== 'string' || typeof projectId !== 'string') return { kind: 'arguments' };
	const sent: NewNoteTitle =
		typeof title === 'string' && title.trim()
			? { kind: 'titled', text: title }
			: { kind: 'untitled' };
	const body = readNewBody(markdown, bodies);
	return {
		kind: 'note',
		change:
			body.kind === 'read'
				? {
						kind: 'created',
						projectId: projectId as ProjectId,
						title: sent,
						document: body.document
					}
				: { kind: 'unpreviewed', why: body.why, title: sent, markdown }
	};
};

/**
 * The calls whose preview fault this page has reported. A call's card is drawn again when the
 * turn's calls regroup (one card becomes part of a bundle), and the fault is still one fault.
 */
const reportedPreviewFaults = new Set<string>();

/** Whether this is the first report of a preview fault for this call on this page. */
export const firstPreviewFaultReport = (call: string): boolean => {
	if (reportedPreviewFaults.has(call)) return false;
	reportedPreviewFaults.add(call);
	return true;
};

export const isNoteBodyTool = (name: string): boolean => NOTE_BODY_TOOLS.has(name);

/** Tools whose payload is a whole draw.io document. */
const DIAGRAM_TOOLS = new Set(['create_diagram', 'edit_diagram']);

/** Tools whose arguments describe a widget the shared rule can apply here. */
const WIDGET_TOOLS = new Set(['create_widget', 'edit_widget_data', 'edit_widget_layout']);

const problemsOf = (issues: readonly WidgetIssue[]) =>
	issues.map((issue) => `${issue.path}: ${issue.message}`);

const refused = (
	action: WidgetProposalAction,
	title: string,
	issues: readonly WidgetIssue[]
): WidgetApprovalChange => ({
	kind: 'refused',
	action,
	title,
	reason: widgetPresentation.refusalReason(issues, action),
	problems: problemsOf(issues),
	certainty: 'predicted'
});

const text = (value: AgentPayloadObject[string]): string =>
	typeof value === 'string' ? value : '';

const widgetChange = (
	name: string,
	args: AgentPayloadObject,
	baseline: ApprovalBaseline
): WidgetApprovalChange => {
	const now = new Date().toISOString() as DateTime;
	if (name === 'create_widget') {
		const title = text(args.title) || 'Widget';
		const layout = readJsonText(text(args.layout), widgetLayoutSchema, 'layout');
		const data = readJsonText(text(args.data), widgetDataSchema, 'data');
		if (layout.kind === 'failure' || data.kind === 'failure')
			return refused('create', title, [
				...(layout.kind === 'failure' ? layout.issues : []),
				...(data.kind === 'failure' ? data.issues : [])
			]);
		const created = widgetEditing.createWidget(
			{ title, layout: layout.value, data: data.value },
			{
				id: '00000000-0000-4000-8000-000000000000' as WidgetId,
				userId: '00000000-0000-4000-8000-000000000000' as UserId,
				projectId: '00000000-0000-4000-8000-000000000000' as ProjectId,
				now
			},
			widgetCatalog
		);
		switch (created.kind) {
			case 'applied':
				return {
					kind: 'created',
					after: created.widget,
					contents: widgetPresentation.summarizeContents(created.widget.layout),
					noticed: widgetPresentation.noticed(created.widget.layout, created.widget.data)
				};
			case 'invalid':
				return refused('create', title, created.issues);
			case 'stale':
				throw new Error('A new widget has no revision to be stale against');
		}
	}
	const part: WidgetPart = name === 'edit_widget_data' ? 'data' : 'layout';
	if (baseline.kind !== 'widget') return { kind: 'unavailable', part };
	const current = baseline.widget;
	const patch = readJsonText(text(args.patch), jsonPatchSchema, 'patch');
	if (patch.kind === 'failure') return refused('edit', current.title, patch.issues);
	const expected =
		part === 'data'
			? typeof args.expectedDataRevision === 'number'
				? args.expectedDataRevision
				: 0
			: typeof args.expectedLayoutRevision === 'number'
				? args.expectedLayoutRevision
				: 0;
	const held = part === 'data' ? current.dataRevision : current.layoutRevision;
	// The browser only predicts; the server decides. This device's check is trusted only on the
	// copy the agent read. A newer copy here means the server's is newer too, so the edit is
	// stale for certain; an older one means this device has not caught up, and cannot judge.
	const confirmed = baseline.saved
		? part === 'data'
			? baseline.saved.dataRevision
			: baseline.saved.layoutRevision
		: 0;
	if (held > expected)
		return {
			kind: 'refused',
			action: 'edit',
			title: current.title,
			reason: `The widget's ${part} changed since the agent read it, so this edit would be refused.`,
			problems: [`The ${part} is at revision ${held}; the agent read revision ${expected}.`],
			certainty: confirmed > expected ? 'certain' : 'unsaved'
		};
	if (held < expected) return { kind: 'unchecked', part, title: current.title };
	const edit: WidgetEdit =
		part === 'data'
			? { kind: 'data', patch: patch.value, expectedDataRevision: expected }
			: { kind: 'layout', patch: patch.value, expectedLayoutRevision: expected };
	const result = widgetEditing.applyWidgetEdit(current, edit, widgetCatalog, now);
	switch (result.kind) {
		case 'applied': {
			const already = new Set(widgetPresentation.noticed(current.layout, current.data));
			const noticed = widgetPresentation
				.noticed(result.widget.layout, result.widget.data)
				.filter((said) => !already.has(said));
			return edit.kind === 'data'
				? {
						kind: 'edited',
						part: 'data',
						before: current,
						after: result.widget,
						changes: widgetPresentation.valueChanges(
							current.layout,
							current.data,
							result.widget.data
						),
						noticed
					}
				: {
						kind: 'edited',
						part: 'layout',
						before: current,
						after: result.widget,
						changes: widgetPresentation.layoutChanges(current.layout, result.widget.layout),
						noticed
					};
		}
		case 'invalid':
			return refused('edit', current.title, result.issues);
		case 'stale':
			throw new Error('An edit checked on the revision the agent read cannot be stale');
	}
};

/**
 * What the agent is told when the reader rejects a refused proposal and asks for another: the
 * check's own words, which the reader was spared, and the request to try again.
 */
const proposal = (change: WidgetRefusal) => (change.action === 'create' ? 'widget' : 'change');

export const askAgainMessage = (change: WidgetRefusal) =>
	[
		`The widget check refused this ${proposal(change)} before the user could approve it. What the check found:`,
		...change.problems,
		`Fix these problems and propose the ${proposal(change)} again.`
	].join('\n');

/**
 * The Approve label of a bundle of `calls` calls, `refusals` of which this device's check refuses.
 * Approve answers every call. The server decides and the browser only predicts, so only a
 * `certain` refusal "will be refused" and is left out of the count; a predicted or unsaved one
 * "did not pass the check", as its card says, and the server may still make it. When both kinds
 * are present the count includes the hedged calls, so the hedge sits inside the approve clause.
 */
export const bundleApproveLabel = (calls: number, refusals: readonly WidgetRefusal[]): string => {
	const certain = refusals.filter((refusal) => refusal.certainty === 'certain').length;
	const hedged = refusals.length - certain;
	const failedCheck = `${hedged} did not pass the check`;
	if (certain === 0)
		return [`Approve all (${calls})`, ...(hedged === 0 ? [] : [failedCheck])].join(' · ');
	if (certain === calls) return `Approve anyway · all ${calls} will be refused`;
	const approve = `Approve ${calls - certain}${hedged === 0 ? '' : ` (${failedCheck})`}`;
	return `${approve} · ${certain} will be refused`;
};

/** A refused call of a bundle, named so the agent knows which of its calls the words are about. */
export interface BundleRefusal {
	readonly callId: string;
	readonly tool: string;
	readonly change: WidgetRefusal;
}

/**
 * What the agent is told when the reader rejects a whole bundle to ask again. Every call of the
 * bundle receives this one message, so it names the refused calls by id and says why the rest
 * were rejected too.
 */
export const askAgainForBundle = (calls: number, refusals: readonly BundleRefusal[]) =>
	[
		`The user rejected all ${calls} calls in this group so that you can propose them again.`,
		...refusals.flatMap(({ callId, tool, change }) => [
			`The widget check refused call ${callId} (${tool} “${change.title}”) before the user could approve it. What the check found:`,
			...change.problems,
			`Fix these problems and propose the ${proposal(change)} again.`
		]),
		'The other calls were rejected only because they came in the same group.'
	].join('\n');

export const approvalPreview = (
	name: string,
	args: AgentPayloadObject,
	baseline: ApprovalBaseline
): ApprovalPreview => {
	if (name === PREFERENCES_TOOL)
		return {
			kind: 'settings',
			change: settingsChange(
				args,
				baseline.kind === 'preferences' ? baseline.preferences : undefined
			)
		};
	if (DIAGRAM_TOOLS.has(name))
		return {
			kind: 'diagram',
			change: diagramReviews.preview(
				name,
				args,
				baseline.kind === 'diagram' ? baseline : { kind: 'none' }
			)
		};
	if (WIDGET_TOOLS.has(name)) return { kind: 'widget', change: widgetChange(name, args, baseline) };
	// Without a reader for its body, a new note is described by its arguments.
	if (name === 'create_note')
		return baseline.kind === 'new_note'
			? createdNote(args, baseline.bodies)
			: { kind: 'arguments' };
	if (!NOTE_BODY_TOOLS.has(name)) return { kind: 'arguments' };
	if (baseline.kind !== 'note_review')
		return {
			kind: 'note',
			change: {
				kind: 'failure',
				problems: ['This approval has no saved review. Reject this call and request a new review.']
			}
		};
	const review = baseline.review;
	if (review.kind === 'failure')
		return { kind: 'note', change: { kind: 'failure', problems: review.problems } };
	const { base, result } = review.change;
	return {
		kind: 'note',
		change: {
			kind: 'prepared',
			noteId: review.change.noteId,
			title: base.title,
			body: { base: base.document, candidate: result.document },
			revision: base.revision
		}
	};
};
