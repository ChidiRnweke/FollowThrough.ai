<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';
	import { cn } from '$lib/utils.js';
	import { layoutGap, type LayoutGap } from '../layout/layout-gap';
	import { enclose } from '../layout/nesting';

	let {
		props,
		children
	}: BaseComponentProps<{
		direction?: 'vertical' | 'horizontal' | null;
		gap?: LayoutGap | null;
	}> = $props();

	enclose();
</script>

<div
	data-slot="widget-stack"
	data-flow={props.direction === 'horizontal' ? undefined : 'vertical'}
	style={layoutGap[props.gap ?? 'md']}
	class={cn(
		'flex min-w-0 gap-(--widget-gap)',
		props.direction === 'horizontal' ? 'flex-row flex-wrap items-start' : 'flex-col'
	)}
>
	{@render children?.()}
</div>
