<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';
	import { cn } from '$lib/utils.js';
	import { layoutGap } from '../layout/layout-gap';

	let {
		props,
		children
	}: BaseComponentProps<{
		direction?: 'vertical' | 'horizontal' | null;
		gap?: 'sm' | 'md' | 'lg' | null;
	}> = $props();
</script>

<div
	data-slot="widget-stack"
	class={cn(
		'flex',
		props.direction === 'horizontal' ? 'flex-row flex-wrap items-center' : 'flex-col',
		layoutGap[props.gap ?? 'md']
	)}
>
	{@render children?.()}
</div>
