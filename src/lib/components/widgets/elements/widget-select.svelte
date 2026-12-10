<script lang="ts">
	import { getBoundProp, type BaseComponentProps } from '@json-render/svelte';
	import * as Select from '$lib/components/ui/select';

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
</script>

<!-- The trigger is as wide as its label, up to the widget's width. Past that the label stops at
     one line with an ellipsis, so the chevron stays inside the pill. The label may wrap for the
     purpose of sizing, which lets a narrow widget shrink the trigger; `line-clamp-1` then shows
     its first line. -->
<div data-slot="widget-select" class="max-w-full min-w-0">
	<Select.Root
		type="single"
		value={value.current ?? ''}
		onValueChange={(next) => {
			value.current = next;
			emit('change');
		}}
	>
		<Select.Trigger class="max-w-full" aria-label={props.label ?? 'Choose'}>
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
</div>
