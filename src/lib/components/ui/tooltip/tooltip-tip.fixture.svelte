<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Tip } from './index.js';

	// A panel that opens as a sheet, as the right panel does on a narrow window: opening it moves
	// focus onto its first button, which carries a tooltip.
	let open = $state(false);
</script>

<Button onclick={() => (open = true)}>Open panel</Button>
<Sheet.Root bind:open>
	<Sheet.Content showCloseButton={false}>
		<Sheet.Title>Search</Sheet.Title>
		<Tip text="Close panel" delayDuration={0}>
			{#snippet children({ props })}
				<Button {...props} variant="ghost" aria-label="Close panel" onclick={() => (open = false)}
					>×</Button
				>
			{/snippet}
		</Tip>
		<Button variant="ghost">Filters</Button>
	</Sheet.Content>
</Sheet.Root>
