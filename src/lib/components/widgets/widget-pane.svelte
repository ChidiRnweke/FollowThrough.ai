<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { Widget, WidgetChange, WidgetId } from '$lib/models/widgets';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Button } from '$lib/components/ui/button';
	import { Tip } from '$lib/components/ui/tooltip';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Icon from '$lib/components/icons';
	import ConfirmDelete from '$lib/components/shared/confirm-delete.svelte';
	import InlineTitleInput from '$lib/components/shared/inline-title-input.svelte';
	import { AgentAction, agentActions } from '$lib/components/agent';
	import { askAgent } from '$lib/client/shell/responsive-surfaces';
	import { todayLocalDate } from '$lib/client/todos/local-date';
	import { workspaceApplication, type WorkspaceGraph } from '$lib/factories/workspace/session';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { widgetTab } from '$lib/stores/workbench/tab-ref';
	import { widgetEditsOf } from './widget-edits';
	import WidgetView from './widget-view.svelte';
	import WidgetJsonEditor from './widget-json-editor.svelte';
	import { SyncFollower } from './follow-sync.svelte';
	import { shortDate } from './library/widget-meta';

	/**
	 * A widget on its own page, in a workbench tab or at `/widgets/<id>` (design system, "Widget
	 * page"). The header carries the one title, edited in place, a status line that stays, and
	 * the actions; Edit JSON turns the page into a focused editor. A widget in the trash is shown
	 * read-only under a notice that restores it.
	 */
	let {
		widgetId,
		onCloseSplit,
		graph = workspaceApplication
	}: {
		widgetId: WidgetId;
		onCloseSplit?: () => void;
		/** The workspace and its views; a test supplies its own. */
		graph?: WorkspaceGraph;
	} = $props();

	const edits = untrack(() => widgetEditsOf(graph));
	const editor = untrack(() => edits.editor(widgetId));
	void editor.open();
	const views = $derived(graph.views);
	const widget = $derived(editor.state.kind === 'ready' ? editor.value : null);
	const project = $derived(widget ? views.get('projects', widget.projectId) : undefined);
	const notes = $derived.by(() => {
		const placements = views.widgetPlacements();
		return placements.kind === 'known' ? (placements.notes.get(widgetId) ?? []) : undefined;
	});
	const online = $derived(graph.workspace.current?.resources.online ?? false);

	let mode = $state<'widget' | 'json'>('widget');
	/** Each opening of the JSON editor; a reload opens it again on the widget as it is now. */
	let opening = $state(0);

	// A version from sync (an agent's edit, another device) replaces what the page shows once
	// this page has nothing of its own waiting to send or being written, by the rule an embed
	// follows too. The JSON editor keeps the version it opened on and says when the widget moved on.
	const follower = new SyncFollower(() => editor);
	/**
	 * The rename field, open with the title it opened on, or closed. The field reads its text once,
	 * so a name given elsewhere while it is open does not reach it; Enter on that untouched text
	 * must not rename the widget back.
	 */
	let renaming = $state<{ readonly from: string } | null>(null);

	/** "In Planning note and Monthly budget review", or nothing while the notes are not all here. */
	const placementLine = $derived.by(() => {
		if (!notes) return undefined;
		const [first, second, ...rest] = notes.map((note) => note.title);
		if (!first) return 'Not in a note';
		if (!second) return `In ${first}`;
		return rest.length === 0
			? `In ${first} and ${second}`
			: `In ${first} and ${rest.length + 1} more`;
	});

	/**
	 * The save state in words. It stays on screen: "Saved" at rest, "Saving…" while a change is on
	 * its way, "Saved on this device" while offline, and a failure that says so with a retry.
	 */
	const saveLine = $derived.by(() => {
		switch (editor.status) {
			case 'saving':
				return 'Saving…';
			case 'pending':
				return online ? 'Saving…' : 'Saved on this device';
			case 'synced':
				return 'Saved';
			case 'conflict':
				return 'Changed elsewhere · Review in sync';
			default:
				return undefined;
		}
	});

	const trashedLine = $derived.by(() => {
		if (!widget?.archivedAt) return undefined;
		const count = notes?.length ?? 0;
		return [
			`In the trash since ${shortDate(widget.archivedAt)}`,
			count > 0 ? `Shown as a placeholder in ${count} ${count === 1 ? 'note' : 'notes'}` : undefined
		]
			.filter(Boolean)
			.join(' · ');
	});

	const askToChange = (current: Widget) => ({
		prompt: agentActions.widget.prompt,
		projectId: current.projectId,
		chips: [{ kind: 'widget' as const, id: current.id, name: current.title }]
	});

	async function rename(current: Widget, title: string, from: string): Promise<void> {
		renaming = null;
		if (title === from) return;
		const outcome = await follower.write(() => edits.renameIn(editor, current, title));
		if (outcome.kind === 'failure') toast.error(outcome.message);
	}

	async function applyJson(changes: readonly WidgetChange[]): Promise<void> {
		const outcome = await follower.write(() => edits.stageAll(editor, widgetId, changes));
		// The editor checks the same rule first, so a refusal here is a write that changed
		// underneath it; say so and keep the text for another try.
		if (outcome.kind === 'failure') toast.error(outcome.message);
		else mode = 'widget';
	}

	async function trash(current: Widget): Promise<void> {
		if ((await edits.changeTrash(current.id, 'archive')).kind !== 'staged') return;
		toast(`Moved “${current.title}” to the trash.`, {
			duration: 6000,
			action: { label: 'Undo', onClick: () => void restore(current) }
		});
	}

	async function restore(current: Widget): Promise<void> {
		if ((await edits.changeTrash(current.id, 'restore')).kind === 'staged')
			toast(`Restored “${current.title}”.`);
	}

	async function deleteForever(current: Widget): Promise<void> {
		if ((await edits.changeTrash(current.id, 'delete')).kind !== 'staged') return;
		toast(`Deleted “${current.title}” forever.`);
		if (workbench.isWorkbenchPath) await workbench.closeTab(widgetTab(current.id));
		else await goto(`/widgets?projectId=${current.projectId}`);
	}

	async function copyLink(
		current: Widget
	): Promise<{ kind: 'copied' } | { kind: 'failure'; message: string }> {
		try {
			await navigator.clipboard.writeText(`${location.origin}/widgets/${current.id}`);
		} catch (error) {
			const message = 'The link could not be copied. Copy it from the address bar.';
			toast.error(message);
			return { kind: 'failure', message: error instanceof Error ? error.message : message };
		}
		toast('Copied the link to this widget.');
		return { kind: 'copied' };
	}
