<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import type { Widget, WidgetId } from '$lib/models/widgets';
	import type { ProjectId } from '$lib/models/projects';
	import PageShell from '$lib/components/layout/page-shell.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Form } from '$lib/components/ui/form';
	import { Label } from '$lib/components/ui/label';
	import * as Breadcrumb from '$lib/components/ui/breadcrumb';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as InputGroup from '$lib/components/ui/input-group';
	import * as Select from '$lib/components/ui/select';
	import EmptyState from '$lib/components/shared/empty-state.svelte';
	import * as Icon from '$lib/components/icons';
	import * as Scene from '$lib/components/icons/scenes';
	import { workspaceApplication, type WorkspaceGraph } from '$lib/factories/workspace/session';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { widgetTab } from '$lib/stores/workbench/tab-ref';
	import { todayLocalDate } from '$lib/client/todos/local-date';
	import { widgetEditsOf } from '../widget-edits';
	import WidgetChooser, { type WidgetPick } from '../widget-chooser.svelte';
	import WidgetTile from './widget-tile.svelte';
	import { tileMeta } from './widget-meta';
	import { createWidgetPresentationController } from '$lib/factories/widgets/presentation';

	/**
	 * One project's widgets as tiles that show each whole widget (design system, "Widget
	 * gallery"). The search matches names and what the widgets show; the project chooser moves
	 * between projects; the trash link reaches the widgets moved out of the gallery.
	 */
	let {
		projectId,
		query: initialQuery = '',
		graph = workspaceApplication,
		onopen = (widget: Widget) => void workbench.openTab(widgetTab(widget.id)),
		onsearch
	}: {
		projectId: ProjectId;
		/** The search the URL carries when the page opens. */
		query?: string;
		/** The workspace and its views; a test supplies its own. */
		graph?: WorkspaceGraph;
		onopen?: (widget: Widget) => void;
		/** The search as typed, for the route to keep in its URL. */
		onsearch?: (query: string) => void;
	} = $props();

	const views = $derived(graph.views);
	const edits = $derived(widgetEditsOf(graph));
	const presentation = createWidgetPresentationController();

	let query = $state(untrack(() => initialQuery));
	let contentWidth = $state(0);
	/** Two columns from a 768px content width, drawn at 0.75; one column below, at full size. */
	const twoColumns = $derived(contentWidth >= 768);
	const scale = $derived(twoColumns ? 0.75 : 1);
	const cap = $derived(twoColumns ? 480 : 420);

	const project = $derived(views.get('projects', projectId));
	const projects = $derived(views.projects);
	const everyWidget = $derived(views.widgets(projectId));
	const widgets = $derived(views.widgets(projectId, query));
	const placements = $derived(views.widgetPlacements());
	const trashed = $derived(views.trashedWidgets(projectId).length);
	const today = todayLocalDate();

	let chooserOpen = $state(false);
	let renameTarget = $state<Widget | undefined>(undefined);
	let renameValue = $state('');
	let grid = $state<HTMLUListElement>();

	$effect(() => {
		const text = query.trim();
		untrack(() => onsearch?.(text));
	});

	const pickProject = (value: string) => {
		if (value !== projectId) void goto(`/widgets?projectId=${value}`);
	};

	function startRename(widget: Widget): void {
		renameTarget = widget;
		renameValue = widget.title;
	}

	async function commitRename(): Promise<void> {
		const target = renameTarget;
		if (!target || !renameValue.trim()) return;
		if ((await edits.rename(target, renameValue)).kind === 'staged') renameTarget = undefined;
	}

	/** A widget picked in the chooser is made in this project; its tile leads the grid. */
	async function create(
		pick: WidgetPick
	): Promise<{ kind: 'created' } | { kind: 'failure'; message: string }> {
		if (pick.kind !== 'template') return { kind: 'created' };
		query = '';
		let id: WidgetId;
		try {
			id = await edits.createFromTemplate({
				template: pick.template,
				projectId,
				title: pick.title
			});
		} catch (failure) {
			const message =
				failure instanceof Error ? failure.message : 'The widget could not be created';
			toast.error(message);
			return { kind: 'failure', message };
		}
		// The gallery stays where it is: the new tile takes focus, and the toast offers the way in.
		toast(`Created “${pick.title}” in ${project?.name ?? 'this project'}.`, {
			action: {
				label: 'Open',
				onClick: () => {
					const created = views.widget(id);
					if (created && !created.archivedAt) onopen(created);
					else toast.error(`“${pick.title}” is no longer in this project.`);
				}
			}
		});
		await tick();
		// After the dialog has handed focus back to the button that opened it.
		requestAnimationFrame(() =>
			grid
				?.querySelector<HTMLElement>(`[data-widget-tile="${id}"] [data-slot="widget-tile-link"]`)
				?.focus()
		);
		return { kind: 'created' };
	}

	/**
	 * Move a widget to the trash at once and offer Undo, instead of asking first. Focus moves to
	 * the tile that takes its place, so the keyboard keeps its position in the grid.
	 */
	async function trash(widget: Widget): Promise<void> {
		const index = widgets.findIndex((entry) => entry.id === widget.id);
		if ((await edits.changeTrash(widget.id, 'archive')).kind !== 'staged') return;
		toast(`Moved “${widget.title}” to the trash.`, {
			duration: 6000,
			action: {
				label: 'Undo',
				onClick: () => {
					void edits.changeTrash(widget.id, 'restore').then((outcome) => {
						if (outcome.kind === 'staged') toast(`Restored “${widget.title}”.`);
					});
				}
			}
		});
		await tick();
		// After the menu has handed focus back to a trigger that no longer exists.
		requestAnimationFrame(() => {
			const links = grid?.querySelectorAll<HTMLElement>('[data-slot="widget-tile-link"]') ?? [];
			const next = links[Math.min(index, links.length - 1)];
			(next ?? document.querySelector<HTMLElement>('[data-slot="widget-new"]'))?.focus();
		});
	}
