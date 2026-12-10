<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { WidgetGallery } from '$lib/components/widgets';
	let { data } = $props();

	// The URL carries the search, so a reload or a shared link shows the same tiles. A shallow
	// replace: typing must not run the loader again or add a history entry per keystroke.
	function keepSearch(query: string): void {
		const url = new URL(page.url);
		if ((url.searchParams.get('q') ?? '') === query) return;
		if (query) url.searchParams.set('q', query);
		else url.searchParams.delete('q');
		replaceState(url, page.state);
	}
</script>

{#key data.projectId}
	<WidgetGallery projectId={data.projectId} query={data.query} onsearch={keepSearch} />
{/key}
