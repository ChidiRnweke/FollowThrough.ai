<script lang="ts">
	import { Toaster as Sonner, type ToasterProps as SonnerProps } from 'svelte-sonner';
	import { mode } from 'mode-watcher';
	import * as Icon from '$lib/components/icons';

	// Every toast is dismissable: several of them report the outcome of a durable action and
	// there is no other way to clear one before its timer runs out. Sonner's own close button
	// paints itself from `--gray4`/`--gray12`, which ignores the token mapping below, so the
	// classes bring it back onto the popover palette.
	let { closeButton = true, toastOptions, ...restProps }: SonnerProps = $props();
	const options = $derived({
		...toastOptions,
		classes: {
			closeButton: 'border-border! bg-popover! text-muted-foreground! hover:text-foreground!',
			// An action (Undo) is the outline Button at `sm`, not sonner's solid inverted pill.
			actionButton:
				'h-8! rounded-4xl! border! border-border! bg-background! px-3! text-sm! font-medium! text-foreground! hover:bg-muted! dark:bg-input/30!',
			...toastOptions?.classes
		}
	});
</script>

<Sonner
	theme={mode.current}
	class="toaster group"
	style="--normal-bg: var(--color-popover); --normal-text: var(--color-popover-foreground); --normal-border: var(--color-border);"
	{closeButton}
	toastOptions={options}
	{...restProps}
>
	{#snippet loadingIcon()}
		<Icon.Loader class="size-4 animate-spin" />
	{/snippet}
	{#snippet successIcon()}
		<Icon.Success class="size-4" />
	{/snippet}
	{#snippet errorIcon()}
		<Icon.Error class="size-4" />
	{/snippet}
	{#snippet infoIcon()}
		<Icon.Info class="size-4" />
	{/snippet}
	{#snippet warningIcon()}
		<Icon.Warning class="size-4" />
	{/snippet}
	{#snippet closeIcon()}
		<Icon.Close class="size-3" />
	{/snippet}
</Sonner>
