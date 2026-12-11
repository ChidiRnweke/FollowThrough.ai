<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let {
		ref = $bindable(),
		class: className,
		showOnHover = false,
		children,
		child,
		...restProps
	}: WithElementRef<HTMLButtonAttributes> & {
		// chisel-ignore narrowing:no-record-unknown -- shadcn child slots pass the primitive's own props forward; they are open by design.
		child?: Snippet<[{ props: Record<string, unknown> }]>;
		showOnHover?: boolean;
	} = $props();

	const mergedProps = $derived({
		class: cn(
			'text-sidebar-foreground peer-data-[active=true]/menu-button:text-brand-muted-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground peer-hover/menu-button:text-sidebar-accent-foreground absolute top-1.5 right-1 aspect-square h-5 w-5 rounded-md p-0 peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 focus-visible:ring-2 [&>svg]:size-4 flex items-center justify-center outline-hidden transition-transform group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:shrink-0',
			showOnHover &&
				// `aria-expanded` as well as `data-open`: an action that is also a tooltip trigger
				// carries the tooltip's `data-state`, which reads "closed" while its own menu is open.
				'group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-open:opacity-100 aria-expanded:opacity-100 md:opacity-0',
			className
		),
		'data-slot': 'sidebar-menu-action',
		'data-sidebar': 'menu-action',
		...restProps
	});
</script>

{#if child}
	{@render child({ props: mergedProps })}
{:else}
	<button bind:this={ref} {...mergedProps}>
		{@render children?.()}
	</button>
{/if}
