<script lang="ts">
	import type { BaseComponentProps } from '@json-render/svelte';
	import * as Table from '$lib/components/ui/table';
	import type { JsonValue } from '$lib/models/widgets';
	import { cn } from '$lib/utils.js';

	let {
		props
	}: BaseComponentProps<{
		columns: readonly { key: string; label: string }[];
		rows: readonly { readonly [key: string]: JsonValue }[];
		empty?: string | null;
	}> = $props();

	// A cell shows text; a nested value is not something a table cell can show honestly.
	const cell = (value: JsonValue | undefined): string =>
		value === undefined || value === null ? '' : typeof value === 'object' ? '…' : String(value);
	const rows = $derived(Array.isArray(props.rows) ? props.rows : []);

	const valuesOf = (key: string) =>
		rows.map((row) => row[key]).filter((value) => value !== undefined && value !== null);

	// A column of numbers right-aligns in tabular figures and stays on one line, so magnitudes
	// compare down it (design system). Every other cell wraps: agents write sentences into
	// tables, and a sentence on one line pushes the table past the widget's edge.
	const numeric = $derived(
		new Set(
			props.columns
				.filter((column) => {
					const values = valuesOf(column.key);
					return values.length > 0 && values.every((value) => typeof value === 'number');
				})
				.map((column) => column.key)
		)
	);

	// A two-column table of names and what they mean: both columns hold text in every row, and
	// the second runs longer than the first. The first cell names its row, in weight 600 across 30%
	// of the width, and in a narrow widget each row stacks its name over its text. A table of
	// names and dates, or of numbers, keeps the plain table.
	const longest = (values: readonly JsonValue[]) =>
		Math.max(...values.map((value) => String(value).length));
	const named = $derived.by(() => {
		const [first, second] = props.columns;
		if (props.columns.length !== 2 || !first || !second) return undefined;
		const [names, texts] = [valuesOf(first.key), valuesOf(second.key)];
		const allText = (values: readonly JsonValue[]) =>
			values.length === rows.length && values.every((value) => typeof value === 'string');
		return rows.length > 0 && allText(names) && allText(texts) && longest(texts) > longest(names)
			? { name: first, text: second }
			: undefined;
	});

	const head = (key: string) =>
		cn(
			'h-auto px-0 pt-0 pr-4 pb-3 align-bottom text-label font-medium whitespace-normal text-muted-foreground',
			numeric.has(key) && 'text-right last:pr-0'
		);
	const body = (key: string, index: number) =>
		cn(
			'px-0 py-2.5 pr-4 align-top text-foreground',
			numeric.has(key) ? 'text-right tabular-nums last:pr-0' : 'whitespace-normal',
			named && index === 0 && 'w-[30%] font-semibold',
			named && index === 1 && 'w-[70%]'
		);
</script>

<div data-slot="widget-table" class="min-w-0">
	<Table.Root class={named && rows.length > 0 ? 'hidden @md:table' : undefined}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				{#each props.columns as column, index (column.key)}
					<Table.Head class={cn(head(column.key), named && index === 0 && 'w-[30%]')}
						>{column.label}</Table.Head
					>
				{/each}
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as row, rowIndex (rowIndex)}
				<Table.Row class="hover:bg-transparent">
					{#each props.columns as column, index (column.key)}
						<Table.Cell class={body(column.key, index)}>{cell(row[column.key])}</Table.Cell>
					{/each}
				</Table.Row>
			{:else}
				<Table.Row class="hover:bg-transparent">
					<Table.Cell
						colspan={props.columns.length}
						class="px-0 pt-3 pb-0 whitespace-normal text-muted-foreground"
					>
						{props.empty ?? 'Nothing here yet.'}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
	{#if named && rows.length > 0}
		<!-- The narrow form of a named table: no header row, each row its name over its text, with
		     a hairline between rows. -->
		<dl data-slot="widget-table-stacked" class="flex flex-col divide-y divide-border @md:hidden">
			{#each rows as row, rowIndex (rowIndex)}
				<div class="flex flex-col gap-bind py-2.5 first:pt-0 last:pb-0">
					<dt class="font-semibold text-foreground">{cell(row[named.name.key])}</dt>
					<dd class="text-foreground">{cell(row[named.text.key])}</dd>
				</div>
			{/each}
		</dl>
	{/if}
</div>
