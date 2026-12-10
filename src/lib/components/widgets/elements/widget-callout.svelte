<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';
	import * as Icon from '$lib/components/icons';

	let {
		props
	}: BaseComponentProps<{
		title?: string | null;
		text: string;
		tone?: 'info' | 'warning' | null;
	}> = $props();

	// A note set apart by the muted wash and its icon, never an edge bar or a tinted fill. A
	// warning changes the icon and its colour; the text stays in the foreground ink.
	const warning = $derived(props.tone === 'warning');
</script>

<aside
	data-slot="widget-callout"
	data-tone={props.tone ?? 'info'}
	class="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5 rounded-lg bg-muted px-4 py-3 text-sm text-foreground"
>
	{#if warning}
		<Icon.Warning class="mt-0.5 size-4 text-warning" />
	{:else}
		<Icon.Info class="mt-0.5 size-4 text-muted-foreground" />
	{/if}
	<div class="flex min-w-0 flex-col gap-bind">
		{#if props.title}<p class="font-semibold">{props.title}</p>{/if}
		<p>{props.text}</p>
	</div>
</aside>
