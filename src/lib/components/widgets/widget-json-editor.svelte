<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { Widget, WidgetChange, WidgetIssue } from '$lib/models/widgets';
	import type { DateTime } from '$lib/models/workspace';
	import { widgetCatalog } from '$lib/models/widgets';
	import { createWidgetEditingController } from '$lib/factories/widgets/editing';
	import { jsonTextLines } from '$lib/client/widgets/json-text';
	import { CatalogWidgetCandidateReader } from '$lib/infrastructure/widgets/candidate-reader';
	import { Button } from '$lib/components/ui/button';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Icon from '$lib/components/icons';
	import { plainProblem } from './widget-json-problems';

	/**
	 * Edit a widget as one JSON document, `{ "layout": …, "data": … }` (design system, "Widget
	 * JSON editor"). What is typed becomes changes through `widgetChangesBetween`; each problem
	 * that stops Apply is named in plain words on the line it is on, with a way to go there.
	 */
	let {
		widget,
		onapply,
		oncancel,
		header
	}: {
		widget: Widget;
		onapply: (changes: readonly WidgetChange[]) => Promise<void>;
		oncancel: () => void;
		/** The page's link back, above the editor's title. */
		header?: import('svelte').Snippet;
	} = $props();

	const editing = createWidgetEditingController();
	const catalog = new CatalogWidgetCandidateReader().readCatalog(widgetCatalog);

	const original = untrack(() =>
		JSON.stringify({ layout: widget.layout, data: widget.data }, null, 2)
	);
	let text = $state(original);
	let applying = $state(false);
	let catalogOpen = $state(false);
	let field = $state<HTMLTextAreaElement>();

	const outcome = $derived(editing.previewText(widget, text, new Date().toISOString() as DateTime));
	const unsaved = $derived(text !== original);
	const lineCount = $derived(text.split('\n').length);
	const pointers = $derived(jsonTextLines(text).pointers);

	/** The line a problem is on: its own value's line, else the closest enclosing value's. */
	const lineOf = (issue: WidgetIssue): number | undefined => {
		const stated = /on line (\d+)\./.exec(issue.message);
		if (stated) return Number(stated[1]);
		let pointer = issue.path;
		while (pointer !== '') {
			const line = pointers.get(pointer);
			if (line !== undefined) return line;
			pointer = pointer.slice(0, pointer.lastIndexOf('/'));
		}
		return pointers.get('');
	};

	const problems = $derived(
		outcome.kind === 'invalid'
			? outcome.issues.map((issue) => ({
					line: lineOf(issue),
					message: plainProblem(issue, widget)
				}))
			: []
	);
	const problemLines = $derived(new Set(problems.flatMap((problem) => problem.line ?? [])));

	async function apply(): Promise<void> {
		if (outcome.kind !== 'ready' || outcome.changes.length === 0) return;
		applying = true;
		await onapply(outcome.changes);
		applying = false;
	}

	async function goToLine(line: number): Promise<void> {
		const target = field;
		if (!target) return;
		const start =
			text
				.split('\n')
				.slice(0, line - 1)
				.join('\n').length + (line > 1 ? 1 : 0);
		target.focus();
		target.setSelectionRange(start, start);
		await tick();
		target.parentElement
			?.querySelector(`[data-line="${line}"]`)
			?.scrollIntoView({ block: 'center' });
	}
</script>

