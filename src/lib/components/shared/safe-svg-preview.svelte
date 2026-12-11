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
		 * The size to lay the image out at, so it holds its box before it decodes and the text
		 * under it does not jump. A caller that gives the image a fixed box of its own leaves it out.
		 */
		box?: { readonly width: number; readonly height: number };
		class?: string;
	} = $props();
	// Made with the markup rather than after it, so the image and the room its box reserves are
	// there on the first layout. The effect only releases a URL nothing shows any more.
	const previewUrl = $derived(URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
	$effect(() => {
		const url = previewUrl;
		return () => URL.revokeObjectURL(url);
	});
	// The browser decodes the SVG only when the image loads, so a stored preview it cannot
	// read is known here and nowhere earlier. Keyed by URL, so a new drawing is tried afresh.
	let failedUrl = $state<string | undefined>(undefined);
</script>

{#if failedUrl === previewUrl}
	<p role="status" class="text-sm text-muted-foreground">This preview could not be drawn.</p>
{:else}
	<img
		src={previewUrl}
		{alt}
		width={box?.width}
		height={box?.height}
		class={className}
		onerror={() => (failedUrl = previewUrl)}
	/>
{/if}
