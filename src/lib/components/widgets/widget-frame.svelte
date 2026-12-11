<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Icon from '$lib/components/icons';

	/**
	 * A widget as an object set into a page: a ringed frame whose filled header band names it
	 * (design system, "Embedded interactive objects"). The band carries the widget's title, the
	 * root Card's description when it has one, and the host's action, such as Open in a note.
	 * Without a band the frame holds the body alone, as a gallery tile draws it under its caption.
	 */
	let {
		band,
		children
	}: {
		band:
			| {
					readonly title: string;
					/** The root Card's description, clamped to two lines in the band. */
					readonly description?: string;
					readonly action?: Snippet;
			  }
			| undefined;
		children: Snippet;
	} = $props();
</script>

<!-- The frame fills with the note's surface, `--card` (the paper in light; in dark the note sits on
     the card step, not the page's darkest one). Its ring is drawn over the band, as an overlay, so
     the band's fill reaches the frame's edge without covering the ring, and the band's hairline is
     its own last pixel. Below 448px the band and body step their padding in. -->
<section
	data-slot="widget-frame"
	class="not-prose @container/frame relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-card text-foreground after:pointer-events-none after:absolute after:inset-0 after:rounded-xl after:ring-1 after:ring-border after:ring-inset"
>
	{#if band}
		<header
			data-slot="widget-band"
			class="relative flex items-start gap-2.5 bg-widget-band py-3 pr-3 pl-4 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border @md/frame:pr-4 @md/frame:pl-6"
		>
			<Icon.Widget class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
			<div class="flex min-w-0 flex-1 flex-col gap-bind">
				<p data-slot="widget-band-title" class="text-sm font-medium text-foreground">
					{band.title}
				</p>
				{#if band.description}
					<p
						data-slot="widget-band-description"
						class="line-clamp-2 text-label text-muted-foreground"
					>
						{band.description}
					</p>
				{/if}
			</div>
			{@render band.action?.()}
		</header>
	{/if}
	<div
		data-slot="widget-frame-body"
		class="min-w-0 p-4 @md/frame:px-6 @md/frame:pt-5 @md/frame:pb-6"
	>
		{@render children()}
	</div>
</section>
