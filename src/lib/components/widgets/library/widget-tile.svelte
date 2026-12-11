<script lang="ts">
	import type { Widget, WidgetSources } from '$lib/models/widgets';
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Icon from '$lib/components/icons';
	import WidgetPreview from './widget-preview.svelte';

	/**
	 * One widget in the gallery: its picture, its one title and a meta line, all one link to its
	 * page, and an actions button that is always visible (design system, "Widget gallery").
	 */
	let {
		widget,
		sources,
		meta,
		scale,
		cap,
		onopen,
		onrename,
		ontrash
	}: {
		widget: Widget;
		sources: WidgetSources;
		meta: string;
		scale: number;
		cap: number;
		onopen: () => void;
		onrename: () => void;
		ontrash: () => void;
	} = $props();

	function follow(event: MouseEvent): void {
		// A modified click keeps the browser's own meaning: a new tab or window.
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
			return;
		event.preventDefault();
		onopen();
	}
</script>

<li class="relative min-w-0" data-widget-tile={widget.id}>
	<a
		href="/widgets/{widget.id}"
		data-slot="widget-tile-link"
		aria-label="Open {widget.title}"
		class="row-interactive flex min-w-0 flex-col gap-row rounded-xl outline-offset-4"
		onclick={follow}
	>
		<WidgetPreview {widget} {sources} {scale} {cap} />
		<span class="flex min-w-0 flex-col gap-0.5 pr-12">
			<span
				data-slot="widget-tile-title"
				class="truncate text-sm font-medium text-foreground"
				title={widget.title}>{widget.title}</span
			>
			<!-- Wraps rather than truncates: what the widget holds comes first, and a cut line
			     would hide where it is embedded, which tells two same-named widgets apart. -->
			<span data-slot="widget-tile-meta" class="text-label text-pretty text-muted-foreground"
				>{meta}</span
			>
		</span>
	</a>
	<div class="absolute right-0 bottom-0.5">
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="icon-sm"
						class="size-11 text-muted-foreground md:size-8"
						aria-label="Actions for {widget.title}"
					>
						<Icon.Ellipsis />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="w-48">
				<DropdownMenu.Item onclick={onopen}><Icon.External /> Open</DropdownMenu.Item>
				<DropdownMenu.Item onclick={onrename}><Icon.Edit /> Rename</DropdownMenu.Item>
				<DropdownMenu.Separator />
				<DropdownMenu.Item variant="destructive" onclick={ontrash}>
					<Icon.Trash /> Move to trash
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
</li>
