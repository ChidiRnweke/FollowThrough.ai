<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Icon from '$lib/components/icons';

	/**
	 * A widget as an object set into a page: a ringed frame whose filled header band names it
	 * (design system, "Embedded interactive objects"). The band carries the widget's title, the
	 * root Card's description when it has one, and the host's action, such as Open in a note.
	 */
	let {
		title,
		description,
		action,
		children
	}: {
		title: string;
		/** The root Card's description, clamped to two lines in the band. */
		description?: string;
		action?: Snippet;
		children: Snippet;
	} = $props();
</script>

<!-- The frame fills with the note's surface, `--card` (the paper in light; in dark the note sits on
     the card step, not the page's darkest one). The band's fill would paint over an inset ring, so the frame keeps a 1px inset (`p-px`) and
     the band rounds 1px less than the frame. Below 448px the band and body step their padding in. -->
<section
	data-slot="widget-frame"
	class="not-prose @container/frame flex min-w-0 flex-col overflow-hidden rounded-xl bg-card p-px text-foreground ring-1 ring-border ring-inset"
>
	<header
		data-slot="widget-band"
		class="flex items-start gap-2.5 rounded-t-[13px] bg-widget-band pt-[11px] pr-[11px] pb-3 pl-[15px] shadow-[inset_0_-1px_0_var(--border)] @md/frame:pr-[15px] @md/frame:pl-[23px]"
	>
		<Icon.Widget class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
		<div class="flex min-w-0 flex-1 flex-col gap-bind">
			<p data-slot="widget-band-title" class="text-sm font-medium text-foreground">{title}</p>
			{#if description}
				<p
					data-slot="widget-band-description"
					class="line-clamp-2 text-label text-muted-foreground"
				>
					{description}
				</p>
			{/if}
		</div>
		{@render action?.()}
	</header>
	<div
		data-slot="widget-frame-body"
		class="min-w-0 px-[15px] pt-4 pb-[15px] @md/frame:px-[23px] @md/frame:pt-5 @md/frame:pb-[23px]"
	>
		{@render children()}
	</div>
</section>
