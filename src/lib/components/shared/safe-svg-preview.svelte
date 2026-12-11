<script lang="ts" module>
	/** A length on the root element: a number of pixels, with or without its unit. */
	const PIXELS = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/;

	/**
	 * The drawing's own size, read from its root element: the viewBox draw.io writes, or else a
	 * width and height in pixels. With it the image holds its shape before it decodes, so the
	 * text under a preview does not jump when the drawing arrives. A drawing that states no
	 * size is laid out once it has decoded, as before.
	 */
	const intrinsicSize = (svg: string): { width: number; height: number } | undefined => {
		const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
		const attribute = (name: string) =>
			new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(root)?.[1];
		const box = attribute('viewBox')
			?.trim()
			.split(/[\s,]+/)
			.map(Number);
		if (box?.length === 4 && box[2]! > 0 && box[3]! > 0) return { width: box[2]!, height: box[3]! };
		const width = PIXELS.exec(attribute('width') ?? '')?.[1];
		const height = PIXELS.exec(attribute('height') ?? '')?.[1];
		return width && height ? { width: Number(width), height: Number(height) } : undefined;
	};
</script>

<script lang="ts">
	let { svg, alt, class: className = '' }: { svg: string; alt: string; class?: string } = $props();
	// Made with the markup rather than after it, so the image and the room its size reserves
	// are there on the first layout. The effect only releases a URL nothing shows any more.
	const previewUrl = $derived(URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
	$effect(() => {
		const url = previewUrl;
		return () => URL.revokeObjectURL(url);
	});
	const size = $derived(intrinsicSize(svg));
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
		width={size?.width}
		height={size?.height}
		class={className}
		onerror={() => (failedUrl = previewUrl)}
	/>
{/if}
