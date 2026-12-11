<script lang="ts">
	import { Tooltip as TooltipPrimitive } from 'bits-ui';

	// A tooltip opens for a pointer resting on its trigger and for keyboard focus (`:focus-visible`),
	// never for focus a script moves after a click: a panel that focuses its close button as it
	// opens would otherwise show "Close panel" before anyone pointed at it.
	let {
		delayDuration = 0,
		ignoreNonKeyboardFocus = true,
		...restProps
	}: TooltipPrimitive.ProviderProps = $props();
</script>

<TooltipPrimitive.Provider {delayDuration} {ignoreNonKeyboardFocus} {...restProps} />
