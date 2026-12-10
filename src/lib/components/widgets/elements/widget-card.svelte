<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';
	import * as Card from '$lib/components/ui/card';
	import { atRoot, enclose } from '../layout/nesting';

	let {
		props,
		children
	}: BaseComponentProps<{ title?: string | null; description?: string | null }> = $props();

	// The root Card is the widget's frame: the band or the page names the widget and carries its
	// description, so the Card lays out its children and draws nothing of its own.
	const root = atRoot();
	enclose();
</script>

{#if root}
	<div
		data-slot="widget-body"
		data-flow="vertical"
		style="--widget-gap: var(--spacing-group)"
		class="flex min-w-0 flex-col gap-(--widget-gap)"
	>
		{@render children?.()}
	</div>
{:else}
	<!-- A nested card's title stays below a section heading (14px against 16px), so the heading
	     remains the largest text in the widget's body. -->
	<Card.Root size="sm" data-slot="widget-card" class="gap-row">
		{#if props.title || props.description}
			<Card.Header class="gap-bind">
				{#if props.title}<Card.Title class="text-sm font-semibold">{props.title}</Card.Title>{/if}
				{#if props.description}<Card.Description>{props.description}</Card.Description>{/if}
			</Card.Header>
		{/if}
		<Card.Content
			data-flow="vertical"
			style="--widget-gap: var(--spacing-row)"
			class="flex flex-col gap-(--widget-gap)">{@render children?.()}</Card.Content
		>
	</Card.Root>
{/if}
