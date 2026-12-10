<script lang="ts">
	import { decideSuggestion } from '$lib/components/suggestions';
	import { createNoteHistory } from '$lib/factories/notes/history';
	import type { DiagramSuggestion } from '$lib/models/suggestions';

	import type { ShellContext } from '$lib/models/workspace-views';

	import type { NoteView } from '$lib/models/workspace-views';

	import { createEditorSession } from '$lib/factories/workspace/editor-session';
	import { workspacePresentation } from '$lib/factories/workspace/presentation';
	const { noteHasUnpublishedChanges } = workspacePresentation;

	import { workspaceSession, workspaceViews } from '$lib/factories/workspace/session';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import type { DrawioDiagram } from '$lib/models/diagrams';
	import {
		sectionNumberingSettings,
		type NoteDraftInput,
		type NoteDraftSave,
		type NoteId,
		type NoteRevisionId,
		type SectionNumberingLevel,
		type TextSelection
	} from '$lib/models/notes';
	import type { PreparedWorkspaceCommand } from '$lib/models/workspace-mutations';

	import type { SuggestionId } from '$lib/models/suggestions';
	import { Button } from '$lib/components/ui/button';
	import { toast } from 'svelte-sonner';
	import { askAgent } from '$lib/client/shell/responsive-surfaces';
	import { agentActions } from '$lib/components/agent';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { noteSubmissions } from '$lib/factories/notes/submissions';
	import { acceptSuggestion, rejectSuggestion } from '$lib/remote/suggestions/suggestions.remote';
	import { noteActionTracking } from '$lib/factories/notes/action-runs';
	import type { NoteActionContext } from '$lib/models/agent';
	import type { DiagramActionInput } from '$lib/models/diagrams';
	import { moveEntry as moveOnServer } from '$lib/remote/projects/projects.remote';
	import { rightPanel } from '$lib/stores/shell/right-panel.svelte';
	import type { PerNoteEditorSlot } from '../editor-context';
	import type { WorkspaceDraftController } from '$lib/controllers/workspace/workspace';
	import { suggestionActions } from '$lib/stores/suggestions/actions.svelte';
	import type { EditorSelectionState } from '$lib/stores/notes/editor-selection.svelte';
	import BacklinkChip from '../backlink-chip.svelte';
	import NoteEditor, { type NoteAiAction } from '../note-editor.svelte';
	import NoteOutlineRail from '../note-outline-rail.svelte';
	import type { OutlineHeading } from '$lib/models/notes';
	import * as Icon from '$lib/components/icons';
	import NoteWorkspaceDialogs from './note-workspace-dialogs.svelte';
	import NoteWorkspaceHeader from './note-workspace-header.svelte';
	import {
		listNoteRevisions,
		getNoteRevision,
		restoreNoteRevision
	} from '$lib/remote/notes/notes.remote';

	let {
		view,
		shell,
		draft,
		editorSelection,
		inlineSuggestionsEnabled = true,
		onCloseSplit
	}: {
		view: NoteView;
		shell: ShellContext;
		draft: WorkspaceDraftController<'notes'>;
		editorSelection: EditorSelectionState;
		inlineSuggestionsEnabled?: boolean;
		onCloseSplit?: () => void;
	} = $props();

	const perNote: PerNoteEditorSlot = {
		get suggestions() {
			return view.pendingSuggestions;
		},
		selection: untrack(() => editorSelection)
	};

	let exportOpen = $state(false);
	let historyOpen = $state(false);
	const history = untrack(() => createNoteHistory(view.note.id));
	$effect(() => {
		if (!historyOpen) history.cancel();
	});
	let reviewingSuggestion = $state<DiagramSuggestion | null>(null);
	let reviewDialogOpen = $state(false);
	let editorRef = $state<NoteEditor | null>(null);
	// The note's shape, as the editor reports it. Local `$state` rather than a
	// store: the outline is derived from the document and re-emitted on every
	// remount, and this component is instantiated once per pane — so a split
	// gets two independent rails for free.
	let outline = $state<readonly OutlineHeading[]>([]);
	let activeHeading = $state<string | undefined>(undefined);
	let utilityHeaderHeight = $state(0);
	const editorSession = untrack(() => createEditorSession(() => draft.active));
	const dirty = $derived(editorSession.dirty);
	const saveFailed = $derived(editorSession.failure !== null);
	// Keyed by note id rather than shared: in a split, the sibling pane's work must
	// not show up as this note's.
	/** Stage one edit of this note against the editor's captured base. */
	async function stage(
		command: Extract<PreparedWorkspaceCommand, { kind: 'saveNote' | 'noteNumbering' }>
	): Promise<NoteDraftSave> {
		if (!draft.active) return { kind: 'failure', message: 'The note editor is no longer active' };
		const result = await draft.stage(command);
		if (!draft.active) return { kind: 'failure', message: 'The note editor is no longer active' };
		if (result.kind === 'failure') return result;
		return result.value
			? { kind: 'saved', value: result.value }
			: { kind: 'failure', message: 'The note no longer exists' };
	}
	const saveNote = (input: NoteDraftInput) =>
		stage({
			kind: 'saveNote',
			noteId: input.id,
			document: input.document,
			plainText: input.plainText,
			title: input.title,
			isPinned: input.isPinned
		});
	const editorAccount = untrack(() => workspaceSession.current?.bootstrap.accountId);
	if (!editorAccount) throw new Error('Open the workspace before mounting an editor');
	const actionRuns = noteActionTracking.open(
		untrack(() => view.note.id),
		editorAccount
	);
	const activeAction = $derived(
		actionRuns.activeSelectionAction?.action as NoteAiAction | undefined
	);
	const cancellingAction = $derived(actionRuns.activeSelectionAction?.cancelling ?? false);
	let publishing = $state(false);
	let lastSaveKeyTime = 0;
	// The editor buffer. The pane mounts this editor only once the note is on the
	// device, so its base is captured here, before the first render.
	let note = $state(untrack(() => ({ ...draft.adopt() })));
	let conflictOpen = $state(untrack(() => draft.status === 'conflict'));
	// Asked per embed against the device's workspace, so a diagram picked into the note shows
	// before the note is saved, and one that moves to the trash says so.
	const resolveDrawio = (reference: string) =>
		workspaceViews.drawioEmbed(note.projectId, reference);
	const sectionNumbering = $derived(view.sectionNumbering);

	async function changeSectionNumbering(level: SectionNumberingLevel): Promise<void> {
		const result = await stage({
			kind: 'noteNumbering',
			noteId: note.id,
			enabled: sectionNumberingSettings[level]
		});
		if (result.kind === 'failure') toast.error(result.message);
		else note = { ...note, sectionNumbering: result.value.sectionNumbering };
	}

	/**
	 * Notes offerable as `@` link targets. Scoped to this note's project because a
	 * relationship across projects is rejected by the service, and excluding this note
	 * keeps a note from linking to itself.
	 */
	const linkableNotes = $derived(
		shell.noteTree
			.filter(
				(entry) =>
					entry.projectId === note.projectId &&
					entry.kind !== 'folder' &&
					!entry.archivedAt &&
					entry.id !== note.id
			)
			.map((entry) => ({ id: entry.id, title: entry.title }))
	);

	const hasUnpublishedChanges = $derived(
		noteHasUnpublishedChanges(
			note,
			workspaceSession.current?.resources.pending.map((entry) => entry.intent.command) ?? []
		)
	);
	// Any state where the device copy has not reached the server.  These must win
	// over the "unpublished changes" hint in the header, otherwise the retry and
	// "Review conflict" controls stay hidden for exactly the notes that need them.
	const unsynced = $derived(
		draft.status === 'pending' || draft.status === 'conflict' || draft.status === 'error'
	);

	onMount(() => {
		// Registered before hydrating: a run that finished while the tab was away
		// delivers its result the moment the stream reattaches.
		registerActionHandlers();
		actionRuns.hydrate();
		return () => {
			editorSession.close();
			history.cancel();
			actionRuns.detach();
		};
	});

	const pendingCount = $derived(view.pendingSuggestions.length);

	const folders = $derived(
		shell.noteTree.filter(
			(entry) => entry.projectId === note.projectId && entry.kind === 'folder' && !entry.archivedAt
		)
	);

	// Adopt a revision made elsewhere (e.g. AI-created todo nodes) while the buffer is clean.
	$effect(() => {
		if (!draft.newer || dirty) return;
		untrack(() => {
			// The document being replaced, so the editor can shimmer exactly the
			// blocks the external (agent) revision changed and leave the rest still.
			const previous = note.document;
			note = { ...draft.adopt() };
			editorRef?.replaceDocument(note.document, previous);
		});
	});

	// Pick up parentId/position changes from sidebar reorders, which update the
	// database without bumping currentRevision and therefore bypass the revision-
	// gated reconciliation effect above.
	$effect(() => {
		const viewParentId = view.note.parentId;
		const viewPosition = view.note.position;
		if (untrack(() => note.parentId !== viewParentId || note.position !== viewPosition)) {
			note = { ...note, parentId: viewParentId, position: viewPosition };
		}
	});

	$effect(() => {
		return () => {
			editorSelection.clear();
		};
	});

	$effect(() => {
		const requested = view.pendingSuggestions.find(
			(item) => item.suggestion.id === suggestionActions.reviewRequested
		)?.suggestion;
		if (requested?.kind === 'diagram') {
			reviewingSuggestion = requested;
			reviewDialogOpen = true;
			suggestionActions.clearReview();
		}
	});

	$effect(() => {
		if (!reviewDialogOpen && reviewingSuggestion) {
			reviewingSuggestion = null;
		}
	});

	const AUTOSAVE_DELAY = 2000;
	let autosaveTimer: ReturnType<typeof setTimeout> | undefined;

	function markDirty(): void {
		editorSession.changed();
		clearTimeout(autosaveTimer);
		autosaveTimer = setTimeout(() => void save({ auto: true }), AUTOSAVE_DELAY);
	}

	$effect(() => () => clearTimeout(autosaveTimer));

	function save(options: { auto?: boolean } = {}): Promise<void> {
		if (!editorRef) return Promise.resolve();
		if (!dirty) {
			// Content already staged on the device but not on the server: there is
			// nothing to mark dirty, so a manual save has to mean "flush what is
			// stuck" rather than silently doing nothing.
			if (!options.auto && unsynced) return retrySync();
			return Promise.resolve();
		}
		if (!note.title.trim()) {
			if (!options.auto) toast.error('Give the note a title first.');
			return Promise.resolve();
		}
		clearTimeout(autosaveTimer);
		return editorSession
			.save(
				async () => {
					if (!editorRef) return { kind: 'failure', message: 'The editor is unavailable' };
					return saveNote({
						...note,
						title: note.title.trim(),
						document: editorRef.getDocument(),
						plainText: editorRef.getPlainText()
					});
				},
				(value, unchanged) => {
					note = unchanged
						? { ...value }
						: { ...note, currentRevision: value.currentRevision, updatedAt: value.updatedAt };
					conflictOpen = draft.status === 'conflict';
				}
			)
			.then(() => {
				if (editorSession.failure && !options.auto) toast.error(editorSession.failure);
			});
	}

	async function ensureSynchronized(message: string): Promise<boolean> {
		if (dirty) await save({ auto: true });
		if (dirty || draft.status !== 'synced') {
			toast.error(message);
			return false;
		}
		return true;
	}

	async function togglePin(): Promise<void> {
		if (!editorRef) return;
		if (dirty) {
			await save({ auto: true });
			if (dirty) return;
		}
		const isCurrent = editorSession.checkpoint();
		const record = await saveNote({
			...note,
			isPinned: !note.isPinned,
			document: editorRef.getDocument(),
			plainText: editorRef.getPlainText()
		});
		if (record.kind === 'saved' && record.value) {
			if (!isCurrent()) return;
			note = { ...record.value };
			editorSession.accept();
			conflictOpen = draft.status === 'conflict';
			toast.success(note.isPinned ? 'Pinned' : 'Unpinned');
			if (draft.status === 'synced') await workspaceSession.synchronize();
		} else {
			toast.error('Could not update pin. Try again.');
		}
	}

	async function moveTo(parentId?: NoteId): Promise<void> {
		if ((note.parentId ?? undefined) === parentId) return;
		if (!(await ensureSynchronized('Sync the note before moving it.'))) return;
		const siblings = shell.noteTree.filter(
			(entry) =>
				entry.projectId === note.projectId &&
				(entry.parentId ?? undefined) === parentId &&
				!entry.archivedAt
		);
		const moved = await workspaceSession.serverChange(
			moveOnServer({
				projectId: note.projectId,
				entryId: note.id,
				parentId,
				position: siblings.length
			})
		);
		if (moved.kind === 'failure') toast.error('Could not move the note. Try again.');
		else
			note = {
				...note,
				parentId: moved.value.entry.parentId,
				position: moved.value.entry.position
			};
	}

	async function archive(): Promise<void> {
		if (dirty) await save({ auto: true });
		if (dirty || draft.status === 'error' || draft.status === 'conflict') {
			toast.error('Save or resolve the note before moving it to trash.');
			return;
		}
		const archived = await workspaceSession.edit(
			{ type: 'notes', id: [note.id] },
			{ kind: 'archiveNote', noteId: note.id }
		);
		if (archived.kind === 'failure') {
			toast.error('Could not delete the note. Try again.');
			return;
		}
		toast.success('Moved to trash');
		await goto(`/projects/${note.projectId}`);
	}

	async function runAction(
		action: NoteAiAction,
		capturedSelection?: TextSelection,
		insertAt?: number
	): Promise<void> {
		if (!capturedSelection || activeAction) {
			if (!capturedSelection) toast.error('Select some text first.');
			return;
		}
		if (action === 'diagram' && insertAt === undefined) {
			toast.error('Select some text first.');
			return;
		}
		if (!(await ensureSynchronized('Sync the note before running an AI action.'))) return;
		// The editor's copy keeps the revision it observed; the server advanced it on
		// the last acknowledged save, and the action is checked against the server.
		const confirmed = draft.confirmed;
		if (!confirmed) {
			toast.error('Sync the note before running an AI action.');
			return;
		}
		const selection = { ...capturedSelection, revision: confirmed.currentRevision };
		const accountId = workspaceSession.current?.bootstrap.accountId;
		if (!accountId) {
			toast.error('The workspace is not ready. Try again.');
			return;
		}
		const started =
			action === 'diagram'
				? await noteSubmissions.diagram(accountId, { operation: 'generate', selection })
				: await noteSubmissions.selection(accountId, action, selection);
		if (started.kind === 'failure') {
			toast.error(started.message);
			return;
		}
		const receipt = started.receipt;
		// The insertion point is captured now: the selection may move or clear
		// while the diagram is generated, and a refresh loses it entirely. The
		// editor holds it and maps it through every edit the author makes in
		// between, so the node lands where the text is when the run settles.
		if (action === 'diagram' && insertAt !== undefined) {
			editorRef?.holdInsertionPoint(receipt.runId, insertAt);
		}
		const outcome = await actionRuns.track(receipt, {
			action,
			...(insertAt === undefined ? {} : { context: { insertAt } })
		});
		if (outcome.status === 'failed')
			toast.error(outcome.message ?? 'The action failed. Try again.');
	}

	/**
	 * What to do with each action's result, registered once rather than written at
	 * the call site: after a refresh the call site is gone, and the replayed result
	 * still has to land in the same place.
	 */
	function registerActionHandlers(): void {
		actionRuns.refreshWith(async () => {
			await workspaceSession.synchronize();
		});
		actionRuns.on('promises', async (result) => {
			if (result.action !== 'promises') throw new Error('Unexpected note action result');
			const output = result.output;
			if (output.createdTodos.length > 0) {
				toast.success(`${output.createdTodos.length} todo(s) created from explicit promises`);
				await workspaceSession.synchronize();
			}
			reportAdded(output.suggestions.filter((s) => s.status === 'proposed').length);
		});
		actionRuns.on('relate', (result) => {
			if (result.action !== 'relate') throw new Error('Unexpected note action result');
			const output = result.output;
			reportAdded(output.suggestions.filter((s) => s.status === 'proposed').length);
		});
		actionRuns.on('reference', async (result) => {
			if (result.action !== 'reference') throw new Error('Unexpected note action result');
			const output = result.output;
			if (output.outcome === 'nothing_relevant') {
				toast.info('Nothing sufficiently relevant found.');
				return;
			}
			await workspaceSession.synchronize();
			reportAdded(output.suggestions.filter((s) => s.status === 'proposed').length);
		});
		actionRuns.on('diagram', async (result, context, runId) => {
			if (result.action !== 'diagram') throw new Error('Unexpected note action result');
			const output = result.output;
			if (output.suggestion.kind !== 'diagram') return;
			const live = editorRef?.consumeInsertionPoint(runId);
			// The live mapped point wins; a refresh leaves no plugin state behind, so
			// fall back to the persisted one, which the editor kept current as the
			// author typed. 'lost' means the location was deleted while the run flew.
			const insertAt = live === 'lost' ? undefined : (live ?? insertionPoint(context));
			if (
				insertAt === undefined ||
				!editorRef?.insertMermaid(insertAt, output.suggestion.payload.source)
			) {
				toast.error(
					'The diagram is ready, but its place in the note was lost. Copy it from the suggestion tray.'
				);
				return;
			}
			markDirty();
			await decideSuggestion(output.suggestion.id, 'accept');
			toast.success('Diagram inserted — undo with Ctrl+Z');
		});
		actionRuns.on('convert', (result) => {
			if (result.action !== 'convert') throw new Error('Unexpected note action result');
			const output = result.output;
			if (output.suggestion.kind !== 'diagram' || output.suggestion.payload.kind !== 'drawio')
				return;
			toast.success('draw.io conversion ready to review');
		});
		actionRuns.on('revise', (result, context) => {
			if (result.action !== 'revise') throw new Error('Unexpected note action result');
			const output = result.output;
			const previous = typeof context.source === 'string' ? context.source : undefined;
			// On the live path the Mermaid node view applies this itself from the
			// promise; this branch is the one a refresh leaves behind.
			if (previous && editorRef?.replaceMermaid(previous, output.source))
				toast.success('Diagram revised — undo with Ctrl+Z');
		});
	}

	const insertionPoint = (context: NoteActionContext): number | undefined =>
		typeof context.insertAt === 'number' ? context.insertAt : undefined;

	function reportAdded(added: number): void {
		if (added > 0)
			toast.success(
				`${added} suggestion${added === 1 ? '' : 's'} added — accept or dismiss ${added === 1 ? 'it' : 'them'} in the note`
			);
		else toast.info('No suggestions found.');
	}

	async function reviseMermaid(
		source: string,
		instruction: string,
		renderedPngDataUrl?: string
	): Promise<{ readonly source: string; readonly title?: string }> {
		if (!(await ensureSynchronized('Sync the note before revising its diagram.')))
			throw new Error('Sync the note before revising its diagram.');
		const started = await submitDiagram({
			operation: 'revise',
			noteId: note.id,
			source,
			instruction,
			renderedPngDataUrl
		});
		if (started.kind === 'failure') throw new Error(started.message);
		const receipt = started.receipt;
		// `source` travels as context so a refresh can still find the node this
		// revision belongs to and apply it there.
		const outcome = await actionRuns.track(receipt, { action: 'revise', context: { source } });
		if (outcome.status === 'cancelled') throw new Error('Diagram revision cancelled.');
		if (outcome.status !== 'completed')
			throw new Error(outcome.message ?? 'Diagram revision failed. Try again.');
		toast.success('Diagram revised — undo with Ctrl+Z');
		if (outcome.result.action !== 'revise') throw new Error('Unexpected diagram revision result');
		return outcome.result.output;
	}

	async function convertMermaid(source: string, instruction?: string): Promise<DiagramSuggestion> {
		if (!(await ensureSynchronized('Sync the note before converting its diagram.')))
			throw new Error('Sync the note before converting its diagram.');
		const started = await submitDiagram({
			operation: 'convert',
			noteId: note.id,
			source,
			instruction
		});
		if (started.kind === 'failure') throw new Error(started.message);
		const receipt = started.receipt;
		const outcome = await actionRuns.track(receipt, { action: 'convert', context: { source } });
		if (outcome.status === 'cancelled') throw new Error('Diagram conversion cancelled.');
		if (outcome.status !== 'completed')
			throw new Error(outcome.message ?? 'Diagram conversion failed. Try again.');
		if (outcome.result.action !== 'convert')
			throw new Error('Unexpected diagram conversion result');
		const output = outcome.result.output;
		if (output.suggestion.kind !== 'diagram' || output.suggestion.payload.kind !== 'drawio')
			throw new Error('Diagram conversion failed. Try again.');
		return output.suggestion;
	}

	async function acceptDrawio(
		suggestionId: SuggestionId,
		source: string,
		renderedSvg: string
	): Promise<DrawioDiagram> {
		if (!(await ensureSynchronized('Sync the note before accepting its diagram.')))
			throw new Error('Sync the note before accepting its diagram.');
		const accepted = await workspaceSession.serverChange(
			acceptSuggestion({
				suggestionId,
				drawioReview: { noteId: note.id, source, renderedSvg }
			})
		);
		if (accepted.kind === 'failure') throw new Error(accepted.message);
		const diagram = accepted.value.artifact;
		if (
			accepted.value.suggestion.kind !== 'diagram' ||
			accepted.value.suggestion.payload.kind !== 'drawio' ||
			!('kind' in diagram) ||
			diagram.kind !== 'drawio'
		)
			throw new Error('The accepted suggestion did not create the expected draw.io diagram.');
		toast.success('draw.io diagram accepted');
		return diagram;
	}

	async function rejectDrawio(suggestionId: SuggestionId): Promise<void> {
		const rejected = await workspaceSession.serverChange(rejectSuggestion({ suggestionId }));
		if (rejected.kind === 'failure') throw new Error(rejected.message);
		toast.success('draw.io conversion dismissed');
	}

	function submitDiagram(input: DiagramActionInput) {
		const accountId = workspaceSession.current?.bootstrap.accountId;
		return accountId
			? noteSubmissions.diagram(accountId, input)
			: Promise.resolve({
					kind: 'failure',
					message: 'The workspace is not ready. Try again.'
				} as const);
	}

	function runSkill(skillName: string): void {
		askSelection(`Use the "${skillName}" skill on the selected text`, [skillName]);
	}

	// Only the primary pane offers it, so a split does not show the same question
	// twice; `onCloseSplit` is supplied to the split pane alone.
	const comparable = $derived(workbench.splitNoteId !== undefined && !onCloseSplit);

	function askAboutNote(): void {
		askAgent({
			prompt: agentActions.note.prompt,
			noteId: note.id,
			projectId: view.note.projectId
		});
	}

	function askCompare(): void {
		askAgent({
			prompt: agentActions.noteCompare.prompt,
			noteId: note.id,
			projectId: view.note.projectId
		});
	}

	/** Every selection-scoped prompt goes through here, so they all carry the same context. */
	function askSelection(prompt: string, skills?: readonly string[]): void {
		const selection = editorSelection.current;
		if (!selection) {
			toast.error('Select some text first.');
			return;
		}
		askAgent({
			prompt,
			selection,
			noteId: selection.noteId,
			projectId: view.note.projectId,
			...(skills ? { requestedSkillNames: skills } : {})
		});
	}

	function onkeydown(event: KeyboardEvent): void {
		if ((event.metaKey || event.ctrlKey) && event.key === 's') {
			event.preventDefault();
			const now = Date.now();
			if (now - lastSaveKeyTime < 800 && hasUnpublishedChanges) {
				lastSaveKeyTime = 0;
				void publish();
			} else {
				lastSaveKeyTime = now;
				void save();
			}
		}
	}

	function onbeforeunload(event: BeforeUnloadEvent): void {
		if (dirty) event.preventDefault();
	}

	async function retrySync(): Promise<void> {
		const isCurrent = editorSession.checkpoint();
		await draft.retry();
		const local = draft.value;
		if (!local) {
			toast.error(draft.lastError ?? 'This resource is unavailable');
			return;
		}
		if (isCurrent() && !dirty) note = { ...local };
		conflictOpen = draft.status === 'conflict';
		if (draft.status === 'synced') await workspaceSession.synchronize();
		else if (draft.lastError) toast.error(draft.lastError);
	}

	async function useRemoteVersion(): Promise<void> {
		const remote = await draft.discard(editorSession.checkpoint());
		if (remote.kind === 'superseded') return;
		if (remote.kind !== 'ready') throw new Error('The server copy is unavailable');
		note = { ...remote.value };
		editorRef?.replaceDocument(remote.value.document);
		editorSession.accept();
		await workspaceSession.synchronize();
	}

	async function keepLocalVersion(): Promise<void> {
		const isCurrent = editorSession.checkpoint();
		await draft.keep();
		const local = draft.value;
		if (!local) throw new Error('The local edit is unavailable');
		if (!isCurrent() || dirty) return;
		note = { ...local };
		conflictOpen = draft.status === 'conflict';

		if (draft.status === 'synced') await workspaceSession.synchronize();
	}

	async function publish(): Promise<void> {
		if (publishing) return;
		if (dirty) await save();
		if (dirty || draft.status === 'error' || draft.status === 'conflict') {
			toast.error('Save or resolve the note before publishing.');
			return;
		}
		publishing = true;
		try {
			const result = await draft.stage({ kind: 'publishNote', noteId: note.id });
			if (result.kind === 'failure') {
				toast.error(result.message);
				return;
			}
			if (result.value)
				note = {
					...note,
					publishedRevision: result.value.publishedRevision,
					publishedAt: result.value.publishedAt
				};
			toast.success('Published', { description: 'Saved on this device. It syncs to the server.' });
		} finally {
			publishing = false;
		}
	}

	async function restoreRevision(revisionId: NoteRevisionId): Promise<boolean> {
		if (!(await ensureSynchronized('Sync the note before restoring a version.'))) return false;
		try {
			const isCurrent = editorSession.checkpoint();
			await restoreNoteRevision({
				noteId: note.id,
				revisionId
			});
			await workspaceSession.synchronize();
			const opened = await draft.read(() => isCurrent());
			if (opened.kind === 'superseded') {
				toast.info('The server version changed. Your later edits are retained for review.');
				return true;
			}
			if (opened.kind !== 'ready') throw new Error('The saved note could not be reopened');
			const local = opened.value;
			note = { ...local };
			editorRef?.replaceDocument(local.document);
			editorSession.accept();
			toast.success('Restored that version');
			return true;
			// chisel-ignore fail-loudly:silent-catch -- restore failure is reported and the current note remains authoritative.
		} catch {
			toast.error('Could not restore that version. Try again.');
			return false;
		}
	}

	async function discardDraft(): Promise<void> {
		if (note.publishedRevision === 0) return;
		if (dirty) await save();
		if (dirty || draft.status !== 'synced') {
			toast.error('Save the note before discarding changes.');
			return;
		}
		try {
			const isCurrent = editorSession.checkpoint();
			const { revisions } = await listNoteRevisions(note.id);
			const published = revisions.find((revision) => revision.revision === note.publishedRevision);
			if (!published) throw new Error('The published version is unavailable');
			const { revision } = await getNoteRevision({ noteId: note.id, revisionId: published.id });
			if (!isCurrent()) return;
			const result = await draft.discardPublished(revision);
			if (result.kind === 'failure') throw new Error(result.message);
			const opened = await draft.read(() => isCurrent());
			if (opened.kind === 'superseded') {
				toast.info('The server version changed. Your later edits are retained for review.');
				return;
			}
			if (opened.kind !== 'ready') throw new Error('The saved note could not be reopened');
			const local = opened.value;
			note = { ...local };
			editorRef?.replaceDocument(local.document);
			editorSession.accept();
			toast.success('Reverted to last published version');
			await workspaceSession.synchronize();
			// chisel-ignore fail-loudly:silent-catch -- discard failure is reported and the local draft remains available.
		} catch {
			toast.error('Could not discard changes. Try again.');
		}
	}
