<script lang="ts" module>
	import type { DrawioCardPreviewSize } from './commands/nodes.js';

	/**
	 * The tallest a drawing is drawn, by how the card fits its pane. In a note or a full review
	 * it is the 384px the card has always allowed. In a pane with a height cap (a 160px approval
	 * half) the card is its title row and a drawing small enough to be seen whole there.
	 */
	const DRAWING_HEIGHT = { full: 384, bounded: 48 } as const;
	/** The shape reserved for a stored preview that states no size of its own. */
	const DEFAULT_RATIO = 2;

	/** The box the drawing is laid out in: its own shape, scaled down to the height allowed. */
	const drawingBox = (size: DrawioCardPreviewSize, maxHeight: number) => {
		if (size.kind === 'unsized') return { width: maxHeight * DEFAULT_RATIO, height: maxHeight };
		const scale = Math.min(1, maxHeight / size.height);
		return { width: size.width * scale, height: size.height * scale };
	};
</script>

<script lang="ts">
	import type { NodeViewProps } from '@tiptap/core';
	import type { DrawioEmbedView, DrawioOptions } from './commands/nodes.js';
	import { Button } from '$lib/components/ui/button';
	import * as Icon from '$lib/components/icons';
	import EmptyState from '$lib/components/shared/empty-state.svelte';
	import SafeSvgPreview from '$lib/components/shared/safe-svg-preview.svelte';
	import { cn } from '$lib/utils';
	import { NodeViewWrapper } from './index.js';

	/**
	 * What this editor can say about the embed: the app's answer, or that it was not asked. Every
	 * editor and pane that draws a note's content asks; only the skill editor does not.
	 */
	type DrawioCardState = DrawioEmbedView | { readonly kind: 'not_resolved_here' };

	const { node, extension }: NodeViewProps = $props();
	// Tiptap types Extension.options as any; this node view is configured with DrawioOptions.
	const options = $derived(extension.options as DrawioOptions);
	const bounded = $derived(options.fit === 'bounded');
	const reference = $derived(node.attrs.diagramId as string);
	const embed: DrawioCardState = $derived(
		options.getDiagram ? options.getDiagram(reference) : { kind: 'not_resolved_here' }
	);
	const title = $derived(
		embed.kind === 'resolved' || embed.kind === 'trashed'
			? (embed.diagram.title ?? 'Untitled diagram')
			: 'draw.io diagram'
	);
	const href = $derived(
		embed.kind === 'resolved' && !bounded ? options.resolveHref?.(reference) : undefined
	);
	/** Why the card shows no drawing, in the same words wherever it is drawn. */
	const absence = $derived(
		embed.kind === 'resolved'
			? {
					icon: Icon.Diagram,
					title: 'No preview yet.',
					hint: 'Publish the diagram in draw.io to show it here.'
				}
			: embed.kind === 'trashed'
				? {
						icon: Icon.Trash,
						title: 'This diagram is in the trash.',
						hint: 'Restore it from the trash to show it here.'
					}
				: embed.kind === 'unavailable'
					? {
							icon: Icon.Diagram,
							title: 'This diagram is not available.',
							hint: 'It was deleted, belongs to another project, or is not on this device yet.'
						}
					: // The skill editor is not given a project's diagrams; it says where to look.
						{ icon: Icon.Diagram, title: 'Open the note to see this diagram.', hint: undefined }
	);
</script>

<NodeViewWrapper
	class={cn(
		'diagram-node overflow-hidden rounded-md border border-border',
		bounded ? 'my-1.5!' : 'my-4!'
	)}
	contenteditable={false}
>
	<div
		class={cn(
			'flex items-center gap-2 border-b border-border',
			bounded ? 'min-h-8 px-2 py-1' : 'min-h-11 px-3 py-2'
		)}
	>
		<Icon.Diagram class="size-4 text-primary" />
		<!-- Bounded, the row is one line tall: the note's paragraph spacing would double it. -->
		<p class={cn('min-w-0 flex-1 truncate text-sm font-medium', bounded && 'my-0!')}>{title}</p>
		<span class="text-xs text-muted-foreground" role="status">
			{#if embed.kind === 'resolved'}
				{embed.preview.kind === 'stored' ? 'Saved' : 'Not published'}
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
	<div
		class={cn(
			'flex items-center justify-center overflow-x-auto bg-background',
			bounded ? 'p-1' : 'min-h-24 p-4'
		)}
	>
		{#if embed.kind === 'resolved' && embed.preview.kind === 'stored'}
			<!-- The drawing on its own white page in both themes: see "Diagram paper" in layout.css. -->
			<div class="diagram-paper min-w-0">
				<SafeSvgPreview
					svg={embed.preview.svg}
					alt="Preview of {title}"
					box={drawingBox(embed.preview.size, DRAWING_HEIGHT[options.fit])}
					class="max-w-full object-contain"
				/>
			</div>
		{:else if bounded}
			<p class="my-0! px-1.5 py-1 text-xs text-muted-foreground">
				{absence.title}{absence.hint ? ` ${absence.hint}` : ''}
			</p>
		{:else}
			<EmptyState icon={absence.icon} title={absence.title} hint={absence.hint} />
		{/if}
	</div>
</NodeViewWrapper>
