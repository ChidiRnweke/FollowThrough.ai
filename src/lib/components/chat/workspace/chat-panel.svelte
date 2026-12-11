<script lang="ts">
	import { decideSuggestion } from '$lib/components/suggestions';
	import { workspaceChatHistory } from './chat-history';
	import { workspaceViews } from '$lib/factories/workspace/session';
	import type { ShellContext } from '$lib/models/workspace-views';

	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { markScheduledRunOpened } from '$lib/remote/schedules/schedules.remote';
	import { z } from 'zod';
	import type { SuggestionId } from '$lib/models/suggestions';
	import type {
		AgentModel,
		AgentPreferenceValues,
		ContextResourceRef,
		ConversationImageInput,
		Conversation,
		RunAgentInput
	} from '$lib/models/agent';
	import type { AgentModelDefaults } from '$lib/models/agent/model-label';
	import type { NoteId } from '$lib/models/notes';
	import type { ProjectId } from '$lib/models/projects';

	import {
		entryText,
		type ChatEntry,
		type ChatSession,
		type ContextChip,
		type ResourceChip
	} from '$lib/stores/agent/chat.svelte';
	import { agentSelectionContext } from '$lib/factories/agent/selection-context';
	import { editorSelectionRegistry } from '$lib/stores/notes/registries/editor-selection-registry.svelte';
	import { suggestionActions } from '$lib/stores/suggestions/actions.svelte';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { toast } from 'svelte-sonner';

	import { consumeChatHandoff, type ChatHandoff } from '$lib/stores/agent/chat-handoff';
	import {
		chatRegistry,
		MAX_CONCURRENT_STREAMS
	} from '$lib/stores/agent/registries/chat-registry.svelte';
	import { canvasFor, latestDiagramWrite } from '$lib/stores/diagrams/canvas.svelte';
	import { workspaceSession } from '$lib/factories/workspace/session';
	import { slide } from 'svelte/transition';
	import { PrefersReducedMotion } from '$lib/hooks/prefers-reduced-motion.svelte';
	import { takeCanvasRender } from '$lib/stores/diagrams/canvas-render.svelte';
	import { StudioHandoff } from '$lib/components/diagrams';
	import { Button } from '$lib/components/ui/button';
	import ChatComposer from './chat-composer.svelte';
	import ChatThread from './chat-thread.svelte';
	import { agentContext } from '$lib/factories/agent/context';

	import type { ComposerSelection, MentionHistory } from '$lib/models/chat';
	import { readMentionInput } from '$lib/client/agent/mention-input';
	import { MENTION_PATTERN } from '$lib/models/chat';
	import { openedToChange, promptWithoutChip, widgetBeingChanged } from './widget-focus';
	import { namesakeProject } from './widget-namesakes';

	const { chipKeyOf, contextResourceRefOf } = agentContext;

	let {
		chat,
		shell,
		sessions,
		activeNoteId,
		openResource,
		activeProjectId,
		initialConversationId,
		requestedConversationId,
		onconversationshown,
		showHistory = true,
		agentPreferences,
		agentModels,
		agentDefaults,
		agentAvailable,
		registerComposerFocus,
		onchanging
	}: {
		/**
		 * The session this panel shows. Passed in rather than imported: several
		 * conversations run at once, each with its own store, and a module
		 * singleton would make every mounted panel share one transcript.
		 */
		chat: ChatSession;
		shell?: ShellContext;
		sessions: readonly Conversation[];
		activeNoteId?: NoteId;
		/**
		 * The widget or diagram open in the focused pane. It travels along the way the open
		 * note does; a file never opens in a pane, so it can only be mentioned.
		 */
		openResource?: Extract<ContextResourceRef, { kind: 'widget' | 'diagram' }>;
		activeProjectId?: ProjectId;
		initialConversationId?: Conversation['id'] | null;
		/** A chat this mounted panel is asked to switch to, such as the chat of a scheduled run. */
		requestedConversationId?: Conversation['id'];
		onconversationshown?: () => void;
		showHistory?: boolean;
		agentPreferences: AgentPreferenceValues;
		agentModels: readonly AgentModel[];
		/** What a conversation with no model of its own runs on, resolved server-side. */
		agentDefaults: AgentModelDefaults;
		agentAvailable: boolean;
		registerComposerFocus?: (focus: () => void) => () => void;
		/**
		 * The title of the widget this chat is about changing, or undefined, each time it changes;
		 * the panel around the chat heads itself with it. Only this panel holds the request that
		 * opened the chat, so only it can tell a change request from a mention.
		 */
		onchanging?: (title: string | undefined) => void;
	} = $props();
	// Svelte's JS transitions run outside `layout.css`'s reduced-motion guard, so
	// the duration is read rather than assumed. `--duration-disclosure` in ms: the
	// offer is a block of content arriving under the transcript, which is exactly
	// what that token is for.
	const reducedMotion = new PrefersReducedMotion();
	const offerMotion = $derived(reducedMotion.current ? { duration: 0 } : { duration: 200 });
	/**
	 * Where this conversation's canvas belongs, and whether it is already there.
	 *
	 * `canvasPlacement` resolves the tab once — the draft tab before a diagram was
	 * kept, the saved diagram's tab after, and the revised diagram's own tab for a
	 * revision. This used to ask two lookups and accept either, which meant a
	 * conversation with a kept diagram counted as "on screen" no matter what the
	 * agent had since drawn, and the offer was withheld for the rest of it.
	 */
	const session = untrack(() => workspaceSession.current);
	if (!session) throw new Error('Open the workspace before opening a chat');
	const resources = session.resources;
	const history = workspaceChatHistory(workspaceSession, workspaceViews, session);
	$effect(() => {
		const online = resources.online;
		untrack(() => {
			if (!online || chat.initialized) void chat.revalidate();
		});
	});

	const canvas = $derived(canvasFor(chat.sessionKey));
	const canvasOnScreen = $derived(canvas !== undefined && workbench.openTabs.includes(canvas.tab));
	/** Pull journal changes after an agent applies a diagram edit. */
	let refreshedRevisionCallId = $state<string | undefined>(undefined);
	$effect(() => {
		const applied = latestDiagramWrite(chat.sessionKey);
		if (!applied || applied.callId === refreshedRevisionCallId) return;
		refreshedRevisionCallId = applied.callId;
		void workspaceSession.synchronize();
	});
	/**
	 * The diagram this conversation produced, when this chat has nowhere to show it.
	 *
	 * The canvas is a workbench tab, so the docked panel and the full-page chat
	 * have none — and a diagram is not something to paste into a transcript. The
	 * agent's work becomes an offer to move somewhere that can show it, carrying
	 * this conversation along.
	 */
	const studioOffer = $derived(
		// Offering while the lookup is still out flashes the card onto every mount
		// of an already-kept conversation — which is the whole reason `pending` is
		// an arm of its own rather than an absent tab.
		canvas && !canvasOnScreen ? { diagramId: canvas.diagramId, canvasTab: canvas.tab } : undefined
	);
	$effect(() => chat.persistConversationChoices());
	onMount(() => {
		// No `observe()` here any more: the registry's refcount is the same
		// mechanism, and whoever acquired this store owns detaching it.
		const releaseComposerFocus = registerComposerFocus?.(() => textareaRef?.focus());
		chat.initialize(agentPreferences.executionMode);
		if (initialConversationId === null) {
			chat.clear();
			void chat.hydrate(history);
		} else if (initialConversationId)
			void openConversation(chat.switchToConversation(initialConversationId, history));
		// A requested chat is opened by the effect below, which also serves a panel already mounted.
		else if (!requestedConversationId) void openConversation(chat.hydrate(history));
		const staged = consumeChatHandoff();
		if (staged) prefill(staged);
		else replacePrompt(sessionStorage.getItem(draftKey()) ?? '');
		return () => releaseComposerFocus?.();
	});

	$effect(() => {
		const requested = requestedConversationId;
		if (!requested) return;
		onconversationshown?.();
		void openConversation(chat.switchToConversation(requested, history));
	});

	const scheduledOrigin = $derived.by(() => {
		const scheduled = chat.conversationId
			? workspaceViews.scheduledChat(chat.conversationId)
			: null;
		return scheduled ? `Sent by your schedule · ${scheduled.title}` : undefined;
	});
	// A scheduled run counts as opened once its chat is on screen after the run ended. One
	// request per run and mount: a pull that has not caught up yet must not send it again.
	const openedRuns = new SvelteSet<string>();
	$effect(() => {
		const conversationId = chat.conversationId;
		const scheduled = conversationId ? workspaceViews.scheduledChat(conversationId) : null;
		if (scheduled?.state.kind !== 'finished' || scheduled.state.opened) return;
		const occurrenceId = scheduled.occurrence.id;
		if (untrack(() => openedRuns.has(occurrenceId))) return;
		openedRuns.add(occurrenceId);
		void workspaceSession.serverChange(markScheduledRunOpened({ occurrenceId }));
	});

	// An invocation point elsewhere in the app wrote a prompt while this panel was
	// already mounted (the docked case, where `onMount` above has long since run).
	$effect(() => {
		const request = chat.staged;
		if (!request) return;
		chat.staged = undefined;
		prefill(request);
	});

	/**
	 * Put the sentence in the composer and hand over the caret — deliberately without
	 * sending. Reading the prompt is how the invocation points teach what the agent
	 * can be asked for, and an edit is always one keystroke away.
	 */
	function prefill(request: ChatHandoff): void {
		replacePrompt(request.prompt);
		handoff = request;
		// A selection arrives as a chip rather than as hidden request state, so the composer
		// shows the passage the question is about before the question is asked. Pinning the
		// same passage twice is a no-op: the chip's id is its range.
		if (request.selection) {
			const title = shell?.noteTree.find((entry) => entry.id === request.selection?.noteId)?.title;
			chat.addChip(agentSelectionContext.pin(request.selection, title ?? 'Untitled note'));
		}
		// Pinned resources arrive as mentions in front of the question, so they show as chips
		// and stay attached through edits, exactly as if the user had `@`-mentioned them.
		if (request.chips?.length) {
			chat.mentionDraft = agentContext.startWith(request.prompt, request.chips);
			prompt = chat.mentionDraft.present.text;
			for (const chip of request.chips) chat.addChip(chip);
		}
		saveDraft();
		// The textarea may not be bound yet on the mount path, so go through the tick
		// rather than `textareaRef` directly.
		void tick().then(() => {
			const node = textareaRef;
			if (!node) return;
			node.focus();
			node.setSelectionRange(node.value.length, node.value.length);
		});
	}

	let prompt = $state('');
	let handoff = $state<ChatHandoff | undefined>(undefined);
	let viewport = $state<HTMLElement | null>(null);
	let textareaRef = $state<HTMLTextAreaElement | null>(null);
	let selectedImages = $state<ConversationImageInput[]>([]);
	const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

	async function addImages(files: readonly File[]): Promise<void> {
		const accepted = files.filter((file) => IMAGE_TYPES.has(file.type));

		for (const file of accepted) {
			const dataUrl = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () => resolve(String(reader.result));
				reader.onerror = () => reject(reader.error);
				reader.readAsDataURL(file);
			});
			selectedImages.push({
				id: crypto.randomUUID(),
				mediaType: file.type as ConversationImageInput['mediaType'],
				dataUrl,
				name: file.name || 'Pasted image'
			});
		}
	}

	function pasteImages(event: ClipboardEvent): void {
		const images = [...(event.clipboardData?.files ?? [])].filter((file) =>
			IMAGE_TYPES.has(file.type)
		);
		if (!images.length) return;
		event.preventDefault();
		void addImages(images);
	}
	let followingLatest = $state(true);
	let showJumpToLatest = $state(false);
	let questionRef = $state<HTMLElement | null>(null);
	let anchorSpacer = $state(0);
	/**
	 * `pinned`: the question just asked is held at the top of the port while its answer is
	 * written into the space the thread reserved beneath it — nothing moves, so nothing is
	 * pulled out from under the reader. Once that space is used up there is nowhere left to
	 * write and following the bottom resumes, which is also what `follow` does throughout.
	 */
	let anchorMode = $state<'pinned' | 'follow'>('follow');

	// A finished turn has no more content coming, so it releases the pin. The next send
	// takes it again.
	$effect(() => {
		if (!chat.isStreaming) anchorMode = 'follow';
	});

	/** Put the newest question at the top of the scroll port. */
	function pinLatestQuestion(): void {
		const port = viewport;
		const question = questionRef;
		anchorMode = 'pinned';
		if (!port || !question) return;
		port.scrollTop += question.getBoundingClientRect().top - port.getBoundingClientRect().top;
	}

	/** Open a conversation on its last exchange rather than on the reserved space below it. */
	async function openConversation(loaded: Promise<unknown>): Promise<void> {
		await loaded;
		await tick();
		pinLatestQuestion();
	}
	// Keyed by session, not conversation: the id only arrives once the first
	// message is sent, so a conversation-keyed draft moved out from under the
	// user mid-compose.
	const draftKey = (): string => `followthrough.chat.draft.${chat.sessionKey}`;

	function saveDraft(): void {
		if (typeof sessionStorage === 'undefined') return;
		if (prompt) sessionStorage.setItem(draftKey(), prompt);
		else sessionStorage.removeItem(draftKey());
	}

	$effect(() => {
		const node = viewport;
		if (!node) return;
		// Only a viewport that actually overflows can be scrolled away from, and only
		// a thread with turns in it has a latest turn to jump to. Overflow alone was
		// not enough: the empty state's own starters and history overflow the panel,
		// which raised the button over a thread that had nothing below.
		const scrollable = () => node.scrollHeight > node.clientHeight && chat.entries.length > 0;
		// The room reserved under the last turn is not transcript: a reader parked at the
		// top of the newest question has seen everything there is to see, however far the
		// scrollbar says they still are from the end of the range.
		const distanceFromEnd = () =>
			node.scrollHeight - anchorSpacer - node.scrollTop - node.clientHeight;
		// Following never scrolls backwards: with room still reserved, the end of the
		// transcript sits above where the pin put the viewport, and chasing it would drag
		// the question back down the screen.
		const followEnd = () =>
			node.scrollTo({
				top: Math.max(node.scrollTop, node.scrollHeight - anchorSpacer - node.clientHeight)
			});
		const updatePosition = () => {
			followingLatest = distanceFromEnd() < 48;
			showJumpToLatest = !followingLatest && scrollable();
		};
		const observer = new MutationObserver(() => {
			if (followingLatest && (anchorMode === 'follow' || anchorSpacer === 0)) followEnd();
			else showJumpToLatest = !followingLatest && scrollable();
		});
		node.addEventListener('scroll', updatePosition, { passive: true });
		observer.observe(node, { childList: true, subtree: true, characterData: true });
		return () => {
			node.removeEventListener('scroll', updatePosition);
			observer.disconnect();
		};
	});

	function jumpToLatest(): void {
		followingLatest = true;
		showJumpToLatest = false;
		anchorMode = 'follow';
		if (!viewport) return;
		// The end of the transcript, not the end of the scroll range — landing on the
		// reserved blank would look like the answer had gone missing.
		viewport.scrollTo({
			top: viewport.scrollHeight - anchorSpacer - viewport.clientHeight,
			behavior: 'smooth'
		});
	}

	// The open note — or the open widget or diagram — travels along automatically, like
	// Copilot's current file.
	const autoChip = $derived.by((): ResourceChip | undefined => {
		const candidate = openResourceChip() ?? openNoteChip();
		if (!candidate || chat.autoChipDismissedFor === chipKeyOf(candidate)) return undefined;
		if (chat.chips.some((chip) => chipKeyOf(chip) === chipKeyOf(candidate))) return undefined;
		return candidate;
	});

	function openNoteChip(): ResourceChip | undefined {
		if (!activeNoteId) return undefined;
		const note = shell?.noteTree.find((entry) => entry.id === activeNoteId);
		return note ? { kind: 'note', id: note.id, name: note.title } : undefined;
	}

	/** The widget the chat is about changing, from the chip in effect. */
	const changing = $derived(
		widgetBeingChanged(
			{
				opened: openedToChange(handoff),
				chips: chat.chips,
				dismissed: chat.autoChipDismissedFor,
				openResource
			},
			chipKeyOf,
			(id) => {
				const widget = workspaceViews.widget(id);
				return widget && !widget.archivedAt ? widget.title : undefined;
			}
		)
	);

	$effect(() => onchanging?.(changing?.title));

	function openResourceChip(): ResourceChip | undefined {
		if (!openResource) return undefined;
		if (openResource.kind === 'widget') {
			const widget = workspaceViews.widget(openResource.id);
			return widget ? { kind: 'widget', id: widget.id, name: widget.title } : undefined;
		}
		// A studio conversation already works on its canvas; attaching that same diagram again
		// would hand the agent two copies of the drawing it is editing.
		if (canvas?.diagramId === openResource.id) return undefined;
		const diagram = workspaceViews.diagram(openResource.id);
		return diagram && !diagram.archivedAt
			? { kind: 'diagram', id: diagram.id, name: agentContext.diagramName(diagram) }
			: undefined;
	}

	/**
	 * Whose selection counts. The same note the request is grounded in, so the passage the
	 * composer shows and the passage the run receives can never come from different panes.
	 */
	const focusedNoteId = $derived(workbench.interactionFocusedNoteId ?? workbench.focusedNoteId);

	/**
	 * The passage highlighted right now, attached the way Copilot attaches the current
	 * selection: automatically, but out loud. It follows the caret and is dismissible, and
	 * `requestFor` reads this very chip — never the editor — so what the agent gets is what
	 * the composer showed.
	 */
	const liveSelectionChip = $derived.by(() => {
		const selection = focusedNoteId
			? editorSelectionRegistry.peek(focusedNoteId)?.current
			: undefined;
		const title = selection
			? shell?.noteTree.find((entry) => entry.id === selection.noteId)?.title
			: undefined;
		return agentSelectionContext.live(
			selection
				? { kind: 'selected', selection, noteTitle: title ?? 'Untitled note' }
				: { kind: 'none' },
			chat.chips.filter((chip) => chip.kind === 'selection').map((chip) => chip.id),
			chat.dismissedSelectionId
		);
	});

	// --- @ mention picker ---

	const mentionQuery = $derived(agentContext.query(prompt));
	let highlighted = $state(0);

	/**
	 * The project a mention candidate lives in, so two widgets or notes with one name can be told
	 * apart in the @ menu. A candidate with no project (a connection, say) shows its kind instead.
	 */
	function mentionPlace(candidate: ResourceChip): string | undefined {
		const projectId =
			candidate.kind === 'widget'
				? workspaceViews.widget(candidate.id)?.projectId
				: candidate.kind === 'note' || candidate.kind === 'skill' || candidate.kind === 'folder'
					? shell?.noteTree.find((entry) => entry.id === candidate.id)?.projectId
					: undefined;
		return shell?.projects.find((project) => project.id === projectId)?.name;
	}

	/** Every live widget with its project, to tell a chip from a widget of the same name. */
	const widgetEntries = $derived(workspaceViews.widgetEntries());
	const chipPlace = (chip: ContextChip): string | undefined => namesakeProject(chip, widgetEntries);

	const mentionCandidates = $derived(
		mentionQuery === undefined || !shell
			? []
			: agentContext.candidates(
					mentionQuery,
					shell.noteTree,
					shell.skills,
					resources.availability,
					workspaceViews.mentionableResources(mentionQuery, activeProjectId)
				)
	);
	const visibleChips = $derived(
		chat.chips.map((chip) =>
			chip.kind === 'folder' && shell && resources.availability === 'complete'
				? { ...chip, noteCount: agentContext.folderNotes(shell.noteTree, chip.id).length }
				: chip
		)
	);

	$effect(() => {
		void mentionQuery;
		highlighted = 0;
	});

	/** The tag stays in the sentence; the chip is the same choice, shown as a badge. */
	function pick(candidate: ResourceChip): void {
		replacePrompt(prompt);
		chat.mentionDraft = agentContext.add(chat.mentionDraft, candidate);
		prompt = chat.mentionDraft.present.text;
		chat.addChip(candidate);
		saveDraft();
		textareaRef?.focus();
	}

	function unpick(chip: ContextChip): void {
		// A pinned selection put no token in the sentence, so there is nothing to take back
		// out of it — and its name is a note title the user may well have typed themselves.
		if (chip.kind !== 'selection') {
			chat.mentionDraft = agentContext.remove(chat.mentionDraft, chip);
			prompt = chat.mentionDraft.present.text;
		}
		chat.removeChip(chip);
		// "Change this widget so that" was written for the chip; untouched, it goes with it.
		if (handoff && chip.kind !== 'selection') {
			const left = promptWithoutChip(prompt, chip, handoff, chipKeyOf);
			if (left !== prompt) replacePrompt(left);
		}
		saveDraft();
	}

	/**
	 * The text rules: a chip whose tag the user has typed away is no longer attached.
	 * Done on input rather than in an `$effect` so clearing the prompt to send does
	 * not drop the chips out from under the request being built.
	 */
	let beforeInput: ComposerSelection | undefined;
	function captureInput(event: InputEvent): void {
		const target = event.currentTarget;
		if (!(target instanceof HTMLTextAreaElement)) throw new Error('Expected the chat textarea');
		beforeInput = { from: target.selectionStart, to: target.selectionEnd };
	}
	function replacePrompt(text: string): void {
		prompt = text;
		if (chat.mentionDraft.present.text !== text) {
			chat.mentionDraft = agentContext.start(text);
			chat.chips = chat.chips.filter((chip) => chip.kind === 'selection');
		}
	}
	function handleInput(event: Event): void {
		const target = event.currentTarget;
		if (!(target instanceof HTMLTextAreaElement)) throw new Error('Expected the chat textarea');
		const text = target.value;
		const inputType = event instanceof InputEvent ? event.inputType : '';
		let next: MentionHistory | undefined;
		if (inputType === 'historyUndo' || inputType === 'historyRedo') {
			const restored = agentContext.restore(
				chat.mentionDraft,
				text,
				inputType === 'historyUndo' ? 'undo' : 'redo'
			);
			if (restored.kind === 'restored') next = restored.history;
		} else if (beforeInput) {
			const change = readMentionInput(chat.mentionDraft.present.text, text, beforeInput, inputType);
			if (change.kind === 'edit') next = agentContext.edit(chat.mentionDraft, change.edit);
		} else if (text === chat.mentionDraft.present.text) next = chat.mentionDraft;
		beforeInput = undefined;
		if (!next && chat.mentionDraft.present.references.length)
			toast.info('Context mentions were cleared by this edit. Add them again before sending.');
		chat.mentionDraft = next ?? agentContext.start(text);
		prompt = text;
		const mentioned = new Map(
			chat.mentionDraft.present.references.map(({ chip }) => [`${chip.kind}:${chip.id}`, chip])
		);
		chat.chips = [...chat.chips.filter((chip) => chip.kind === 'selection'), ...mentioned.values()];
		saveDraft();
	}

	/**
	 * The context a prompt travels with — open note, project, handoff. Shared by the
	 * composer and by resubmitting an edited question, so an edited turn is grounded
	 * exactly like a freshly typed one.
	 *
	 * Passages travel as chips. The pinned ones `ChatStore.send` maps itself; the one still
	 * following the caret is added here, from the same derivation the composer renders. The
	 * editor's own selection is never read at this point, so what the agent gets is what the
	 * composer showed — including the case where the user dismissed the chip and gets nothing.
	 */
	function requestFor(
		text: string
	):
		| { kind: 'ready'; request: Omit<RunAgentInput, 'conversationId'> }
		| { kind: 'unavailable'; message: string } {
		const folderIds = chat.chips.flatMap((chip) => (chip.kind === 'folder' ? [chip.id] : []));
		const folders = agentContext.folders(
			shell?.noteTree ?? [],
			folderIds,
			shell ? resources.availability : 'unknown'
		);
		if (folders.kind === 'incomplete')
			return {
				kind: 'unavailable',
				message: 'The workspace is still loading. Wait before sending a folder as context.'
			};
		if (folders.kind === 'missing')
			return {
				kind: 'unavailable',
				message: 'An attached folder is no longer available. Remove it or choose another folder.'
			};
		const contextNoteIds = [
			...new Set([...(autoChip?.kind === 'note' ? [autoChip.id] : []), ...folders.noteIds])
		];
		const contextResources = autoChip ? contextResourceRefOf(autoChip) : [];
		const interactionNoteId = focusedNoteId;
		const interactionProjectId = interactionNoteId
			? shell?.noteTree.find((entry) => entry.id === interactionNoteId)?.projectId
			: activeProjectId;
		return {
			kind: 'ready',
			request: {
				prompt: text,
				...(selectedImages.length ? { images: selectedImages } : {}),
				modelOverride: chat.modelOverride,
				executionModeOverride: chat.executionModeOverride,
				...(handoff?.noteId !== undefined
					? { noteId: handoff.noteId }
					: interactionNoteId !== undefined
						? { noteId: interactionNoteId }
						: {}),
				...(handoff?.projectId !== undefined
					? { projectId: handoff.projectId }
					: interactionProjectId !== undefined
						? { projectId: interactionProjectId }
						: {}),
				// A tagged folder rides in as the notes inside it; the store unions these
				// with the note chips it maps itself.
				...(contextNoteIds.length ? { contextNoteIds } : {}),
				...(contextResources.length ? { contextResources } : {}),
				...(liveSelectionChip ? { selections: [liveSelectionChip.selection] } : {}),
				...(handoff?.requestedSkillNames
					? { requestedSkillNames: [...handoff.requestedSkillNames] }
					: {})
			}
		};
	}

	async function send(): Promise<void> {
		const text = prompt.trim();
		if ((!text && !selectedImages.length) || chat.isStreaming) return;
		const prepared = requestFor(text);
		if (prepared.kind === 'unavailable') {
			toast.error(prepared.message);
			return;
		}
		if (chatRegistry.atStreamLimit()) {
			toast.error(`Only ${MAX_CONCURRENT_STREAMS} chats can run at once. Wait for one to finish.`);
			return;
		}
		// A picture of what the agent last drew travels as context, so its next turn
		// can see its own output instead of reasoning about XML it cannot look at.
		// It goes in its own channel rather than among the attachments: it is not
		// something the user sent, and it must not appear in their message.
		const render = takeCanvasRender(chat.sessionKey);
		const sentImages = selectedImages;
		prompt = '';
		selectedImages = [];
		saveDraft();
		const request = chat.send({
			...prepared.request,
			images: sentImages,
			...(render ? { contextImages: [render] } : {})
		});
		// The tags left with the prompt, so the chips they stood for go too.
		chat.chips = [];
		chat.mentionDraft = agentContext.start('');
		handoff = undefined;
		await tick();
		pinLatestQuestion();
		await request;
	}

	// --- editing a question that was already asked ---

	let editingId = $state<string | undefined>(undefined);
	let editDraft = $state('');

	function startEditing(entry: ChatEntry): void {
		editingId = entry.id;
		editDraft = entryText(entry);
	}

	function cancelEditing(): void {
		editingId = undefined;
		editDraft = '';
	}

	/**
	 * Send an already-asked question again, edited or not. Everything from that turn
	 * onwards is discarded, here and on the server, so the thread reads as though the
	 * question had been asked this way the first time.
	 */
	async function resubmit(entry: ChatEntry, text: string): Promise<void> {
		const trimmed = text.trim();
		if (!trimmed) return;
		const prepared = requestFor(trimmed);
		if (prepared.kind === 'unavailable') {
			toast.error(prepared.message);
			return;
		}
		cancelEditing();
		const started = await chat.resubmit(entry, prepared.request);
		if (!started) {
			toast.error(
				chat.isStreaming ? 'Wait for the current answer to finish.' : 'That could not be resent.'
			);
			return;
		}
		await tick();
		pinLatestQuestion();
	}

	function askAgain(reply: ChatEntry): void {
		const question = chat.precedingUserEntry(reply);
		if (!question) {
			toast.error('The question behind this answer is no longer in the thread.');
			return;
		}
		void resubmit(question, entryText(question));
	}

	function handleEditKeydown(event: KeyboardEvent, entry: ChatEntry): void {
		if (event.key === 'Escape') {
			event.preventDefault();
			cancelEditing();
			return;
		}
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			void resubmit(entry, editDraft);
		}
	}

	async function copyMessage(entry: ChatEntry): Promise<void> {
		await navigator.clipboard.writeText(entryText(entry));
		toast.success('Copied to clipboard.');
	}

	function handleKeydown(event: KeyboardEvent): void {
		if (mentionCandidates.length > 0) {
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				highlighted = (highlighted + 1) % mentionCandidates.length;
				return;
			}
			if (event.key === 'ArrowUp') {
				event.preventDefault();
				highlighted = (highlighted - 1 + mentionCandidates.length) % mentionCandidates.length;
				return;
			}
			if (event.key === 'Enter' || event.key === 'Tab') {
				event.preventDefault();
				const candidate = mentionCandidates[highlighted];
				if (candidate) pick(candidate);
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				const match = MENTION_PATTERN.exec(prompt);
				if (match) {
					chat.mentionDraft = agentContext.edit(chat.mentionDraft, {
						from: match.index + match[1]!.length,
						to: prompt.length,
						text: ''
					});
					prompt = chat.mentionDraft.present.text;
					saveDraft();
				}
				return;
			}
		}
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			void send();
		}
	}

	async function decide(id: string, decision: 'accept' | 'reject') {
		const suggestionId = z
			.string()
			.uuid()
			.transform((value) => value as SuggestionId)
			.parse(id);
		const ok = await decideSuggestion(suggestionId, decision);
		// The tray drops its own card; a decision from the panel must drop this one.
		if (ok) chat.resolveSuggestion(suggestionId);
		if (ok) toast.success(decision === 'accept' ? 'Accepted' : 'Dismissed');
		else toast.error('That did not go through. Try again.');
	}

	async function requestRetry(entry: ChatEntry): Promise<void> {
		try {
			await chat.retry(entry);
			// chisel-ignore fail-loudly:silent-catch -- retry failure is shown while the failed run remains available for another attempt.
		} catch {
			toast.error('That run could not be retried.');
		}
	}

	function useStarter(text: string): void {
		// A handed-over question swaps with the loaded one, so its pinned context stays and the
		// list keeps offering the rest.
		if (handoff?.starters) {
			const current = handoff.prompt;
			prefill({
				...handoff,
				prompt: text,
				starters: [current, ...handoff.starters.filter((starter) => starter !== text)]
			});
			return;
		}
		replacePrompt(text);
		saveDraft();
		textareaRef?.focus();
	}

	function toggleExecutionMode(): void {
		chat.executionModeOverride =
			chat.executionModeOverride === 'auto_accept' ? 'approval_required' : 'auto_accept';
	}