</script>

{#snippet newWidget(label: string, extra = '')}
	<Button data-slot="widget-new" class={extra} onclick={() => (chooserOpen = true)}>
		<Icon.Plus data-icon="inline-start" />
		{label}
	</Button>
{/snippet}

{#snippet projectChooser()}
	<Select.Root type="single" value={projectId} onValueChange={pickProject}>
		<Select.Trigger aria-label="Project" class="h-11 w-auto min-w-0 sm:h-9">
			<span class="truncate">{project?.name ?? 'Project'}</span>
		</Select.Trigger>
		<Select.Content>
			{#each projects as option (option.id)}
				<Select.Item value={option.id} label={option.name}>
					<Icon.Folder class="text-brand" />
					{option.name}
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

<PageShell
	width="wide"
	title="Widgets"
	description="Checklists, trackers and calculators you can embed in notes."
>
	{#snippet breadcrumb()}
		{#if project}
			<Breadcrumb.Root>
				<Breadcrumb.List>
					<Breadcrumb.Item>
						<Breadcrumb.Link href="/projects/{project.id}">{project.name}</Breadcrumb.Link>
					</Breadcrumb.Item>
				</Breadcrumb.List>
			</Breadcrumb.Root>
		{/if}
	{/snippet}

	{#snippet actions()}
		{#if everyWidget.length > 0}
			{@render newWidget('New widget', 'hidden sm:inline-flex')}
		{/if}
	{/snippet}

	<div bind:clientWidth={contentWidth} class="flex min-w-0 flex-col gap-group">
		{#if everyWidget.length === 0}
			<div class="flex">{@render projectChooser()}</div>
			<EmptyState
				scene={Scene.Widget}
				title="No widgets in {project?.name ?? 'this project'} yet."
				hint="Ask the agent to build one, or start from a template."
				size="large"
				label="Widgets"
			>
				{#snippet action()}{@render newWidget('New widget')}{/snippet}
			</EmptyState>
		{:else}
			<div class="flex flex-wrap items-center gap-2 sm:flex-nowrap">
				<Label class="sr-only" for="widget-search">Search widget names and contents</Label>
				<InputGroup.Root class="h-11 w-full sm:h-9 sm:min-w-0 sm:flex-1">
					<InputGroup.Addon><Icon.Search /></InputGroup.Addon>
					<InputGroup.Input
						id="widget-search"
						bind:value={query}
						placeholder="Search widget names and contents"
						onkeydown={(event) => {
							if (event.key === 'Escape' && query) {
								event.preventDefault();
								query = '';
							}
						}}
					/>
				</InputGroup.Root>
				<div class="flex min-w-0 flex-1 items-center justify-between gap-2 sm:flex-none">
					{@render projectChooser()}
					{@render newWidget('New', 'h-11 sm:hidden')}
				</div>
			</div>

			{#if widgets.length === 0}
				<div class="flex flex-col items-start gap-bind" role="status">
					<p class="text-sm text-foreground">No widget matches “{query.trim()}”.</p>
					<Button
						variant="link"
						class="h-auto p-0 text-foreground underline"
						onclick={() => (query = '')}
					>
						Clear search
					</Button>
				</div>
			{:else}
				<ul
					bind:this={grid}
					aria-label="Widgets"
					class="grid items-start gap-x-6 gap-y-section {twoColumns
						? 'grid-cols-2'
						: 'grid-cols-1'}"
				>
					{#each widgets as widget (widget.id)}
						<WidgetTile
							{widget}
							sources={views.widgetSources(widget, today)}
							meta={tileMeta(placements, widget, presentation.summarizeContents(widget.layout))}
							{scale}
							{cap}
							onopen={() => onopen(widget)}
							onrename={() => startRename(widget)}
							ontrash={() => void trash(widget)}
						/>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if trashed > 0}
			<a
				href="/trash"
				class="row-interactive mt-4 flex w-fit items-center gap-2 rounded-md text-label font-medium text-muted-foreground"
			>
				<Icon.Trash class="size-4" />
				Trash · {trashed}
				{trashed === 1 ? 'widget' : 'widgets'}
			</a>
		{/if}
	</div>
</PageShell>

<WidgetChooser bind:open={chooserOpen} {projectId} {graph} onpick={(pick) => void create(pick)} />

<Dialog.Root
	open={renameTarget !== undefined}
	onOpenChange={(next) => {
		if (!next) renameTarget = undefined;
	}}
>
	<Dialog.Content class="sm:max-w-md">
		<Form
			class="flex flex-col gap-group"
			onsubmit={(event) => {
				event.preventDefault();
				void commitRename();
			}}
		>
			<Dialog.Header>
				<Dialog.Title>Rename widget</Dialog.Title>
				<Dialog.Description>Notes that show this widget show the new name too.</Dialog.Description>
			</Dialog.Header>
			<div class="flex flex-col gap-bind">
				<Label for="widget-rename">Name</Label>
				<Input id="widget-rename" bind:value={renameValue} autocomplete="off" />
			</div>
			<Dialog.Footer>
				<Button variant="outline" type="button" onclick={() => (renameTarget = undefined)}
					>Cancel</Button
				>
				<Button type="submit" disabled={!renameValue.trim()}>Rename</Button>
			</Dialog.Footer>
		</Form>
	</Dialog.Content>
</Dialog.Root>
