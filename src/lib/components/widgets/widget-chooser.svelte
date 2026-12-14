<script lang="ts" module>
	import type { WidgetId, WidgetTemplateName } from '$lib/models/widgets';

	/** What the user chose: a new widget from a template under a name, or one the project has. */
	export type WidgetPick =
		| {
				readonly kind: 'template';
				readonly template: WidgetTemplateName;
				readonly title: string;
		  }
		| { readonly kind: 'existing'; readonly widgetId: WidgetId };

	/** Where a chosen widget goes: into a note, or into the project's gallery only. */
	export type WidgetDestination =
		{ readonly kind: 'gallery' } | { readonly kind: 'note'; readonly noteId: NoteId };

	/** The one line each template is chosen by. A template not listed here is not offered. */
	const TEMPLATE_DESCRIPTIONS: Partial<Record<WidgetTemplateName, string>> = {
		checklist: 'Steps to tick off, with a field to add one.',
		savings: 'Monthly deposits and interest over the years.',
		loan: 'Monthly payment and total interest of a loan.',
		expenses: 'Spending by category against a budget.',
		habits: 'Daily check-ins across a week.',
		decision: 'Options scored against weighted criteria.',
		dashboard: "Counts and lists from this project's todos and notes.",
		progress: 'How much of a total is done.',
		decisions: 'Decisions with who made them and when.',
		status: 'Each part of the work and how it stands.'
	};
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import type { NoteId } from '$lib/models/notes';
	import type { ProjectId } from '$lib/models/projects';
	import type { UserId } from '$lib/models/identity';
	import type { DateTime } from '$lib/models/workspace';
	import { widgetCatalog, widgetTemplates, type Widget } from '$lib/models/widgets';
	import { createWidgetEditingController } from '$lib/factories/widgets/editing';
	import { workspaceApplication, type WorkspaceGraph } from '$lib/factories/workspace/session';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { Form } from '$lib/components/ui/form';
	import * as Icon from '$lib/components/icons';
	import { agentActions } from '$lib/components/agent';
	import { askAgent } from '$lib/client/shell/responsive-surfaces';
	import { todayLocalDate } from '$lib/client/todos/local-date';
	import WidgetView from './widget-view.svelte';
	import { placementMeta } from './library/widget-meta';

	/**
	 * The one way to start a widget, from the gallery and from a note (design system, "Widget
	 * chooser"): describe it for the agent, or pick a template and name it. In a note, a widget
	 * the project already has can be shown there too. The dialog only reports the choice; the
	 * host creates or embeds it, because only the host knows where it goes.
	 */
	let {
		open = $bindable(false),
		projectId,
		destination = { kind: 'gallery' },
		graph = workspaceApplication,
		onpick
	}: {
		open?: boolean;
		projectId: ProjectId;
		destination?: WidgetDestination;
		graph?: WorkspaceGraph;
		onpick: (pick: WidgetPick) => void;
	} = $props();

	// Two choosers can be open at once (the gallery's and a note's, side by side in a split
	// workspace), so every id a label or the listbox points at is scoped to this one.
	const uid = $props.id();
	const ids = {
		describe: `${uid}-describe`,
		name: `${uid}-name`,
		templates: `${uid}-templates`,
		option: (key: string) => `${uid}-option-${key.replace(':', '-')}`
	};

	const editing = createWidgetEditingController();
	const views = $derived(graph.views);
	const projectName = $derived(views.get('projects', projectId)?.name ?? 'this project');
	const noteTitle = $derived(
		destination.kind === 'note'
			? (views.get('notes', destination.noteId)?.title ?? 'this note')
			: ''
	);

	type Option =
		| {
				readonly kind: 'template';
				readonly key: string;
				readonly template: WidgetTemplateName;
				readonly name: string;
				readonly line: string;
				readonly widget: Widget;
		  }
		| {
				readonly kind: 'existing';
				readonly key: string;
				readonly name: string;
				readonly line: string;
				readonly widget: Widget;
		  };

	// A preview is the template as `createWidget` would save it, so what is shown is what is made.
	const templates = $derived.by((): readonly Option[] => {
		const accountId = graph.workspace.current?.bootstrap.accountId;
		if (!accountId) return [];
		return (Object.keys(widgetTemplates) as WidgetTemplateName[]).flatMap((template, index) => {
			const line = TEMPLATE_DESCRIPTIONS[template];
			if (!line) return [];
			const result = editing.createWidget(
				widgetTemplates[template],
				{
					id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` as WidgetId,
					userId: accountId as UserId,
					projectId,
					now: new Date(0).toISOString() as DateTime
				},
				widgetCatalog
			);
			return result.kind === 'applied'
				? [
						{
							kind: 'template' as const,
							key: `template:${template}`,
							template,
							name: result.widget.title,
							line,
							widget: result.widget
						}
					]
				: [];
		});
	});
	const existing = $derived.by((): readonly Option[] => {
		if (destination.kind !== 'note') return [];
		const placements = views.widgetPlacements();
		return views.widgets(projectId).map((widget) => ({
			kind: 'existing' as const,
			key: `existing:${widget.id}`,
			name: widget.title,
			line: placementMeta(placements, widget),
			widget
		}));
	});
	const options = $derived([...templates, ...existing]);

	let focusedKey = $state<string | undefined>(undefined);
	const focused = $derived(options.find((option) => option.key === focusedKey) ?? options[0]);
	let description = $state('');
	let name = $state('');
	/** Once someone types a name, moving through the templates no longer replaces it. */
	let named = $state(false);
	let list = $state<HTMLElement>();

	$effect(() => {
		const option = focused;
		if (option?.kind === 'template' && !untrack(() => named)) name = option.name;
	});

	$effect(() => {
		if (open) return;
		untrack(() => {
			description = '';
			named = false;
			focusedKey = undefined;
		});
	});

	const confirmLabel = $derived(destination.kind === 'note' ? 'Insert widget' : 'Create widget');
	const ready = $derived(focused !== undefined && (focused.kind === 'existing' || !!name.trim()));

	function confirm(): void {
		const option = focused;
		if (!option || !ready) return;
		onpick(
			option.kind === 'template'
				? { kind: 'template', template: option.template, title: name.trim() }
				: { kind: 'existing', widgetId: option.widget.id }
		);
		open = false;
	}

	function ask(trigger: HTMLElement | undefined): void {
		const words = description.trim();
		const prompt =
			destination.kind === 'note'
				? words
					? `Build a widget in this note: ${words}`
					: agentActions.widgetInNote.prompt
				: words
					? `Build a widget for this project: ${words}`
					: agentActions.widgetNew.prompt;
		// Close first: the chat opens beside the page, and the dialog would cover it.
		open = false;
		askAgent(
			{ prompt, projectId, ...(destination.kind === 'note' ? { noteId: destination.noteId } : {}) },
			trigger
		);
	}

	function move(step: number): void {
		const index = options.findIndex((option) => option.key === focused?.key);
		const next = options[Math.min(Math.max(index + step, 0), options.length - 1)];
		if (!next) return;
		focusedKey = next.key;
		list?.querySelector(`[data-key="${next.key}"]`)?.scrollIntoView({ block: 'nearest' });
	}

	function onkeydown(event: KeyboardEvent): void {
		if (event.key === 'ArrowDown') move(1);
		else if (event.key === 'ArrowUp') move(-1);
		else if (event.key === 'Home') move(-options.length);
		else if (event.key === 'End') move(options.length);
		else if (event.key === 'Enter') confirm();
		else return;
		event.preventDefault();
	}
</script>

{#snippet row(option: Option)}
	<!-- The listbox owns the keyboard (arrows, Enter); a row only takes the pointer. -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		id={ids.option(option.key)}
		data-key={option.key}
		role="option"
		tabindex="-1"
		aria-selected={option.key === focused?.key}
		class="flex cursor-pointer flex-col gap-0.5 rounded-lg px-3 py-2.5 aria-selected:bg-accent"
		onclick={() => {
			focusedKey = option.key;
			// The row clicked is already in view. Focusing the listbox would scroll the body to
			// show as much of the list as fits, and on a phone that took the description field's
			// label out of view above it.
			list?.focus({ preventScroll: true });
		}}
	>
		<span class="text-sm font-medium text-foreground">{option.name}</span>
		<span class="hidden text-label text-muted-foreground sm:block">{option.line}</span>
		{#if option.key === focused?.key}
			<span class="text-label text-muted-foreground sm:hidden">{option.line}</span>
		{/if}
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content
		data-widget-chooser
		class="flex dialog-fit flex-col gap-0 overflow-hidden rounded-2xl p-0 ring-border sm:max-w-220 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:rounded-none"
	>
		<Dialog.Header class="gap-bind p-6 pb-0">
			<Dialog.Title class="text-lg font-semibold">New widget</Dialog.Title>
			<Dialog.Description class="flex items-center gap-1.5 text-label text-muted-foreground">
				<Icon.Document class="size-3.5 shrink-0" />
				{destination.kind === 'note'
					? `Goes into ${noteTitle} · ${projectName}`
					: `Saved in ${projectName} · Not in a note yet`}
			</Dialog.Description>
		</Dialog.Header>

		<div class="min-h-0 flex-1 overflow-y-auto px-6 pt-group pb-6">
			<div class="flex flex-col gap-item">
				<Label for={ids.describe} class="text-sm font-semibold text-foreground"
					>Describe what you need</Label
				>
				<Textarea
					id={ids.describe}
					bind:value={description}
					class="min-h-19"
					placeholder="A tracker for our quarterly tax receipts, by person and category…"
				/>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="text-label text-muted-foreground">
						The agent builds it; you approve it before it is added.
					</p>
					<Button
						variant="outline"
						size="sm"
						onclick={(event) =>
							ask(event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined)}
					>
						<Icon.Suggestion data-icon="inline-start" />
						Ask the agent
					</Button>
				</div>
			</div>

			<div class="flex flex-col gap-item pt-7">
				<p id={ids.templates} class="text-sm font-semibold text-foreground">
					Or start from a template
				</p>
				<div class="grid gap-6 sm:grid-cols-[260px_minmax(0,1fr)]">
					<div
						bind:this={list}
						role="listbox"
						tabindex="0"
						aria-labelledby={ids.templates}
						aria-activedescendant={focused ? ids.option(focused.key) : undefined}
						class="flex flex-col gap-0.5 rounded-lg outline-offset-2"
						{onkeydown}
					>
						{#each templates as option (option.key)}{@render row(option)}{/each}
						{#if existing.length > 0}
							<p class="px-3 pt-row pb-1 text-sm font-semibold text-foreground">
								Or show one from {projectName}
							</p>
							{#each existing as option (option.key)}{@render row(option)}{/each}
						{/if}
					</div>
					{#if focused}
						<div class="min-w-0 max-sm:hidden" data-slot="widget-chooser-preview">
							{#key focused.key}
								<WidgetView
									surface="preview"
									widget={focused.widget}
									sources={views.widgetSources(focused.widget, todayLocalDate())}
								/>
							{/key}
						</div>
					{/if}
				</div>
			</div>
		</div>

		<Form
			class="flex flex-col gap-row border-t border-border px-6 py-4 sm:flex-row sm:items-end sm:justify-between"
			onsubmit={(event) => {
				event.preventDefault();
				confirm();
			}}
		>
			{#if focused?.kind === 'existing'}
				<p class="text-label text-muted-foreground sm:self-center">
					Shows “{focused.name}” here. A change in one note appears in all of them.
				</p>
			{:else}
				<div class="flex flex-col gap-bind sm:w-70">
					<Label for={ids.name}>Name</Label>
					<Input
						id={ids.name}
						bind:value={name}
						autocomplete="off"
						oninput={() => (named = true)}
					/>
				</div>
			{/if}
			<div class="flex items-center justify-end gap-2">
				<Button variant="outline" type="button" onclick={() => (open = false)}>Cancel</Button>
				<Button type="submit" disabled={!ready}>{confirmLabel}</Button>
			</div>
		</Form>
	</Dialog.Content>
</Dialog.Root>
