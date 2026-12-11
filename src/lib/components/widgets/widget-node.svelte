<script lang="ts">
	import type { NodeViewProps } from '@tiptap/core';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { widgetTab } from '$lib/stores/workbench/tab-ref';
	import type { WidgetChange, WidgetId } from '$lib/models/widgets';
	import NodeViewWrapper from '$lib/components/edra/NodeViewWrapper.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Icon from '$lib/components/icons';
	import { workspaceSession } from '$lib/factories/workspace/session';
	import { askAgent } from '$lib/client/shell/responsive-surfaces';
	import { widgetEdits, type WidgetEditOutcome } from './widget-edits';
	import { followNewer, widgetEmbedState, type WidgetEmbedState } from './widget-embed';
	import WidgetView from './widget-view.svelte';
	import WidgetPlaceholder, { type WidgetPlaceholderActions } from './widget-placeholder.svelte';
	import type { Widget } from '$lib/models/widgets';
	import { workspaceViews as sourceViews } from '$lib/factories/workspace/session';
	import { todayLocalDate } from '$lib/client/todos/local-date';
	const widgetSources = (widget: Widget) => sourceViews.widgetSources(widget, todayLocalDate());

	let { node, editor, deleteNode }: NodeViewProps = $props();

	// Review panes render notes read-only and without the per-note stores. There the widget
	// is shown as it is saved, and nothing in it can change. Both facts are fixed for the
	// lifetime of a mounted node view, so they are read once.
	const editable = untrack(() => editor.isEditable && editor.perNote !== undefined);
	const widgetId = untrack(() => node.attrs.widgetId as WidgetId | null);
	const resources = workspaceSession.current?.resources;
	const draft = widgetId && editable && resources ? widgetEdits.editor(widgetId) : null;
	if (draft) void draft.open();
	// A read-only pane reads the same record without a draft; the view downloads it when it is
	// not on this device yet, so a miss is answered here too rather than waiting forever.
	const view =
		widgetId && !draft && resources ? resources.view({ type: 'widgets', id: [widgetId] }) : null;

	/**
	 * One state for everything the embed can show. A note with no id names nothing, so it is
	 * not found; a workspace that has not opened yet is still loading.
	 */
	const embed = $derived.by((): WidgetEmbedState => {
		if (!widgetId) return { kind: 'not-found' };
		const access = draft?.state ?? view?.state;
		if (!access || !resources) return { kind: 'loading' };
		// A draft's own value carries the edits this view staged; its record may lag them.
		const reach = !resources.active ? 'closed' : resources.online ? 'online' : 'offline';
		if (access.kind === 'ready' && draft?.value)
			return widgetEmbedState({ kind: 'ready', value: draft.value }, reach);
		return widgetEmbedState(access, reach);
	});

	/** This embed's own edits being written to the queue right now. */
	let writing = $state(0);
	const write = (
		target: NonNullable<typeof draft>,
		id: WidgetId,
		change: WidgetChange
	): Promise<WidgetEditOutcome> => {
		writing += 1;
		return widgetEdits.stage(target, id, change).finally(() => (writing -= 1));
	};

	// A version made elsewhere (the agent's edit, the widget's page) replaces the one this embed
	// opened with as soon as it arrives, unless the embed holds an unsent edit of its own.
	$effect(() => {
		const waiting = writing > 0;
		if (draft?.newer) untrack(() => followNewer(draft, waiting));
	});

	const actions: WidgetPlaceholderActions | undefined = editable
		? {
				remove: () => deleteNode(),
				rebuild: () => askAgent({ prompt: 'Rebuild the missing widget in this note so that' }),
				restore: (widget) =>
					void widgetEdits.changeTrash(widget.id, 'restore').then((outcome) => {
						if (outcome.kind !== 'staged') return;
						// The restore is staged through its own draft; this embed's draft keeps the base
						// it observed until it adopts the workspace's, and without this the embed still
						// read "in the trash" beside a toast saying the widget was restored.
						draft?.adopt();
						toast.success(`Restored “${widget.title}” from the trash.`);
					}),
				retry: () => void (draft ?? view)?.retry()
			}
		: undefined;
</script>

{#snippet open(id: WidgetId)}
	<!-- The editor cancels link clicks inside node views, so the link opens the widget's workbench
	     tab itself, behind the note on ctrl/⌘ as note links do. The href stays for a new browser
	     tab. -->
	<Button
		variant="ghost"
		href={`/widgets/${id}`}
		aria-label="Open widget"
		class="-mt-1 h-7 shrink-0 gap-1.5 rounded-md px-2 text-label text-muted-foreground"
		onclick={(event: MouseEvent) => {
			if (event.shiftKey) return;
			event.preventDefault();
			const tab = widgetTab(id);
			void (event.metaKey || event.ctrlKey
				? workbench.openTabInBackground(tab)
				: workbench.openTab(tab));
		}}
	>
		<Icon.External class="size-3.5" />
		Open
	</Button>
{/snippet}

<!-- `not-prose`: the note's Typography styles stop at the embed, so the widget and its own
     controls look as they do anywhere else in the app. A `group` gap sets it apart from the text
     above and below. -->
<NodeViewWrapper class="not-prose my-group" data-widget-node={widgetId}>
	<div contenteditable="false">
		{#if embed.kind === 'ready'}
			{@const widget = embed.widget}
			<WidgetView
				{widget}
				sources={widgetSources(widget)}
				onChange={draft ? (change) => write(draft, widget.id, change) : undefined}
			>
				{#snippet action()}{@render open(widget.id)}{/snippet}
			</WidgetView>
			{#if draft?.status === 'error'}
				<p role="alert" class="mt-item text-label text-destructive">
					{draft.lastError ?? 'The widget could not be saved'}
				</p>
			{/if}
		{:else}
			<!-- Shown, not dropped: the note still holds the reference, and says what became of it. -->
			<WidgetPlaceholder state={embed} {actions} />
		{/if}
	</div>
</NodeViewWrapper>
