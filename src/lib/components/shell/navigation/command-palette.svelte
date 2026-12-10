<script lang="ts">
	import type { ShellContext } from '$lib/models/workspace-views';
	import type { NoteSummary } from '$lib/models/notes';
	import type { WidgetEntry } from '$lib/models/widgets';

	import * as Command from '$lib/components/ui/command';
	import * as Icon from '$lib/components/icons';
	import { commandRegistry } from '$lib/commands/registry';
	import { palette } from '$lib/stores/shell/palette.svelte';
	import { workbench } from '$lib/stores/workbench/workbench.svelte';
	import { widgetTab } from '$lib/stores/workbench/tab-ref';
	import { workspaceViews } from '$lib/factories/workspace/session';

	let {
		shell,
		widgets
	}: {
		shell: ShellContext;
		/** Live widgets with their projects; a test supplies its own. */
		widgets?: readonly WidgetEntry[];
	} = $props();

	const entries = $derived(widgets ?? workspaceViews.widgetEntries());
	const projectNames = $derived(
		new Map(shell.projects.map((project) => [project.id, project.name]))
	);

	function openNote(note: NoteSummary): void {
		palette.close();
		void workbench.openTab(note.id);
	}

	function openWidget(entry: WidgetEntry): void {
		palette.close();
		void workbench.openTab(widgetTab(entry.widget.id));
	}
</script>

<!-- Copy says what this actually does: actions, then widgets and notes by name, each with the
     project it is in, so two same-named widgets or notes can be told apart. Searching note
     bodies and widget contents is "Search notes and widgets", a separate surface. -->
<Command.Dialog
	bind:open={palette.isOpen}
	title="Go to"
	description="Go to a widget or a note, or run an action"
>
	<Command.Input placeholder="Go to a widget or a note, or run an action…" />
	<Command.List>
		<Command.Empty>Nothing found.</Command.Empty>
		<Command.Group heading="Actions">
			{#each commandRegistry as command (command.id)}
				<Command.Item onSelect={() => void command.run()}>
					<command.icon />
					{command.label}
					{#if command.shortcut}<Command.Shortcut>{command.shortcut}</Command.Shortcut>{/if}
				</Command.Item>
			{/each}
		</Command.Group>
		{#if entries.length > 0}
			<Command.Group heading="Widgets">
				{#each entries as entry (entry.widget.id)}
					<!-- The id keeps the value unique: bits-ui keys its item registry by `value`. -->
					<Command.Item
						value={`${entry.widget.title} ${entry.projectName} ${entry.widget.id}`}
						onSelect={() => openWidget(entry)}
					>
						<Icon.Widget class="size-4" />
						<span class="min-w-0 flex-1 truncate">{entry.widget.title}</span>
						<span class="shrink-0 text-label text-muted-foreground">{entry.projectName}</span>
					</Command.Item>
				{/each}
			</Command.Group>
		{/if}
		<Command.Group heading="Notes">
			{#each shell.noteTree as note (note.id)}
				<!-- The id keeps the value unique: bits-ui keys its item registry by
			     `value`, and two same-titled notes would delete each other's entry. -->
				<Command.Item value={`${note.title} ${note.id}`} onSelect={() => openNote(note)}>
					<Icon.Document class="size-4" />
					<span class="min-w-0 flex-1 truncate">{note.title}</span>
					<span class="shrink-0 text-label text-muted-foreground"
						>{projectNames.get(note.projectId) ?? ''}</span
					>
				</Command.Item>
			{/each}
		</Command.Group>
	</Command.List>
</Command.Dialog>
