<script lang="ts" module>
	/**
	 * How many changed values the block lists before it counts the rest. The card's own item lists
	 * stop at the same five (`COMPACT_ITEM_CAP`), and five rows of the evidence wash (about 180px)
	 * keep Approve within the first screen of a 390 × 844 phone under a short question. The full
	 * list is one click away, in the "Before and after" disclosure.
	 */
	export const COMPACT_CHANGE_ROWS = 5;
</script>

<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Collapsible from '$lib/components/ui/collapsible';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import * as Icon from '$lib/components/icons';
	import ErrorBoundary from '$lib/components/layout/error-boundary.svelte';
	import { IssueText, WidgetView } from '$lib/components/widgets';
	import type { Widget, WidgetValueChange } from '$lib/models/widgets';
	import { workspaceViews as sourceViews } from '$lib/factories/workspace/session';
	import { todayLocalDate } from '$lib/client/todos/local-date';
	import { CHAT_ROW_DETAIL, CHAT_TEXT_EVIDENCE } from './chat-row';
	import { askAgainMessage, type WidgetApprovalChange } from './tool-approval-preview';

	const widgetSources = (widget: Widget) => sourceViews.widgetSources(widget, todayLocalDate());

	let {
		change,
		place,
		showFooter = true,
		busy = false,
		onapprove,
		onreject,
		onaskagain
	}: {
		/** What the shared rule makes of the proposal, as far as this device can tell. */
		change: WidgetApprovalChange;
		/** Where the widget is: "Goes into Planning note · Household finances", "In Acme rebrand". */
		place?: string;
		/** False inside a bundle, where one footer answers every change at once. */
		showFooter?: boolean;
		busy?: boolean;
		onapprove: () => void;
		onreject: () => void;
		/** Rejects with the check's findings, so the agent can propose again. */
		onaskagain: (message: string) => void;
	} = $props();

	const verb = $derived.by(() => {
		switch (change.kind) {
			case 'created':
				return 'Create widget';
			case 'refused':
				return change.action === 'create' ? 'Not created' : 'Not changed';
			default:
				return change.part === 'data' ? 'Change widget data' : 'Change widget layout';
		}
	});
	const subject = $derived.by(() => {
		switch (change.kind) {
			case 'created':
			case 'edited':
				return change.after.title;
			case 'refused':
			case 'unchecked':
				return change.title;
			case 'unavailable':
				return undefined;
		}
	});

	/** Rows whose words are values; a reorder or a whole-list row is not one value. */
	const valued = (row: WidgetValueChange) =>
		row.kind === 'changed' ||
		row.kind === 'rewired' ||
		row.kind === 'unwired' ||
		row.kind === 'added' ||
		row.kind === 'removed';

	/**
	 * The sentence above a field diff. A data edit moves stored values only, but a value that
	 * feeds a formula moves what the formula shows too, so the line says so rather than claiming
	 * nothing else moves.
	 */
	const changeLine = $derived.by(() => {
		if (change.kind !== 'edited') return undefined;
		const count = change.changes.length;
		if (change.part === 'layout')
			return count === 1 ? '1 part of the layout changes.' : `${count} parts of the layout change.`;
		const values = change.changes.every(valued)
			? count === 1
				? '1 value changes.'
				: `${count} values change.`
			: count === 1
				? '1 change.'
				: `${count} changes.`;
		return Object.keys(change.before.layout.derived ?? {}).length > 0
			? `${values} What the widget works out from them follows.`
			: `${values} Nothing else in the widget moves.`;
	});

	const hidden = $derived(
		change.kind === 'edited' ? Math.max(0, change.changes.length - COMPACT_CHANGE_ROWS) : 0
	);

	let open = $state(false);
	let shown = $state<'before' | 'after'>('after');
</script>

<!-- A disclosure paints no wash, open or hovered: it is a line of text with a chevron, its chevron
     on the text edge. `inline` sits in the line rhythm of the reason above it, so it also drops the
     button's height; otherwise it is the last thing on the actions row. -->
{#snippet disclosure(label: string, inline = false)}
	<Collapsible.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size="sm"
				class="{inline
					? 'h-auto self-start py-0'
					: ''} gap-1.5 px-0 text-label text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground dark:hover:bg-transparent [&[data-state=open]>svg]:rotate-90"
			>
				<Icon.ChevronRight
					class="size-3.5 transition-transform duration-(--duration-micro)"
					aria-hidden="true"
				/>
				{label}
			</Button>
		{/snippet}
	</Collapsible.Trigger>
{/snippet}