<div data-slot="widget-json-editor" class="flex flex-col gap-group">
	<header class="flex flex-wrap items-start justify-between gap-3">
		<div class="flex min-w-0 flex-col">
			{@render header?.()}
			<h1 class="page-title mt-1">Edit JSON</h1>
			{#if unsaved}
				<p
					class="mt-1.5 flex items-center gap-2 text-label font-medium text-foreground"
					role="status"
				>
					<span class="size-2 rounded-full bg-foreground" aria-hidden="true"></span>
					Unsaved changes
				</p>
			{/if}
		</div>
		<div class="flex items-center gap-2">
			<Button variant="outline" onclick={oncancel} disabled={applying}>Cancel</Button>
			<Button
				onclick={() => void apply()}
				disabled={applying || outcome.kind !== 'ready' || outcome.changes.length === 0}
				>{applying ? 'Applying…' : 'Apply'}</Button
			>
		</div>
	</header>

	<div class="grid items-start gap-group lg:grid-cols-[minmax(0,1fr)_20rem]">
		<!-- The gutter, the problem washes and the field share one 21px line box, and the field
		     grows with its text, so they stay in register without scrolling each other. -->
		<div class="overflow-x-auto rounded-xl ring-1 ring-border ring-inset">
			<!-- chisel-ignore design-system:no-raw-font-family -- the editor shows JSON source, which is code. -->
			<div
				class="relative grid min-w-max grid-cols-[2.5rem_minmax(0,1fr)] py-3 font-mono text-label leading-code"
			>
				<div aria-hidden="true" class="col-start-1 row-start-1 select-none">
					{#each { length: lineCount } as _, index (index)}
						<div
							data-line={index + 1}
							class="pr-3 text-right text-muted-foreground tabular-nums {problemLines.has(index + 1)
								? 'bg-destructive/10 dark:bg-destructive/20'
								: ''}"
						>
							{index + 1}
						</div>
					{/each}
				</div>
				<div aria-hidden="true" class="pointer-events-none col-start-2 row-start-1">
					{#each { length: lineCount } as _, index (index)}
						<div
							class={problemLines.has(index + 1) ? 'bg-destructive/10 dark:bg-destructive/20' : ''}
						>
							&nbsp;
						</div>
					{/each}
				</div>
				<!-- The field takes the editor's line box: no border, padding, fill or ring of its own. -->
				<Textarea
					bind:ref={field}
					bind:value={text}
					aria-label="Widget JSON"
					spellcheck={false}
					autocomplete="off"
					wrap="off"
					class="col-start-2 row-start-1 min-h-0 resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 pr-4 pl-1 text-label leading-code shadow-none field-sizing-content focus-visible:bg-transparent md:text-label dark:bg-transparent dark:focus-visible:bg-transparent"
				/>
			</div>
		</div>

		<!-- Sticky beside a long document, so the problems stay in view while the text scrolls. -->
		<aside class="flex flex-col gap-row lg:sticky lg:top-6" aria-label="Problems">
			{#if problems.length > 0}
				<p class="text-sm font-semibold text-foreground" role="status">
					{problems.length}
					{problems.length === 1 ? 'problem' : 'problems'}
				</p>
				<ul class="flex flex-col">
					{#each problems as problem, index (index)}
						<li class="flex flex-col gap-bind border-b border-border py-row first:pt-0">
							<p class="flex items-center gap-2 text-sm font-semibold text-foreground">
								<Icon.Warning class="size-4 shrink-0 text-destructive" />
								{problem.line === undefined ? 'Whole document' : `Line ${problem.line}`}
							</p>
							<p class="text-sm text-foreground">{problem.message}</p>
							{#if problem.line !== undefined}
								{@const line = problem.line}
								<Button
									variant="link"
									class="h-auto w-fit p-0 text-foreground underline"
									onclick={() => void goToLine(line)}>Go to line {line}</Button
								>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-sm text-muted-foreground" role="status">
					{unsaved ? 'No problems. Apply saves the widget.' : 'No changes yet.'}
				</p>
			{/if}
			<Button
				variant="ghost"
				size="sm"
				class="w-fit px-0 text-foreground hover:bg-transparent"
				onclick={() => (catalogOpen = true)}
			>
				<Icon.External data-icon="inline-start" />
				Open the widget catalog
			</Button>
		</aside>
	</div>
</div>

<Sheet.Root bind:open={catalogOpen}>
	<Sheet.Content side="right" class="w-full overflow-y-auto sm:max-w-lg">
		<Sheet.Header>
			<Sheet.Title>Widget catalog</Sheet.Title>
			<Sheet.Description>
				The components a widget layout can use, version {catalog.version}.
			</Sheet.Description>
		</Sheet.Header>
		<dl class="flex flex-col gap-group px-4 pb-6">
			{#each Object.entries(catalog.components) as [name, component] (name)}
				<div class="flex flex-col gap-bind">
					<dt class="text-sm font-semibold text-foreground">{name}</dt>
					<dd class="text-sm text-muted-foreground">{component.description}</dd>
					{#if component.slots.length > 0}
						<dd class="text-label text-muted-foreground">Holds other components.</dd>
					{/if}
				</div>
			{/each}
		</dl>
	</Sheet.Content>
</Sheet.Root>
