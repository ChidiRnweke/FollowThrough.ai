<script lang="ts">
	import type { DiagramSuggestion } from '$lib/models/suggestions';

	import type { WriteConflictView } from '$lib/models/outbox';
	import type { Diagram, DrawioEmbedResolution } from '$lib/models/diagrams';
	import type { Note, NoteRevision, NoteRevisionId, NoteRevisionSummary } from '$lib/models/notes';
	import type { PerNoteEditorSlot } from '../editor-context';
	import { DrawioReviewDialog } from '$lib/components/diagrams';
	import ExportDialog from '../export/export-dialog.svelte';
	import NoteConflictDialog from '../note-conflict-dialog.svelte';
	import NoteVersionHistory from '../note-version-history.svelte';
	import type { NoteHistoryReadState } from '$lib/models/notes';

	let {
		exportOpen = $bindable(false),
		conflictOpen = $bindable(false),
		reviewDialogOpen = $bindable(false),
		historyOpen = $bindable(false),
		historySelectedId = $bindable(undefined),
		historyRevisions,
		historySelected,
		historyReadState = { kind: 'ready' },
		note,
		conflictRecord,
		reviewingSuggestion,
		perNote,
		diagrams,
		resolveDrawio,
		onUseRemote,
		onKeepLocal,
		onAcceptDrawio,
		onSelectRevision,
		onRestoreRevision
	}: {
		exportOpen?: boolean;
		conflictOpen?: boolean;
		reviewDialogOpen?: boolean;
		historyOpen?: boolean;
		historySelectedId?: NoteRevisionId;
		historyRevisions: readonly NoteRevisionSummary[];
		historySelected?: NoteRevision;
		historyReadState?: NoteHistoryReadState;
		note: Note;
		conflictRecord?: WriteConflictView<Note>;
		reviewingSuggestion: DiagramSuggestion | null;
		perNote?: PerNoteEditorSlot;
		/** The note's diagrams, whose published previews an export of the note embeds. */
		diagrams?: readonly Diagram[];
		/**
		 * Which diagram each draw.io block shows, so the history and conflict panes draw them as
		 * the note does.
		 */
		resolveDrawio: (reference: string) => DrawioEmbedResolution;
		onUseRemote: () => Promise<void>;
		onKeepLocal: () => Promise<void>;
		onAcceptDrawio: (output: { readonly xml: string; readonly svg: string }) => Promise<void>;
		onSelectRevision: (revisionId: NoteRevisionId) => void;
		onRestoreRevision: (revisionId: NoteRevisionId) => Promise<boolean>;
	} = $props();
</script>

<NoteVersionHistory
	bind:open={historyOpen}
	bind:selectedId={historySelectedId}
	{note}
	revisions={historyRevisions}
	selected={historySelected}
	readState={historyReadState}
	{perNote}
	{resolveDrawio}
	noteId={note.id}
	onselect={onSelectRevision}
	onrestore={onRestoreRevision}
/>

{#if conflictRecord}
	<NoteConflictDialog
		bind:open={conflictOpen}
		record={conflictRecord}
		{resolveDrawio}
		{onUseRemote}
		{onKeepLocal}
	/>
{/if}

<ExportDialog
	bind:open={exportOpen}
	projectId={note.projectId}
	defaultTitle={note.title}
	defaultNoteIds={[note.id]}
	documents={[{ id: note.id, document: note.document }]}
	{diagrams}
/>

{#if reviewingSuggestion}
	<DrawioReviewDialog
		bind:open={reviewDialogOpen}
		suggestion={reviewingSuggestion}
		onaccept={onAcceptDrawio}
	/>
{/if}
