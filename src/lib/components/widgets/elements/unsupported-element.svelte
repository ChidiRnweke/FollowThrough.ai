<script lang="ts">
	import type { UIElement } from '@json-render/svelte';
	import { WIDGET_PROBLEM_TYPE } from '$lib/models/widgets';
	import WidgetProblem from './widget-problem.svelte';

	let { element }: { element: UIElement } = $props();

	/** A part the view put in place because its reads find nothing: its words, as given. */
	const stated = $derived.by(() => {
		if (element.type !== WIDGET_PROBLEM_TYPE) return undefined;
		const { title, reasons } = element.props;
		return typeof title === 'string' && Array.isArray(reasons)
			? { title, reasons: reasons.filter((reason) => typeof reason === 'string') }
			: undefined;
	});
</script>

{#if stated}
	<WidgetProblem title={stated.title} reasons={stated.reasons} />
{:else}
	<!-- A stored layout can name a component a later catalog removed (ADR 0043). It is shown,
	     not dropped, so the element stays visible and stays in the saved layout. -->
	<WidgetProblem
		title="This part of the widget cannot be shown."
		reasons={[`It uses a ${element.type} element, which this version cannot show.`]}
	/>
{/if}
