<script lang="ts">
	import type { ShellContext } from '$lib/models/workspace-views';

	import type {
		AgentModel,
		AgentPreferenceValues,
		ContextResourceRef,
		Conversation
	} from '$lib/models/agent';
	import type { AgentModelDefaults } from '$lib/models/agent/model-label';
	import type { NoteId } from '$lib/models/notes';
	import type { ProjectId } from '$lib/models/projects';

	import { Button } from '$lib/components/ui/button';
	import { Tip } from '$lib/components/ui/tooltip';
	import { ScrollArea } from '$lib/components/ui/scroll-area';
	import { Separator } from '$lib/components/ui/separator';
	import * as Sheet from '$lib/components/ui/sheet';
	import * as Icon from '$lib/components/icons';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { chatTab, searchTab } from '$lib/stores/workbench/tab-ref';
	import { chatRegistry } from '$lib/stores/agent/registries/chat-registry.svelte';
	import ErrorBoundary from '$lib/components/layout/error-boundary.svelte';
	import { rightPanel } from '$lib/stores/shell/right-panel.svelte';
	import ChatPanel from '../../chat/workspace/chat-panel.svelte';
	import { widgetBeingChanged } from '../../chat/workspace/widget-focus';
	import { agentContext } from '$lib/factories/agent/context';
	import { workspaceViews } from '$lib/factories/workspace/session';
	import MemoryPanel from '../../memory/workspace/memory-panel.svelte';
	import SuggestionsPanel from '../../suggestions/workspace/suggestions-panel.svelte';
	import TodoDetailPanel from '../../todos/workspace/todo-detail-panel.svelte';
	import GlobalSearchPanel from '../../search/global-search-panel.svelte';

	let {
		shell,
		sessions,
		agentPreferences,
		agentModels,
		agentDefaults,
		agentAvailable,
		activeNoteId,
		openResource,
		activeProjectId,
		docked
	}: {
		shell?: ShellContext;
		sessions: readonly Conversation[];
		agentPreferences: AgentPreferenceValues;
		agentModels: readonly AgentModel[];
		agentDefaults: AgentModelDefaults;
		agentAvailable: boolean;
		activeNoteId?: NoteId;
		openResource?: Extract<ContextResourceRef, { kind: 'widget' | 'diagram' }>;
		activeProjectId?: ProjectId;
		/**
		 * Beside the content rather than a sheet over it. The app shell decides, because it alone
		 * sees the content and the panel together.
		 */
		docked: boolean;
	} = $props();

	// The landmark keeps a plain noun — an accessible name is how the panel is found
	// in a landmark list, not where it makes its case. The heading is the case: the
	// surface drives an agent that writes notes, todos and memory, and "Agent" alone
	// let it read as a chatbot.
	const landmarkTitles = {
		chat: 'Agent',
		'todo-detail': 'Todo',
		'project-memory': 'Project memory',
		suggestions: 'Suggestions',
		search: 'Search',
		closed: ''
	} as const;

	// The `w-96` below is mirrored by `RIGHT_PANEL_WIDTH_PX` in `$lib/models/workspace`,
	// which the shell reserves out of the sidebar's width budget. Change both together.
	const open = $derived(rightPanel.mode !== 'closed');
	// Only one surface is ever mounted. The sheet's overlay is portaled and has no
	// responsive class of its own, so leaving it mounted behind the docked aside
	// dimmed and blurred the whole app on desktop.
	// Re-resolves when "New chat" swaps the key, which is what re-keys the panel
	// onto a fresh transcript. `resident` rather than `for`: the panel's hold is
	// taken once, by the store itself, and must not be bumped per read.
	const chatSession = $derived(chatRegistry.resident(rightPanel.chatSessionKey));
	// While the chat's widget chip is in effect, the chat is about changing that widget; take the
	// chip away and the heading goes with it.
	const changing = $derived(
		chatSession
			? widgetBeingChanged(
					{
						chips: chatSession.chips,
						dismissed: chatSession.autoChipDismissedFor,
						openResource
					},
					(chip) => agentContext.chipKeyOf(chip),
					(id) => {
						const widget = workspaceViews.widget(id);
						return widget && !widget.archivedAt ? widget.title : undefined;
					}
				)
			: undefined
	);
	const headings = $derived({
		...landmarkTitles,
		chat: changing ? `Change ${changing.title}` : 'Let FollowThrough act'
	});

	// Keep the last visible mode rendered while the close animation runs.
	let renderedMode = $state<Exclude<typeof rightPanel.mode, 'closed'>>('chat');
	$effect(() => {
		if (rightPanel.mode !== 'closed') renderedMode = rightPanel.mode;
	});