</script>

{#snippet trail(current: Widget, last: 'widgets' | 'widget')}
	<p class="flex flex-wrap items-center gap-1 text-sm text-brand">
		{#if project}
			<a class="hover:underline" href="/projects/{project.id}">{project.name}</a>
			<span aria-hidden="true">·</span>
		{/if}
		{#if last === 'widgets'}
			<a class="hover:underline" href="/widgets?projectId={current.projectId}">Widgets</a>
		{:else}
			<span>{current.title}</span>
		{/if}
	</p>
{/snippet}

{#snippet menu(current: Widget, compact: boolean)}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="ghost"
					size="icon"
					class="size-11 text-muted-foreground sm:size-9"
					aria-label="Actions for {current.title}"
				>
					<Icon.Ellipsis />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-55">
			{#if compact}
				<DropdownMenu.Item
					onclick={(event) =>
						askAgent(
							askToChange(current),
							event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
						)}
				>
					<Icon.Suggestion /> Change with agent
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item onclick={() => (mode = 'json')}><Icon.Code /> Edit JSON</DropdownMenu.Item>
			<DropdownMenu.Separator />
			<DropdownMenu.Item onclick={() => void copyLink(current)}
				><Icon.Link /> Copy link</DropdownMenu.Item
			>
			<DropdownMenu.Separator />
			<DropdownMenu.Item variant="destructive" onclick={() => void trash(current)}>
				<Icon.Trash /> Move to trash
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

<div
	class="min-h-0 w-full min-w-0 flex-1 overflow-y-auto px-4 pb-10 sm:px-6"
	data-widget-pane={widgetId}
>
	<div
		class="mx-auto flex w-full flex-col gap-group pt-6 sm:pt-10 {mode === 'json'
			? 'max-w-6xl'
			: 'max-w-3xl'}"
	>
		{#if widget && mode === 'json' && !widget.archivedAt}
			{@const current = widget}
			{#key opening}
				<WidgetJsonEditor
					widget={current}
					onapply={applyJson}
					oncancel={() => (mode = 'widget')}
					onreload={() => (opening += 1)}
				>
					{#snippet header()}{@render trail(current, 'widget')}{/snippet}
				</WidgetJsonEditor>
			{/key}
		{:else if widget}
			{@const current = widget}
			{@const trashed = current.archivedAt !== undefined}
			<header class="flex items-start gap-3">
				<div class="flex min-w-0 flex-1 flex-col">
					{@render trail(current, 'widgets')}
					<div class="group/title mt-1 flex min-h-9 min-w-0 items-center gap-1">
						{#if renaming}
							{@const from = renaming.from}
							<InlineTitleInput
								initialValue={from}
								label="Widget name"
								onsubmit={(title) => void rename(current, title, from)}
								oncancel={() => (renaming = null)}
							/>
						{:else}
							<h1 class="page-title min-w-0 break-words" data-slot="widget-page-title">
								{current.title}
							</h1>
							{#if !trashed}
								<Tip text="Rename">
									{#snippet children({ props })}
										<Button
											{...props}
											variant="ghost"
											size="icon-sm"
											class="size-11 shrink-0 text-muted-foreground hover:text-foreground sm:size-8"
											aria-label="Rename widget"
											onclick={() => (renaming = { from: current.title })}
										>
											<Icon.Edit />
										</Button>
									{/snippet}
								</Tip>
							{/if}
						{/if}
					</div>
					{#if trashed}
						<p class="mt-1.5 text-label text-muted-foreground">{trashedLine}</p>
					{:else if editor.status === 'error'}
						<p class="mt-1.5 flex items-center gap-1 text-label text-destructive" role="alert">
							Not saved ·
							<Button
								variant="link"
								class="h-auto p-0 text-label text-destructive"
								onclick={() => void editor.retry()}>Try again</Button
							>
						</p>
					{:else}
						<p class="mt-1.5 text-label text-muted-foreground" role="status">
							{[saveLine, placementLine].filter(Boolean).join(' · ')}
						</p>
					{/if}
				</div>
				{#if !trashed}
					<div class="flex shrink-0 items-center gap-1">
						<div class="hidden sm:block">
							<AgentAction
								action={agentActions.widget}
								variant="outline"
								class="h-9 px-3"
								context={askToChange(current)}
							/>
						</div>
						<div class="hidden sm:block">{@render menu(current, false)}</div>
						<div class="sm:hidden">{@render menu(current, true)}</div>
					</div>
				{/if}
				{#if onCloseSplit}
					<Tip text="Close split view">
						{#snippet children({ props })}
							<Button
								{...props}
								variant="ghost"
								size="icon-sm"
								class="shrink-0"
								aria-label="Close split view"
								onclick={onCloseSplit}
							>
								<Icon.Close />
							</Button>
						{/snippet}
					</Tip>
				{/if}
			</header>
			{#if trashed}
				<div
					role="status"
					class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-muted px-4 py-3 text-sm text-foreground"
				>
					<Icon.Trash class="size-4 shrink-0 text-muted-foreground" />
					<p class="min-w-0 grow basis-56">
						This widget is in the trash. It cannot be changed until you restore it.
					</p>
					<div class="flex items-center gap-1">
						<Button variant="outline" size="sm" onclick={() => void restore(current)}>
							<Icon.Undo data-icon="inline-start" />
							Restore
						</Button>
						<ConfirmDelete
							title="Delete “{current.title}” forever?"
							description="Notes that show it keep a placeholder. This cannot be undone."
							confirmLabel="Delete forever"
							onconfirm={() => deleteForever(current)}
						>
							{#snippet trigger(props)}
								<Button {...props} variant="ghost" size="sm" class="text-muted-foreground"
									>Delete forever</Button
								>
							{/snippet}
						</ConfirmDelete>
					</div>
				</div>
			{/if}
			<!-- A trashed widget takes the read-only look of its disabled controls and nothing more: a
			     60% fade on top took muted labels to 2.35:1 on paper; the disabled look keeps them at
			     4.95:1 in light and 7.29:1 in dark. -->
			<div class="w-full max-w-160" data-slot="widget-page-body">
				<WidgetView
					surface="page"
					widget={current}
					sources={views.widgetSources(current, todayLocalDate())}
					onChange={trashed
						? undefined
						: (change) => follower.write(() => edits.stage(editor, widgetId, change))}
				/>
			</div>
		{:else if editor.state.kind === 'deleted' || editor.state.kind === 'unavailable'}
			<div class="flex flex-col items-start gap-row" role="alert">
				<h1 class="page-title">Widget not found</h1>
				<p class="text-sm text-muted-foreground">
					{editor.state.kind === 'deleted'
						? 'This widget was deleted forever.'
						: 'No widget with this link is on this device or on the server.'}
				</p>
				<Button variant="outline" href="/widgets">Go to widgets</Button>
			</div>
		{:else if editor.state.kind === 'failure'}
			<p role="alert" class="text-sm text-destructive">{editor.state.message}</p>
		{:else}
			<Skeleton class="h-40 w-full rounded-2xl" />
		{/if}
	</div>
</div>
