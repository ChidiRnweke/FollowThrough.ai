<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';

	let { props }: BaseComponentProps<{ text: string; level?: 2 | 3 | 4 | null }> = $props();

	// A section heading (levels 2 and 3) is the largest text in a widget's body; level 4 titles
	// a block at body size. What follows a heading binds to it (`layout.css`).
	const level = $derived(props.level ?? 3);
</script>

<svelte:element
	this={`h${level}`}
	data-slot="widget-heading"
	class={level === 4 ? 'text-sm font-semibold text-foreground' : 'section-title text-foreground'}
	>{props.text}</svelte:element
>
