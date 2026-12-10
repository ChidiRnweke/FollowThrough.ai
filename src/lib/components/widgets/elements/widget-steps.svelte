<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';

	let {
		props
	}: BaseComponentProps<{
		items: readonly { title: string; text?: string | null }[];
	}> = $props();

	const items = $derived(Array.isArray(props.items) ? props.items : []);
</script>

<!-- The widget numbers the steps, in a muted column of tabular figures, so an author's titles
     carry no numbers. Two columns where the widget has room, read across. -->
<ol data-slot="widget-steps" class="grid grid-cols-1 gap-y-group @md:grid-cols-2 @md:gap-x-8">
	{#each items as item, index (index)}
		<li class="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 text-sm">
			<span class="font-medium text-muted-foreground tabular-nums">{index + 1}</span>
			<div class="flex min-w-0 flex-col gap-bind text-foreground">
				<p class="font-semibold">{item.title}</p>
				{#if item.text}<p>{item.text}</p>{/if}
			</div>
		</li>
	{/each}
</ol>
