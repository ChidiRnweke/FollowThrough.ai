<script lang="ts">
	/**
	 * One finding of the widget check, as a person reads it. The check writes for agents and puts
	 * names (a pointer, a part, `$state`) in backticks; here each such name is set as code and the
	 * backticks go. Text with an unpaired backtick is shown as written, since its spans cannot be
	 * told, and an empty pair draws nothing. Svelte escapes every span, so no text of a finding is
	 * ever read as markup.
	 */
	let { text }: { text: string } = $props();

	/** Even positions are prose, odd ones code: "a `b` c" splits into a, b, c. */
	const spans = $derived.by(() => {
		const parts = text.split('`');
		return parts.length % 2 === 1 ? parts : [text];
	});
</script>

{#each spans as span, index (index)}{#if index % 2 === 1 && span !== ''}<code
			class="rounded-sm bg-muted px-1 break-words text-foreground">{span}</code
		>{:else}{span}{/if}{/each}
