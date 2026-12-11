<script lang="ts">
	import * as Icon from '$lib/components/icons';
	import { fixOffered } from '../layout/nesting';
	import IssueText from '../issue-text.svelte';

	/**
	 * A part of a widget that cannot be shown, in its place: what failed, why, and, where the
	 * widget can be changed, the way to change it. Never an empty box (design system, "Embedded
	 * interactive objects").
	 */
	let { title, reasons }: { title: string; reasons: readonly string[] } = $props();

	const fix = fixOffered();
</script>

<div
	data-slot="widget-problem"
	role="status"
	class="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5 text-sm"
>
	<Icon.Warning class="mt-0.5 size-4 text-destructive" />
	<div class="flex min-w-0 flex-col gap-item">
		<div class="flex flex-col gap-bind">
			<p class="font-semibold text-foreground">{title}</p>
			{#each reasons as reason (reason)}
				<p class="text-muted-foreground"><IssueText text={reason} /></p>
			{/each}
		</div>
		{@render fix?.()}
	</div>
</div>