</script>

{#snippet chatHeaderActions()}
	<!-- The same session key, so the transcript moves into the workbench rather
	     than forking: the tab and the panel are two views of one conversation. -->
	<Tip text="Open in workbench">
		{#snippet children({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon-sm"
				aria-label="Open chat in workbench"
				onclick={() => {
					void workbench.openTab(chatTab(rightPanel.chatSessionKey));
					rightPanel.close();
				}}
			>
				<Icon.External data-icon />
			</Button>
		{/snippet}
	</Tip>
	<Tip text="New chat">
		{#snippet children({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon-sm"
				aria-label="New chat"
				onclick={() => rightPanel.newChat()}
			>
				<Icon.Plus data-icon />
			</Button>
		{/snippet}
	</Tip>
{/snippet}

{#if docked}
	<aside
		class="flex shrink-0 overflow-hidden rounded-xl bg-sidebar transition-[width,margin] duration-(--duration-panel) ease-(--ease-standard) {open
			? 'my-2 mr-2 w-96 ring-1 ring-foreground/10'
			: 'my-0 mr-0 w-0 ring-0'}"
		aria-label={landmarkTitles[renderedMode]}
		aria-hidden={!open}
		inert={!open}
	>
		<div class="flex min-h-0 w-96 shrink-0 flex-col">
			<header class="flex h-12 shrink-0 items-center justify-between px-4">
				<h2 class="truncate text-sm font-medium">{headings[renderedMode]}</h2>
				<div class="flex items-center gap-1">
					{#if renderedMode === 'chat'}
						{@render chatHeaderActions()}
					{/if}
					<Tip text="Close panel">
						{#snippet children({ props })}
							<Button
								{...props}
								variant="ghost"
								size="icon-sm"
								aria-label="Close panel"
								onclick={() => rightPanel.close()}
							>
								<Icon.Close data-icon />
							</Button>
						{/snippet}
					</Tip>
				</div>
			</header>
			<Separator />
			<!-- `safe-panel-bottom` matches the mobile sheet and the full-page route, which
			     both already have it; without it the composer sat flush on the panel edge. -->
			<div
				class="safe-panel-bottom min-h-0 flex-1 px-4 pt-4 {renderedMode === 'chat'
					? 'flex flex-col overflow-clip'
					: 'overflow-hidden'}"
			>
				<!--
					The boundary starts here, below the header: a panel that fails must
					still be closable, so the close button above stays outside it.
				-->
				<ErrorBoundary label="the {landmarkTitles[renderedMode].toLowerCase()} panel">
					{#if renderedMode === 'chat'}
						<!-- Keyed on the session: "New chat" mints a new session, and the panel that hydrates
						     it does so on mount. Without the remount the new chat never refreshes the workspace
						     when its run changes notes or todos. -->
						{#key chatSession}
							<ChatPanel
								chat={chatSession}
								{shell}
								{sessions}
								{activeNoteId}
								{openResource}
								{activeProjectId}
								{agentPreferences}
								{agentModels}
								{agentDefaults}
								{agentAvailable}
								registerComposerFocus={(focus) => rightPanel.registerChatComposerFocus(focus)}
								requestedConversationId={rightPanel.requestedConversationId}
								onconversationshown={() => rightPanel.conversationShown()}
							/>
						{/key}
					{:else if renderedMode === 'todo-detail'}
						<!-- The gutter is the scrollbar's: it overlays the viewport's right edge
						     rather than reserving space, so a full-width field underneath it
						     loses its border to the track. -->
						<ScrollArea class="h-full">
							<div class="pr-3">
								<TodoDetailPanel todoId={rightPanel.todoId} notes={shell?.noteTree} />
							</div>
						</ScrollArea>
					{:else if renderedMode === 'project-memory'}
						<MemoryPanel />
					{:else if renderedMode === 'suggestions'}
						<ScrollArea class="h-full">
							<div class="pr-3">
								<SuggestionsPanel />
							</div>
						</ScrollArea>
					{:else if renderedMode === 'search'}
						<GlobalSearchPanel
							projects={shell?.projects ?? []}
							onMoveToCanvas={() => {
								void workbench.openTab(searchTab());
								rightPanel.close();
							}}
						/>
					{/if}
				</ErrorBoundary>
			</div>
		</div>
	</aside>
{:else}
	<Sheet.Root
		open={open && renderedMode !== 'todo-detail'}
		onOpenChange={(value) => {
			if (!value) rightPanel.close();
		}}
	>
		<!-- chisel-ignore design-system:no-pure-black -- Overlay scrim: dimming the workspace behind the sheet is mode-independent black; the token set has no scrim token. -->
		<Sheet.Content
			side="right"
			class="flex w-full max-w-full flex-col p-0 sm:max-w-sm"
			overlayProps={{ class: 'bg-black/60 supports-backdrop-filter:backdrop-blur-none' }}
			showCloseButton={false}
			onCloseAutoFocus={(event) => {
				if (renderedMode !== 'chat') return;
				event.preventDefault();
				rightPanel.restoreChatTriggerFocus();
			}}
		>
			<Sheet.Header class="shrink-0 border-b border-border px-4 py-3">
				<!--
					The header owns its close button rather than using the sheet's built-in
					one: that one is absolute at `top-4 right-4` and lands on top of the chat
					header actions. In-flow, the row matches the docked header above.
				-->
				<div class="flex items-center justify-between gap-2">
					<Sheet.Title>{headings[renderedMode]}</Sheet.Title>
					<div class="flex items-center gap-1">
						{#if renderedMode === 'chat'}
							{@render chatHeaderActions()}
						{/if}
						<Tip text="Close panel">
							{#snippet children({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon-sm"
									aria-label="Close panel"
									onclick={() => rightPanel.close()}
								>
									<Icon.Close data-icon />
								</Button>
							{/snippet}
						</Tip>
					</div>
				</div>
			</Sheet.Header>
			<div
				class="min-h-0 flex-1 p-4 {renderedMode === 'chat'
					? 'safe-panel-bottom flex flex-col overflow-clip'
					: 'overflow-y-auto'}"
			>
				<ErrorBoundary label="the {landmarkTitles[renderedMode].toLowerCase()} panel">
					{#if renderedMode === 'chat'}
						<!-- Keyed on the session: "New chat" mints a new session, and the panel that hydrates
						     it does so on mount. Without the remount the new chat never refreshes the workspace
						     when its run changes notes or todos. -->
						{#key chatSession}
							<ChatPanel
								chat={chatSession}
								{shell}
								{sessions}
								{activeNoteId}
								{openResource}
								{activeProjectId}
								{agentPreferences}
								{agentModels}
								{agentDefaults}
								{agentAvailable}
								registerComposerFocus={(focus) => rightPanel.registerChatComposerFocus(focus)}
								requestedConversationId={rightPanel.requestedConversationId}
								onconversationshown={() => rightPanel.conversationShown()}
							/>
						{/key}
					{:else if renderedMode === 'project-memory'}
						<MemoryPanel />
					{:else if renderedMode === 'suggestions'}
						<SuggestionsPanel />
					{:else if renderedMode === 'search'}
						<GlobalSearchPanel
							projects={shell?.projects ?? []}
							onMoveToCanvas={() => {
								void workbench.openTab(searchTab());
								rightPanel.close();
							}}
						/>
					{/if}
				</ErrorBoundary>
			</div>
		</Sheet.Content>
	</Sheet.Root>
{/if}