</script>

<svelte:window {onkeydown} {onbeforeunload} />

<!-- chisel-ignore structural:inline-style-banned -- The header height is measured at run time and shared with the layout. -->
<div
	class="note-measure @container relative mx-auto flex w-full min-w-0 flex-1 flex-col gap-row"
	style:--note-header-h="{utilityHeaderHeight}px"
>
	<NoteOutlineRail
		headings={outline}
		activeId={activeHeading}
		numbered={view.sectionNumbering.effective}
		onpick={(id) => editorRef?.scrollToHeading(id)}
	/>
	<NoteWorkspaceHeader
		{shell}
		{note}
		projectId={view.note.projectId}
		{draft}
		{dirty}
		{saveFailed}
		{unsynced}
		{hasUnpublishedChanges}
		{activeAction}
		{publishing}
		{comparable}
		{folders}
		{sectionNumbering}
		{onCloseSplit}
		bind:height={utilityHeaderHeight}
		ontitle={(title) => {
			note = { ...note, title };
			markDirty();
		}}
		onadvance={() => editorRef?.focusStart()}
		onreviewconflict={() => (conflictOpen = true)}
		onretry={() => void retrySync()}
		onpublish={() => void publish()}
		onexport={() => (exportOpen = true)}
		onask={askAboutNote}
		oncompare={askCompare}
		ontogglepin={() => void togglePin()}
		onmove={(parentId) => void moveTo(parentId)}
		onsectionnumbering={(level) => void changeSectionNumbering(level)}
		ondiscard={() => {
			if (confirm('Discard all changes since last publish?')) void discardDraft();
		}}
		onarchive={() => void archive()}
		onhistory={() => {
			historyOpen = true;
			void history.open();
		}}
	/>

	{#if view.backlinks.length > 0 || pendingCount > 0}
		<div class="flex flex-wrap items-center gap-1.5">
			{#each view.backlinks as backlink (backlink.relationship.id)}
				<BacklinkChip {backlink} direction={backlink.sourceNote.id === note.id ? 'out' : 'in'} />
			{/each}
			{#if pendingCount > 0}
				<Button size="xs" variant="outline" onclick={() => rightPanel.openSuggestions()}>
					<Icon.Suggestion class="size-3.5" />
					{pendingCount} suggestion{pendingCount === 1 ? '' : 's'}
				</Button>
			{/if}
		</div>
	{/if}

	<!-- `contents` keeps the wrapper boxless: it exists only to scope the
		     section-numbering counters to this editor, not to change layout. -->
	<div class="contents" class:note-section-numbering={sectionNumbering.effective}>
		<NoteEditor
			bind:this={editorRef}
			noteId={note.id}
			projectId={note.projectId}
			revision={note.currentRevision}
			{inlineSuggestionsEnabled}
			document={note.document}
			references={view.references}
			{resolveDrawio}
			skills={shell.skills}
			{linkableNotes}
			onOpenNote={(noteId, options) =>
				options.background ? workbench.openTabInBackground(noteId) : void workbench.openTab(noteId)}
			{perNote}
			onchange={markDirty}
			onoutline={(headings) => (outline = headings)}
			onactiveheading={(id) => (activeHeading = id)}
			{activeAction}
			actionCancelling={cancellingAction}
			onInsertionPointMoved={(runId, position) =>
				actionRuns.updateContext(runId, { insertAt: position })}
			oncancelaction={() => {
				const run = actionRuns.activeSelectionAction;
				if (run) void actionRuns.cancel(run.runId);
			}}
			oncancelmermaid={(kind) => {
				const run = actionRuns.find(kind);
				if (run) void actionRuns.cancel(run.runId);
			}}
			onaction={(action, selection, insertAt) => void runAction(action, selection, insertAt)}
			onskill={runSkill}
			onask={(prompt) => askSelection(prompt)}
			onreviseMermaid={reviseMermaid}
			onconvertMermaid={convertMermaid}
			onrejectDrawio={rejectDrawio}
		/>
	</div>

	<NoteWorkspaceDialogs
		bind:exportOpen
		bind:conflictOpen
		bind:reviewDialogOpen
		bind:historyOpen
		historySelectedId={history.selectedId}
		historyRevisions={history.revisions}
		historySelected={history.selected}
		historyReadState={history.readState}
		{note}
		conflictRecord={draft.conflict}
		{reviewingSuggestion}
		{perNote}
		diagrams={view.diagrams}
		{resolveDrawio}
		onUseRemote={useRemoteVersion}
		onKeepLocal={keepLocalVersion}
		onSelectRevision={(revisionId) => void history.select(revisionId)}
		onRestoreRevision={restoreRevision}
		onAcceptDrawio={async (output) => {
			const suggestion = reviewingSuggestion;
			if (!suggestion) return;
			const diagram = await acceptDrawio(suggestion.id, output.xml, output.svg);
			editorRef?.completeDrawioConversion(suggestion.id, diagram.id);
			reviewingSuggestion = null;
			reviewDialogOpen = false;
		}}
	/>
</div>