</script>

<!-- The host supplies the remaining height through flex layout. This surface must
     not become a second scroll container when the transcript or draft changes. -->
<div class="flex min-h-0 flex-1 flex-col overflow-clip">
	{#if !agentAvailable}
		<div class="mb-4 rounded-md border border-border bg-muted/50 p-3 text-sm" role="status">
			Agent chat is disabled. Configure <code class="text-xs">OPENROUTER_API_KEY</code> to enable it.
		</div>
	{/if}
	{#if chat.historyError}
		<div role="alert" class="mb-4 text-sm text-destructive">
			{chat.historyError}
			<Button variant="outline" onclick={() => void chat.hydrate(history)}>Retry</Button>
		</div>
	{/if}
	{#if chat.persistenceError}
		<div
			class="mb-4 flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm"
			role="alert"
		>
			<span>{chat.persistenceError}</span>
			<Button
				variant="link"
				class="h-11 shrink-0 px-2"
				onclick={() => chat.resetCorruptPersistence()}
			>
				Reset saved state
			</Button>
		</div>
	{/if}

	<!--
		One measure for the whole column. `max-w-3xl` never binds in the 384px docked
		panel and centres both the transcript and the composer on a full-width page or
		pane, so the same component reads correctly at either width.
	-->
	<div class="mx-auto flex w-full min-h-0 max-w-3xl flex-1 flex-col">
		<ChatThread
			{shell}
			changing={openedToChange(handoff) ? changing?.title : undefined}
			promptOrigin={scheduledOrigin}
			preferences={agentPreferences}
			{sessions}
			{activeNoteId}
			{activeProjectId}
			{showHistory}
			entries={chat.entries}
			loading={chat.loading}
			isStreaming={chat.isStreaming}
			deciding={chat.deciding}
			executionDisabled={!chat.canExecute}
			{editingId}
			bind:editDraft
			bind:viewport
			bind:questionRef
			bind:anchorSpacer
			{showJumpToLatest}
			onswitchconversation={(id) => void openConversation(chat.switchToConversation(id, history))}
			starters={handoff?.starters}
			onstarter={useStarter}
			oneditkeydown={handleEditKeydown}
			onresubmit={(entry, text) => void resubmit(entry, text)}
			oncanceledit={cancelEditing}
			onapprove={(entry, tools) => void chat.decideAll(entry, tools, 'approve')}
			onrejectapproval={(entry, tools) => void chat.decideAll(entry, tools, 'reject')}
			onaskagainapproval={(entry, tools, message) =>
				void chat.rejectWithReason(entry, tools, message)}
			onretry={(entry) => void requestRetry(entry)}
			oncopy={copyMessage}
			onstartediting={startEditing}
			onaskagain={askAgain}
			onsuggestion={(id, decision) => void decide(id, decision)}
			onsuggestionbusy={(id) => suggestionActions.busyIds.includes(id)}
			onjumptolatest={jumpToLatest}
		/>
		{#if studioOffer}
			<!--
				The card's own top padding is inside the animated element, not a gap
				above it: `slide` animates padding, so the offer and the air over it
				leave as one movement rather than the transcript snapping down 16px
				after the card has gone.
			-->
			<div class="shrink-0 pt-4" transition:slide|local={offerMotion}>
				<StudioHandoff
					sessionKey={chat.sessionKey}
					projectId={activeProjectId}
					canvasTab={studioOffer.canvasTab}
				/>
			</div>
		{/if}
		<!-- 24px: the composer is a different kind of thing from the transcript above it,
	     and the gap is what says so. At the old 8px the two read as one cramped stack. -->
		<div class="shrink-0 pt-6">
			<ChatComposer
				bind:prompt
				bind:textareaRef
				placeholder={changing ? 'Ask for a change…' : 'Ask the agent… (@ to add context)'}
				{autoChip}
				liveSelection={liveSelectionChip}
				chips={visibleChips}
				{mentionCandidates}
				{mentionPlace}
				{chipPlace}
				{highlighted}
				{selectedImages}
				agentAvailable={agentAvailable && chat.canExecute}
				isStreaming={chat.isStreaming}
				connection={resources.online ? chat.connection : 'offline'}
				executionMode={chat.executionModeOverride}
				models={agentModels}
				modelOverride={chat.modelOverride}
				defaultModelId={agentDefaults.chatModelId}
				visionModelOverride={chat.visionModelOverride}
				defaultVisionModelId={agentDefaults.visionModelId}
				onmodelchange={(value) => (chat.modelOverride = value)}
				onvisionmodelchange={(value) => (chat.visionModelOverride = value)}
				onremovechip={(chip, automatic) => {
					// Two chips arrive automatic — the open note, widget or diagram, and the live
					// selection — and neither is held in `chat.chips`, so dismissing them is
					// remembering not to offer them again rather than removing anything.
					if (automatic && chip.kind === 'selection') chat.dismissedSelectionId = chip.id;
					else if (automatic) chat.autoChipDismissedFor = chipKeyOf(chip);
					else unpick(chip);
				}}
				onpinselection={(chip) => chat.addChip(chip)}
				onpick={pick}
				onhighlight={(index) => (highlighted = index)}
				onremoveimage={(id) => (selectedImages = selectedImages.filter((image) => image.id !== id))}
				onfiles={(files) => void addImages(files)}
				onkeydown={handleKeydown}
				oninput={handleInput}
				onbeforeinput={captureInput}
				onpaste={pasteImages}
				ontoggleexecutionmode={toggleExecutionMode}
				onsend={() => void send()}
				onstop={() => void chat.stop()}
			/>
		</div>
	</div>
</div>
