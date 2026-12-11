<script lang="ts">
	import { workspaceViews } from '$lib/factories/workspace/session';
	import type { DiagramId } from '$lib/models/diagrams';
	import type { ProjectId } from '$lib/models/projects';
	import * as Dialog from '$lib/components/ui/dialog';
	import { Button } from '$lib/components/ui/button';
	import EmptyState from '$lib/components/shared/empty-state.svelte';
	import * as Icon from '$lib/components/icons';
	import { workspaceSession } from '$lib/factories/workspace/session';
	import { untrack } from 'svelte';
	import DiagramPreview from './diagram-preview.svelte';

	let {
		open = $bindable(false),
		projectId,
		onpick
	}: {
		open?: boolean;
		projectId: ProjectId;
		onpick: (diagramId: DiagramId) => void;
	} = $props();

	// Same-project only: a note cannot render a diagram from a project it does not
	// belong to, and the server rejects it anyway.
	const session = untrack(() => workspaceSession.current);
	if (!session) throw new Error('Open the workspace before choosing a diagram');
	const resources = session.resources;
	const diagrams = $derived(workspaceViews.diagrams(projectId));
	let ready = $state(false);
	let failure = $state<string | null>(null);
	async function prepare(): Promise<void | { kind: 'failure' }> {
		try {
			await resources.prepare();
			ready = true;
			failure = null;
		} catch (error) {
			failure = error instanceof Error ? error.message : 'Diagrams could not be loaded';
			return { kind: 'failure' };
		}
	}
	$effect(() => {
		if (open) void prepare();
	});

	function pick(diagramId: DiagramId): void {
		open = false;
		onpick(diagramId);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Insert a diagram</Dialog.Title>
			<Dialog.Description>
				Diagrams kept in this project. The note shows the current version, so editing the diagram
				updates every note that renders it.
			</Dialog.Description>
		</Dialog.Header>
		{#if failure}<p role="alert">{failure}</p>{:else if !ready}<p role="status">
				Loading diagrams.
			</p>{:else if diagrams.length === 0}
			<EmptyState
				icon={Icon.Diagram}
				title="No diagrams to insert yet."
				hint="A diagram starts in conversation, and appears here once you keep it."
			/>
		{:else}
			<ul class="grid max-h-96 grid-cols-1 gap-row overflow-y-auto pr-3 sm:grid-cols-2">
				{#each diagrams as diagram (diagram.id)}
					<li>
						<Button
							variant="ghost"
							class="flex h-auto w-full flex-col items-stretch justify-start gap-item p-2 text-left font-normal whitespace-normal"
							onclick={() => pick(diagram.id)}
						>
							<!-- A draw.io drawing keeps its white page in both themes ("Diagram paper"). -->
							<span
								class="block h-28 w-full overflow-hidden rounded-md ring-1 ring-border ring-inset {diagram.kind ===
								'drawio'
									? 'bg-diagram-paper p-2'
									: ''}"
							>
								<DiagramPreview
									kind={diagram.kind}
									source={diagram.source}
									renderedSvg={diagram.renderedSvg}
									title={diagram.title ?? 'Untitled diagram'}
									class="h-full w-full object-contain"
								/>
							</span>
							<span class="block truncate text-sm">{diagram.title ?? 'Untitled diagram'}</span>
						</Button>
					</li>
				{/each}
			</ul>
		{/if}
	</Dialog.Content>
</Dialog.Root>
