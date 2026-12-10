<script lang="ts">
	let { svg, alt, class: className = '' }: { svg: string; alt: string; class?: string } = $props();
	let previewUrl = $state('');
	// The browser decodes the SVG only when the image loads, so a stored preview it cannot
	// read is known here and nowhere earlier.
	let failed = $state(false);

	$effect(() => {
		const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
		previewUrl = url;
		failed = false;
		return () => URL.revokeObjectURL(url);
	});
</script>

{#if failed}
	<p role="status" class="text-sm text-muted-foreground">This preview could not be drawn.</p>
{:else if previewUrl}
	<img src={previewUrl} {alt} class={className} onerror={() => (failed = true)} />
{/if}
