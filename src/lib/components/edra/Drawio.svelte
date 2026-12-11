<script lang="ts">
	import type { NodeViewProps } from '@tiptap/core';
	import type { DrawioEmbedView, DrawioOptions } from './commands/nodes.js';
	import { Button } from '$lib/components/ui/button';
	import * as Icon from '$lib/components/icons';
	import EmptyState from '$lib/components/shared/empty-state.svelte';
	import SafeSvgPreview from '$lib/components/shared/safe-svg-preview.svelte';
	import { NodeViewWrapper } from './index.js';

	/**
	 * What this editor can say about the embed: the app's answer, or that it was not asked. Every
	 * editor and pane that draws a note's content asks; only the skill editor does not.
	 */
	type DrawioCardState = DrawioEmbedView | { readonly kind: 'not_resolved_here' };

	const { node, extension }: NodeViewProps = $props();
	// Tiptap types Extension.options as any; this node view is configured with DrawioOptions.
	const options = $derived(extension.options as DrawioOptions);
	const reference = $derived(node.attrs.diagramId as string);
	const embed: DrawioCardState = $derived(
		options.getDiagram ? options.getDiagram(reference) : { kind: 'not_resolved_here' }
	);
	const title = $derived(
		embed.kind === 'resolved' || embed.kind === 'trashed'
			? (embed.diagram.title ?? 'Untitled diagram')
			: 'draw.io diagram'
	);
	const href = $derived(embed.kind === 'resolved' ? options.resolveHref?.(reference) : undefined);
</script>

<NodeViewWrapper
	class="diagram-node my-4! overflow-hidden rounded-md border border-border"
	contenteditable={false}
>
	<div class="flex min-h-11 items-center gap-2 border-b border-border px-3 py-2">
		<Icon.Diagram class="size-4 text-primary" />
		<p class="min-w-0 flex-1 truncate text-sm font-medium">{title}</p>
		<span class="text-xs text-muted-foreground" role="status">
			{#if embed.kind === 'resolved'}
				{embed.diagram.renderedSvg ? 'Saved' : 'Not published'}
			{:else if embed.kind === 'trashed'}
				In the trash
			{:else if embed.kind === 'unavailable'}
				Unavailable
			{:else}
				Not shown here
			{/if}
		</span>
		{#if href}
			<Button {href} variant="ghost" size="sm">
				<Icon.External />
				Open in draw.io
			</Button>
		{/if}
	</div>
	<div class="flex min-h-24 items-center justify-center overflow-x-auto bg-background p-4">
		{#if embed.kind === 'resolved' && embed.diagram.renderedSvg}
			<!-- The drawing on its own white page in both themes: see "Diagram paper" in layout.css. -->
			<div class="diagram-paper min-w-0">
				<SafeSvgPreview
					svg={embed.diagram.renderedSvg}
					alt="Preview of {title}"
					class="max-h-96 max-w-full object-contain"
				/>
			</div>
		{:else if embed.kind === 'resolved'}
			<EmptyState
				icon={Icon.Diagram}
				title="No preview yet."
				hint="Publish the diagram in draw.io to show it here."
			/>
		{:else if embed.kind === 'trashed'}
			<EmptyState
				icon={Icon.Trash}
				title="This diagram is in the trash."
				hint="Restore it from the trash to show it here."
			/>
		{:else if embed.kind === 'unavailable'}
			<EmptyState
				icon={Icon.Diagram}
				title="This diagram is not available."
				hint="It was deleted, belongs to another project, or is not on this device yet."
			/>
		{:else}
			<!-- The skill editor is not given a project's diagrams; it says where the diagram can be
			     seen. -->
			<EmptyState icon={Icon.Diagram} title="Open the note to see this diagram." />
		{/if}
	</div>
</NodeViewWrapper>
