<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';
	import { cn } from '$lib/utils.js';
	import { layoutGap, type LayoutGap } from '../layout/layout-gap';
	import { enclose } from '../layout/nesting';

	let { props, children }: BaseComponentProps<{ columns: 1 | 2 | 3 | 4; gap?: LayoutGap | null }> =
		$props();

	enclose();

	// Columns follow the widget's own width, not the window's: the same widget sits in a narrow
	// note column and in a full-width tab. Each count steps up as the container makes room.
	const COLUMNS = {
		1: 'grid-cols-1',
		2: 'grid-cols-1 @md:grid-cols-2',
		3: 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3',
		4: 'grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-4'
	} as const;
</script>

<div
	data-slot="widget-grid"
	style={layoutGap[props.gap ?? 'md']}
	class={cn('grid items-start gap-(--widget-gap)', COLUMNS[props.columns])}
>
	{@render children?.()}
</div>
