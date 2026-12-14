<script lang="ts">
	let {
		svg,
		alt,
		box,
		class: className = ''
	}: {
		svg: string;
		alt: string;
		/**
		 * The box to lay the image out in, so it holds that box before it decodes and the text
		 * under it does not jump. The image never grows past it: once decoded, the base style's
		 * `height: auto` would otherwise give a drawing of unknown size its own height back. A
		 * caller that gives the image a fixed box of its own leaves it out.
		 */
		box?: { readonly width: number; readonly height: number };
		class?: string;
	} = $props();
	/**
	 * Every URL this preview made and has not released. The URL is made with the markup, so the
	 * image and its box are there on the first layout; if `svg` changes twice before effects
	 * run, the one in between is never shown, and only this record releases it.
	 */
	let made: string[] = [];
	const previewUrl = $derived.by(() => {
		const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
		made.push(url);
		return url;
	});
	$effect(() => {
		const current = previewUrl;
		for (const url of made) if (url !== current) URL.revokeObjectURL(url);
		made = [current];
	});
	$effect(() => () => {
		for (const url of made) URL.revokeObjectURL(url);
		made = [];
	});
	// The browser decodes the SVG only when the image loads, so a stored preview it cannot
	// read is known here and nowhere earlier. Keyed by URL, so a new drawing is tried afresh.
	let failedUrl = $state<string | undefined>(undefined);
</script>

{#if failedUrl === previewUrl}
	<p role="status" class="text-sm text-muted-foreground">This preview could not be drawn.</p>
{:else}
	<!-- chisel-ignore structural:inline-style-banned -- The height cap is the drawing's box, computed at run time from the size its stored preview states. -->
	<img
		src={previewUrl}
		{alt}
		width={box?.width}
		height={box?.height}
		style:max-height={box ? `${box.height}px` : undefined}
		class={className}
		onerror={() => (failedUrl = previewUrl)}
	/>
{/if}
