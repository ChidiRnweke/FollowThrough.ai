<script lang="ts">
	import type { Widget, WidgetSources } from '$lib/models/widgets';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import WidgetView from '../widget-view.svelte';

	/**
	 * A gallery tile's picture of a widget: the whole widget body in its note frame, without the
	 * band, drawn at one scale for every tile, read-only and out of the tab order (design system,
	 * "Widget gallery"). The tile's caption is its one title, so the band would print it twice.
	 *
	 * The widget is laid out at the width it would have at full size and drawn at `scale`, so a
	 * tile shows what a note shows, only smaller. A widget taller than `cap` stops at the last
	 * boundary between two of its parts above the cap, so no row or control is sliced, and a band
	 * says the rest is on its page. Nothing renders until the tile nears the viewport: a project
	 * with dozens of widgets does not work out every formula and chart on load.
	 */
	let {
		widget,
		sources,
		scale,
		cap
	}: {
		widget: Widget;
		sources: WidgetSources;
		/** 0.75 in two columns, 1 in one. */
		scale: number;
		/** The tallest the drawn widget may be, in CSS pixels. */
		cap: number;
	} = $props();

	/** The mat's padding on each side, which the widget is laid out inside. */
	const MAT_PADDING = 16;
	/** How far ahead of the viewport a tile starts to render. */
	const RENDER_AHEAD = '600px';

	let mat = $state<HTMLElement>();
	let drawn = $state<HTMLElement>();
	let matWidth = $state(0);
	let naturalHeight = $state(0);
	let near = $state(false);

	$effect(() => {
		const target = mat;
		if (!target || near) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) near = true;
			},
			{ rootMargin: RENDER_AHEAD }
		);
		observer.observe(target);
		return () => observer.disconnect();
	});

	$effect(() => {
		const target = drawn;
		if (!target) return;
		// Read on the next frame: the height this sets resizes the wrapper, and a change made
		// inside the observer's own callback would be one the browser has to drop.
		let frame = 0;
		const observer = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => (naturalHeight = target.offsetHeight));
		});
		observer.observe(target);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	});

	const naturalWidth = $derived(Math.max(matWidth - 2 * MAT_PADDING, 0) / scale);
	const limit = $derived(cap / scale);

	/**
	 * The lowest point at or above `limit` that cuts through none of the widget's parts: a table
	 * row, a chart, a control, or a block of text. Measured in the widget's own (unscaled) pixels.
	 */
	const cutAt = (root: HTMLElement, limit: number): number => {
		const origin = root.getBoundingClientRect().top;
		const parts = [
			...root.querySelectorAll<Element>(
				'tr, svg, input, button, textarea, [role="slider"], [role="combobox"], *:not(:has(*))'
			)
		]
			.map((element) => element.getBoundingClientRect())
			.filter((rect) => rect.height > 0)
			.map((rect) => ({
				top: (rect.top - origin) / scale,
				bottom: (rect.bottom - origin) / scale
			}));
		// A table's header and its first row are one part: a cut under the header alone would
		// show column names over nothing.
		for (const head of root.querySelectorAll('thead')) {
			const first = head.parentElement?.querySelector('tbody tr');
			if (!first) continue;
			parts.push({
				top: (head.getBoundingClientRect().top - origin) / scale,
				bottom: (first.getBoundingClientRect().bottom - origin) / scale
			});
		}
		const clear = (y: number) => parts.every((part) => part.bottom <= y || part.top >= y);
		const boundaries = parts
			.flatMap((part) => [part.top, part.bottom])
			.filter((y) => y > 0 && y <= limit && clear(y));
		return boundaries.length > 0 ? Math.max(...boundaries) : limit;
	};

	const cut = $derived.by(() => {
		void matWidth;
		if (!drawn || naturalHeight <= limit) return undefined;
		return cutAt(drawn, limit);
	});
	const height = $derived((cut ?? naturalHeight) * scale);
</script>

<div
	bind:this={mat}
	bind:clientWidth={matWidth}
	data-slot="widget-preview"
	data-cut={cut === undefined ? undefined : ''}
	class="overflow-hidden rounded-xl bg-muted"
>
	<div class="px-4 pt-4 {cut === undefined ? 'pb-4' : ''}">
		{#if near && naturalWidth > 0}
			<!-- chisel-ignore structural:inline-style-banned -- The height is the widget's measured height at the tile's scale. -->
			<div class="relative overflow-hidden" style:height="{height}px">
				<!-- chisel-ignore structural:inline-style-banned -- Width and scale follow the measured tile width. -->
				<div
					bind:this={drawn}
					class="absolute top-0 left-0 origin-top-left"
					style:width="{naturalWidth}px"
					style:transform="scale({scale})"
				>
					<WidgetView surface="tile" {widget} {sources} />
				</div>
			</div>
		{:else}
			<Skeleton class="h-48 w-full rounded-xl" />
		{/if}
	</div>
	{#if cut !== undefined}
		<p class="flex h-8 items-center border-t border-border px-4 text-label text-muted-foreground">
			Continues below · Open to see all of it
		</p>
	{/if}
</div>
