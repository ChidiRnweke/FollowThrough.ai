<script lang="ts">
	import { getBoundProp, type BaseComponentProps } from '@json-render/svelte';
	import * as Select from '$lib/components/ui/select';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';

	let {
		props,
		bindings,
		emit
	}: BaseComponentProps<{
		label?: string | null;
		value: string;
		options: readonly { value: string; label: string }[];
	}> = $props();

	const value = getBoundProp<string>(
		() => props.value,
		() => bindings?.value
	);
	const selected = $derived(props.options.find((option) => option.value === value.current));
	const labelId = $props.id();

	const choose = (next: string) => {
		// Pressing the pressed pill again hands over an empty value; a choice stays made.
		if (next === '' || next === value.current) return;
		value.current = next;
		emit('change');
	};

	/** A choice among this many options or fewer shows as pills, when they all fit on one row. */
	const PILLS_AT_MOST = 4;
	const short = $derived(props.options.length <= PILLS_AT_MOST);

	let row = $state<HTMLElement>();
	let pills = $state<HTMLElement>();
	let fits = $state(false);

	// The invisible copy of the pills holds their one-row width; the row is the width there is.
	// Both are measured before the first paint and again whenever either changes, so the control
	// never shows a wrapped row with an orphan pill, and never flips after it appears.
	$effect(() => {
		if (!short || !row || !pills) return;
		const [space, needed] = [row, pills];
		const measure = () => (fits = needed.offsetWidth <= space.clientWidth);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(space);
		observer.observe(needed);
		return () => observer.disconnect();
	});
</script>

<div data-slot="widget-select" class="flex max-w-full min-w-0 flex-col gap-bind">
	{#if props.label}
		<span id={labelId} class="text-label font-medium text-muted-foreground">{props.label}</span>
	{/if}
	<div bind:this={row} class="relative min-w-0">
		{#if short}
			<!-- Clipped to the row, so the copy never widens a scrolling page. -->
			<div aria-hidden="true" class="invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
				<div bind:this={pills} class="flex w-max gap-1 text-sm font-medium">
					{#each props.options as option (option.value)}
						<span class="h-9 border px-3 whitespace-nowrap">{option.label}</span>
					{/each}
				</div>
			</div>
		{/if}
		{#if short && fits}
			<ToggleGroup.Root
				type="single"
				variant="outline"
				spacing={1}
				data-slot="widget-segmented"
				aria-labelledby={props.label ? labelId : undefined}
				aria-label={props.label ? undefined : 'Choose'}
				bind:value={() => value.current ?? '', choose}
			>
				{#each props.options as option (option.value)}
					<ToggleGroup.Item value={option.value} class="h-9 px-3">{option.label}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		{:else}
			<Select.Root type="single" value={value.current ?? ''} onValueChange={choose}>
				<!-- As wide as its label, at least 280px, never wider than the widget; full width in a
				     narrow widget. Past the width the label stops at one line with an ellipsis, so the
				     chevron stays inside the pill. -->
				<Select.Trigger
					class="w-full max-w-full @md:w-fit @md:min-w-70"
					aria-labelledby={props.label ? labelId : undefined}
					aria-label={props.label ? undefined : 'Choose'}
				>
					<span class="line-clamp-1 min-w-0 text-left whitespace-normal">
						{selected?.label ?? 'Choose'}
					</span>
				</Select.Trigger>
				<Select.Content>
					{#each props.options as option (option.value)}
						<Select.Item value={option.value}>{option.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		{/if}
	</div>
</div>
