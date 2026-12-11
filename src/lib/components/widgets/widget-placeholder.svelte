<script lang="ts" module>
	import type { Widget } from '$lib/models/widgets';

	/** What a person can do about an embed that cannot show its widget, in an editable note. */
	export interface WidgetPlaceholderActions {
		/** Takes the embed out of the note; the widget, if it exists, is untouched. */
		remove(): void;
		/** Opens the chat with a prompt to build a widget in its place. */
		rebuild(): void;
		restore(widget: Widget): void;
		retry(): void;
	}
</script>

<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Icon from '$lib/components/icons';
	import WidgetFrame from './widget-frame.svelte';
	import type { WidgetEmbedState } from './widget-embed';

	let {
		state,
		actions
	}: {
		state: Exclude<WidgetEmbedState, { kind: 'ready' }>;
		/** Absent in a read-only pane, where nothing in the note can change. */
		actions?: WidgetPlaceholderActions;
	} = $props();

	const title = $derived(
		state.kind === 'trashed'
			? state.widget.title
			: state.kind === 'loading'
				? 'Widget'
				: state.kind === 'offline' || state.kind === 'closed'
					? 'Widget not on this device'
					: 'Widget not available'
	);

	const reason = $derived(
		state.kind === 'trashed'
			? actions
				? 'This widget is in the trash. Restore it to use it here again.'
				: 'This widget is in the trash.'
			: state.kind === 'loading'
				? 'Loading the widget…'
				: state.kind === 'deleted'
					? 'This widget was deleted forever, so the note keeps this placeholder.'
					: state.kind === 'not-found'
						? 'No widget with this link is in your workspace, so the note keeps this placeholder.'
						: state.kind === 'offline'
							? 'This widget is not on this device yet. Reconnect to download it.'
							: state.kind === 'closed'
								? 'The workspace is not open on this device, so this widget cannot be shown yet.'
								: `This widget could not be downloaded: ${state.message}`
	);
</script>

<!-- Inside the widget's own frame, so a placeholder sits in the note exactly where the widget
     would, and says what happened and what can be done about it, never just "Loading". -->
<WidgetFrame band={{ title }}>
	<div data-slot="widget-placeholder" data-state={state.kind}>
		{#if state.kind === 'trashed'}
			<div class="flex flex-wrap items-center gap-row">
				<p class="min-w-0 flex-1 text-sm text-foreground">{reason}</p>
				{#if actions}
					<Button variant="outline" size="sm" onclick={() => actions.restore(state.widget)}>
						<Icon.Retry class="size-3.5" />
						Restore
					</Button>
				{/if}
			</div>
		{:else}
			<div class="flex flex-col gap-row">
				<p
					class="text-sm {state.kind === 'loading' ? 'text-muted-foreground' : 'text-foreground'}"
					role={state.kind === 'loading' ? 'status' : undefined}
				>
					{reason}
				</p>
				{#if actions && (state.kind === 'deleted' || state.kind === 'not-found')}
					<div class="flex flex-wrap items-center gap-2">
						<Button variant="outline" size="sm" onclick={actions.remove}>Remove from note</Button>
						<Button
							variant="ghost"
							size="sm"
							class="text-muted-foreground"
							onclick={actions.rebuild}
						>
							<Icon.Suggestion class="size-3.5" />
							Ask the agent to rebuild it
						</Button>
					</div>
				{:else if actions && state.kind === 'failed'}
					<div class="flex">
						<Button variant="outline" size="sm" onclick={actions.retry}>Try again</Button>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</WidgetFrame>