{#snippet rows(list: readonly WidgetValueChange[])}
	<ul class="flex flex-col gap-bind" aria-label="What changes">
		{#each list as row, index (index)}
			<li
				class="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)] items-baseline gap-row rounded-md bg-brand/10 px-2 py-1.5 dark:bg-brand/15"
			>
				<span class="text-label font-medium break-words text-brand-muted-foreground"
					>{row.label}</span
				>
				<span class="min-w-0 text-sm break-words text-foreground">
					{#if row.kind === 'changed'}
						<del class="text-brand-muted-foreground">{row.from}</del>
						<span aria-hidden="true">→</span>
						<span class="sr-only">becomes</span>
						<strong class="font-semibold">{row.to}</strong>
					{:else if row.kind === 'rewired'}
						<!-- The old side says in words what the part read: a description, so it is not
						     struck through as a replaced value is. -->
						<span class="text-brand-muted-foreground">{row.from}</span>
						<span aria-hidden="true">→</span>
						<span class="sr-only">becomes</span>
						<strong class="font-semibold">{row.to}</strong>
					{:else if row.kind === 'added'}
						<strong class="font-semibold">{row.value}</strong>
						<span class="text-brand-muted-foreground">added</span>
					{:else if row.kind === 'removed'}
						<del class="text-brand-muted-foreground">{row.value}</del>
						<span class="text-brand-muted-foreground">removed</span>
					{:else if row.kind === 'unwired'}
						<!-- What the setting read, in words: a description, so not struck through. -->
						<span class="text-brand-muted-foreground">{row.from}</span>
						<span class="text-brand-muted-foreground">removed</span>
					{:else if row.kind === 'described'}
						<span>{row.says}</span>
					{:else}
						<span class="text-brand-muted-foreground">changed</span>
					{/if}
				</span>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet fallback(error: App.Error, reset: () => void)}
	<!-- Only the description fails here; Approve and Reject stand outside this boundary. -->
	<div class="flex flex-col gap-bind">
		<p class="text-sm text-destructive" role="alert">
			This change could not be shown, so there is nothing to review. Reject it, or try again.
		</p>
		<p class="provenance-caption">{error.message}</p>
		<Button variant="ghost" size="xs" class="self-start" onclick={reset}>Try again</Button>
	</div>
{/snippet}

{#snippet description()}
	<div class="flex min-w-0 flex-col gap-bind">
		<p class="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-sm">
			<!-- Teal marks the live thing (design system, "Accent discipline"); a refusal is not
			     one, so its verb is neutral ink, as resting text is. -->
			<span class="font-medium {change.kind === 'refused' ? 'text-muted-foreground' : 'text-brand'}"
				>{verb}</span
			>
			{#if subject}
				<span class="min-w-0 font-semibold text-foreground">{subject}</span>
			{/if}
		</p>
		{#if change.kind === 'created'}
			<p class="text-label text-muted-foreground">{change.contents}</p>
		{/if}
		{#if place}
			<p class="text-label text-muted-foreground">{place}</p>
		{/if}
		{#if change.kind === 'edited'}
			<p class="text-label text-muted-foreground">{changeLine}</p>
			{@render rows(change.changes.slice(0, COMPACT_CHANGE_ROWS))}
			{#if hidden > 0}
				<!-- Counts what it hides in the words that are true of all of it: a reorder or a
				     stretch of rows is a change, not a value. -->
				{@const rest = change.changes.slice(COMPACT_CHANGE_ROWS)}
				<p class="text-label text-muted-foreground">
					and {hidden} more {change.part === 'layout'
						? hidden === 1
							? 'part'
							: 'parts'
						: rest.every(valued)
							? hidden === 1
								? 'value'
								: 'values'
							: hidden === 1
								? 'change'
								: 'changes'}
				</p>
			{/if}
		{:else if change.kind === 'unchecked'}
			<!-- Not a verdict: the server checks the edit against the revision the agent read. -->
			<p class="text-label text-muted-foreground">
				This device has an older copy of this widget, so the change cannot be checked here.
			</p>
		{:else if change.kind === 'unavailable'}
			<p class="text-label text-muted-foreground">
				This widget is not on this device, so the change cannot be checked here.
			</p>
		{/if}
		{#if (change.kind === 'created' || change.kind === 'edited') && change.noticed.length > 0}
			<!-- Not a refusal, but something the person approving would see wrong in the widget:
			     said here, so it is known without opening the preview. The widget's own note
			     recipe: the muted callout with the info mark, never a warning colour. -->
			<div
				class="mt-bind flex gap-2 rounded-md bg-muted px-2 py-1.5 text-label text-foreground"
				data-slot="widget-approval-noticed"
			>
				<Icon.Info class="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
				<ul class="flex min-w-0 flex-col gap-bind break-words">
					{#each change.noticed as said, index (index)}
						<li>{said}</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if change.kind === 'refused'}
			{@const refusal = change}
			<p class="text-sm text-foreground"><IssueText text={refusal.reason} /></p>
			{#if refusal.certainty === 'unsaved'}
				<!-- Why this device cannot be sure: the newer copy is its own, and the server may
				     still accept the edit, so Approve anyway stays. -->
				<p class="text-label text-muted-foreground">
					This device has a change of its own that is not saved to the server yet.
				</p>
			{/if}
			<!-- No primary Approve. The check's own words are kept behind the disclosure, and are what
			     the agent is sent when asked again. A refusal this tab only predicts (an older tab can
			     be wrong about the catalog) keeps a quiet way to let the server decide. -->
			<Collapsible.Root bind:open class="flex flex-col">
				{@render disclosure('What the check found', true)}
				<Collapsible.Content class={CHAT_ROW_DETAIL}>
					{#if open}
						<div class="mt-bind flex flex-col gap-item">
							<!-- chisel-ignore design-system:no-raw-font-family -- The check's findings are machine output; mono is the code face. -->
							<ul
								class="flex flex-col gap-bind rounded-md bg-brand/10 px-2 py-1.5 font-mono {CHAT_TEXT_EVIDENCE} break-words text-foreground dark:bg-brand/15"
							>
								{#each refusal.problems as problem, index (index)}
									<li><IssueText text={problem} /></li>
								{/each}
							</ul>
							{#if showFooter && refusal.certainty !== 'certain'}
								<div class="flex flex-wrap items-baseline gap-x-2">
									<Button
										variant="link"
										size="xs"
										class="h-auto p-0 text-label text-muted-foreground"
										disabled={busy}
										onclick={onapprove}>Approve anyway</Button
									>
									<span class="text-label text-muted-foreground"
										>The server checks it again and refuses it if it is invalid.</span
									>
								</div>
							{/if}
						</div>
					{/if}
				</Collapsible.Content>
			</Collapsible.Root>
		{/if}
	</div>
{/snippet}

<!--
	A widget approval states the change rather than pasting the widget: the action and the name on
	one line, what it holds or what moves under it, and the answer in view. The widget itself waits
	behind the disclosure, read-only, because a full-size live widget pushed Approve 800px below
	the name of what was being approved.

	The ladder: 4px binds the lines under the statement to it, 12px separates the statement group
	from the actions and the actions from what the disclosure opens. What can fail to draw sits
	inside a boundary; Approve and Reject never do.
-->
<div class="flex flex-col gap-row" data-slot="widget-approval">
	<ErrorBoundary label="this change" {fallback}>
		{@render description()}
	</ErrorBoundary>

	{#if change.kind === 'refused'}
		{#if showFooter}
			{@const refusal = change}
			<div class="flex gap-2">
				<Button
					size="sm"
					variant="outline"
					disabled={busy}
					onclick={() => onaskagain(askAgainMessage(refusal))}
				>
					<Icon.Suggestion class="size-3.5" />
					Reject and ask again
				</Button>
				<!-- The quiet second answer: a person who simply does not want the change turns it
				     down without prompting another attempt. -->
				<Button size="sm" variant="ghost" disabled={busy} onclick={onreject}>Reject</Button>
			</div>
		{/if}
	{:else if change.kind === 'unchecked' || change.kind === 'unavailable'}
		{#if showFooter}
			<div class="flex gap-2">
				<Button size="sm" disabled={busy} onclick={onapprove}>Approve</Button>
				<Button size="sm" variant="outline" disabled={busy} onclick={onreject}>Reject</Button>
			</div>
		{/if}
	{:else}
		{@const proposed = change}
		<Collapsible.Root bind:open class="flex flex-col gap-row">
			<div class="flex min-w-0 items-center gap-2">
				{#if showFooter}
					<Button size="sm" disabled={busy} onclick={onapprove}>Approve</Button>
					<Button size="sm" variant="outline" disabled={busy} onclick={onreject}>Reject</Button>
				{/if}
				<span class="flex-1"></span>
				{@render disclosure(proposed.kind === 'created' ? 'Preview' : 'Before and after')}
			</div>
			<!-- Mounted only while open: a closed preview must not run a whole widget unseen. -->
			<Collapsible.Content class={CHAT_ROW_DETAIL}>
				{#if open}
					<ErrorBoundary label="this preview" {fallback}>
						{#if proposed.kind === 'created'}
							<WidgetView widget={proposed.after} sources={widgetSources(proposed.after)} />
						{:else}
							<div class="flex flex-col gap-item">
								{#if hidden > 0}
									<!-- Every change, where there is room for it. -->
									{@render rows(proposed.changes)}
								{/if}
								<ToggleGroup.Root
									type="single"
									variant="outline"
									size="sm"
									spacing={1}
									aria-label="Which version to show"
									bind:value={
										() => shown,
										(next: string) => {
											if (next === 'before' || next === 'after') shown = next;
										}
									}
								>
									<ToggleGroup.Item
										value="before"
										class="h-7 min-w-0 px-2.5 text-label data-[state=on]:text-brand"
										>Before</ToggleGroup.Item
									>
									<ToggleGroup.Item
										value="after"
										class="h-7 min-w-0 px-2.5 text-label data-[state=on]:text-brand"
										>After</ToggleGroup.Item
									>
								</ToggleGroup.Root>
								<!-- Keyed, so each version is its own read-only view of its own data; the After
								     one works its formulas out from the proposed data, which nothing saves. -->
								{#key shown}
									{@const widget = shown === 'before' ? proposed.before : proposed.after}
									<WidgetView {widget} sources={widgetSources(widget)} />
								{/key}
							</div>
						{/if}
					</ErrorBoundary>
				{/if}
			</Collapsible.Content>
		</Collapsible.Root>
	{/if}
</div>
