<script lang="ts">
	import type { UIElement } from '@json-render/svelte';
	import WidgetProblem from './widget-problem.svelte';

	let { element }: { element: UIElement } = $props();
</script>

<!-- A stored layout can name a component a later catalog removed (ADR 0043). It is shown, not
     dropped, so the element stays visible and stays in the saved layout. -->
<WidgetProblem
	title="This part of the widget cannot be shown."
	reasons={[`It uses a ${element.type} element, which this version cannot show.`]}
/>
