<script lang="ts">
	import { workspaceViews } from '$lib/factories/workspace/session';
	import type { NodeViewProps } from '@tiptap/core';
	import { untrack } from 'svelte';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { widgetTab } from '$lib/stores/workbench/tab-ref';
	import type { WidgetId } from '$lib/models/widgets';
	import NodeViewWrapper from '$lib/components/edra/NodeViewWrapper.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Icon from '$lib/components/icons';
	import { workspaceSession } from '$lib/factories/workspace/session';
	import { widgetEdits } from './widget-edits';
	import WidgetView from './widget-view.svelte';
	import WidgetFrame from './widget-frame.svelte';
	import type { Widget } from '$lib/models/widgets';
	import { workspaceViews as sourceViews } from '$lib/factories/workspace/session';
	import { todayLocalDate } from '$lib/client/todos/local-date';
	const widgetSources = (widget: Widget) => sourceViews.widgetSources(widget, todayLocalDate());

	let { node, editor }: NodeViewProps = $props();

	// Review panes render notes read-only and without the per-note stores. There the widget
	// is shown as it is saved, and nothing in it can change. Both facts are fixed for the
	// lifetime of a mounted node view, so they are read once.
	const editable = untrack(() => editor.isEditable && editor.perNote !== undefined);
	const widgetId = untrack(() => node.attrs.widgetId as WidgetId | null);
	const draft =
		widgetId && editable && workspaceSession.current ? widgetEdits.editor(widgetId) : null;
	if (draft) void draft.open();

	const widget = $derived(
		draft
			? draft.state.kind === 'ready'
				? draft.value
				: null
			: widgetId
				? (workspaceViews.get('widgets', widgetId) ?? null)
				: null
	);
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
		{#if widget?.archivedAt && widgetId}
			<!-- Shown, not dropped: the note still holds the reference and the widget can come back. -->
			<WidgetFrame title={widget.title}>
				<div class="flex flex-wrap items-center gap-row text-sm">
					<p class="min-w-0 flex-1 text-muted-foreground">This widget is in the trash.</p>
					{#if editable}
						<Button
							variant="outline"
							size="sm"
							onclick={() => void widgetEdits.changeTrash(widgetId, 'restore')}>Restore</Button
						>
					{/if}
				</div>
			</WidgetFrame>
		{:else if widget && widgetId}
			<WidgetView
				{widget}
				sources={widgetSources(widget)}
				onChange={draft ? (change) => widgetEdits.stage(draft, widgetId, change) : undefined}
			>
				{#snippet action()}{@render open(widgetId)}{/snippet}
			</WidgetView>
			{#if draft?.status === 'error'}
				<p role="alert" class="mt-item text-label text-destructive">
					{draft.lastError ?? 'The widget could not be saved'}
				</p>
			{/if}
		{:else if draft?.state.kind === 'failure'}
			<WidgetFrame title="Widget">
				<p class="text-sm text-muted-foreground">This widget is no longer available.</p>
			</WidgetFrame>
		{:else}
			<WidgetFrame title="Widget">
				<p class="text-sm text-muted-foreground">Loading the widget…</p>
			</WidgetFrame>
		{/if}
	</div>
</NodeViewWrapper>
