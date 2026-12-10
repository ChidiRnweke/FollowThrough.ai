<script lang="ts">
	import { getBoundProp, type BaseComponentProps } from '@json-render/svelte';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Label } from '$lib/components/ui/label';

	let {
		props,
		bindings,
		emit
	}: BaseComponentProps<{ label: string; checked: boolean; role?: 'task' | 'option' | null }> =
		$props();

	// A `$bindState` or `$bindItem` prop writes back through the store, which is how a tick
	// becomes a data edit. A literal `checked` has no binding and stays as declared.
	const checked = getBoundProp<boolean>(
		() => props.checked,
		() => bindings?.checked
	);
	// A ticked task is done, so it is struck through; a ticked option is simply on.
	const done = $derived(checked.current === true && (props.role ?? 'task') === 'task');
</script>

<Label
	data-slot="widget-checkbox"
	class="items-start gap-2.5 py-0.5 text-sm leading-5 font-normal text-foreground"
>
	<Checkbox
		class="mt-0.5"
		checked={checked.current === true}
		onCheckedChange={(value) => {
			checked.current = value === true;
			emit('change');
		}}
	/>
	<span class={done ? 'text-muted-foreground line-through' : 'text-foreground'}>{props.label}</span>
</Label>
