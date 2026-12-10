<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';

	let {
		props
	}: BaseComponentProps<{ text: string; tone?: 'default' | 'muted' | 'caption' | null }> = $props();

	const TONE = {
		default: 'text-sm text-foreground',
		muted: 'text-sm text-muted-foreground',
		// The small print of a widget: sources and footnotes, at the provenance-caption rung.
		caption: 'provenance-caption'
	} as const;
</script>

<p
	data-slot="widget-text"
	data-tone={props.tone ?? 'default'}
	class={TONE[props.tone ?? 'default']}
>
	{props.text}
</p>
