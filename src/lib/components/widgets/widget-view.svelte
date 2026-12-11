<script lang="ts" module>
	import type { WidgetChange } from '$lib/models/widgets';
	import type { WidgetEditOutcome } from './widget-edits';

	export type WidgetChangeHandler = (change: WidgetChange) => Promise<WidgetEditOutcome>;
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { createStateStore, resolvePropValue } from '@json-render/core';
	import { JsonUIProvider, Renderer } from '@json-render/svelte';
	import { createWidgetPresentationController } from '$lib/factories/widgets/presentation';
	import { readWidgetControlData } from '$lib/client/widgets/control-reader';
	const presentation = createWidgetPresentationController();
	import {
		type Widget,
		type WidgetData,
		type WidgetSourceRows,
		type WidgetSources
	} from '$lib/models/widgets';
	import { widgetRegistry } from './registry';
	import UnsupportedElement from './elements/unsupported-element.svelte';
	import * as Field from '$lib/components/ui/field';
	import { AgentAction, agentActions } from '$lib/components/agent';
	import WidgetFrame from './widget-frame.svelte';
	import WidgetProblem from './elements/widget-problem.svelte';
	import { offerFix } from './layout/nesting';

	/**
	 * Renders a widget with json-render and turns what its controls change into `data` changes.
	 * Without `onChange` the widget is shown read-only. `sources` are the rows its workspace
	 * sources show, which the caller reads (`widgetSources`) because it knows where it runs.
	 */
	let {
		widget,
		sources,
		onChange,
		surface = 'frame',
		action
	}: {
		widget: Widget;
		sources: WidgetSources;
		onChange?: WidgetChangeHandler;
		/**
		 * Where the widget is shown. `frame` sets it into a page as an object with a header band,
		 * as a note does; `page` is the widget's own page, which is the frame itself, so the
		 * root Card's description leads the body instead. `preview` is the frame drawn as a
		 * picture of the widget: inert, so nothing in it takes focus or a click, and its controls
		 * keep their resting look rather than the disabled one. `tile` is that picture without
		 * the band, as a gallery tile draws it: the caption under the tile is its one title.
		 */
		surface?: 'frame' | 'page' | 'preview' | 'tile';
		/** The host's action in the header band, such as Open in a note. */
		action?: Snippet;
	} = $props();

	const rowsOf = (value: WidgetSources): WidgetSourceRows =>
		value.kind === 'rows' ? value.rows : {};

	/** Controls write the store on every keystroke; one change is handed over per pause. */
	const PAUSE_MS = 350;

	// The data this view last agreed with the record. A control change is diffed against it, and
	// a record that differs from it changed elsewhere (sync, an agent, another view).
	let observed: WidgetData = untrack(() => widget.data);
	let failure = $state<string | null>(null);
	let pending: (() => void) | undefined;
	/** Changes handed over whose write to the local queue has not finished yet. */
	let staging = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	// One store for the life of the view, holding the data and the values computed from it. The
	// store copies along the changed path and never writes into its input.
	const initial = untrack(() => presentation.render(widget.layout, widget.data, rowsOf(sources)));
	const store = createStateStore(initial.state);
	let formulaIssues = $state(initial.issues);
	/** The state the parts were last inspected on: a part whose reads find nothing says so. */
	let inspected = $state(initial);

	const view = $derived(
		presentation.view(widget.layout, inspected, sources.kind === 'rows' ? 'known' : 'unknown')
	);
	const spec = $derived({ root: view.layout.root, elements: view.layout.elements });

	// The store is the library's own model, outside Svelte's reactivity: each write bumps this
	// count, so a read that depends on the store follows it.
	let revision = $state(0);
	$effect(() => store.subscribe(() => (revision += 1)));

	/** The root Card's description. The band or the page shows it, so the Card does not. */
	const description = $derived.by(() => {
		void revision;
		const root = widget.layout.elements[widget.layout.root];
		if (root?.type !== 'Card' || root.props.description === undefined) return undefined;
		const value = resolvePropValue(root.props.description, { stateModel: store.getSnapshot() });
		return typeof value === 'string' && value.trim() !== '' ? value : undefined;
	});

	// A part the widget cannot show offers the way to change it, where the widget can change.
	offerFix(untrack(() => onChange) ? fix : undefined);

	/** The data the controls hold now. The store is the library's untyped model, read at the edge. */
	const currentData = () => readWidgetControlData(store.getSnapshot());

	/** Bring the store to `data` key by key, so mounted controls keep their focus. */
	const adopt = (data: WidgetData) => {
		const rendered = presentation.render(widget.layout, data, rowsOf(sources));
		const { state, issues } = rendered;
		const keys = new Set([...Object.keys(store.getSnapshot()), ...Object.keys(state)]);
		store.update(Object.fromEntries([...keys].map((key) => [`/${key}`, state[key]])));
		formulaIssues = issues;
		inspected = rendered;
		observed = data;
	};

	/** Work the formulas out again after a control changed the data or the layout changed. */
	const recompute = () => {
		const data = currentData();
		if (!data.success) return;
		const rendered = presentation.render(widget.layout, data.data, rowsOf(sources));
		const { state, issues } = rendered;
		formulaIssues = issues;
		inspected = rendered;
		for (const root of ['sources', 'derived'] as const)
			if (JSON.stringify(store.get(`/${root}`)) !== JSON.stringify(state[root]))
				store.set(`/${root}`, state[root]);
	};

	// Formulas follow every keystroke, before the change is handed over, so a result is live.
	$effect(() => store.subscribe(recompute));

	// A layout edit, or a todo or note changing under a dashboard, works the values out again.
	$effect(() => {
		void widget.layout;
		void sources;
		untrack(recompute);
	});

	const flush = () => {
		clearTimeout(timer);
		timer = undefined;
		const send = pending;
		pending = undefined;
		send?.();
	};

	$effect(() => {
		const data = widget.data;
		untrack(() => {
			// While a change is waiting, the record is about to change because of it.
			if (pending === undefined && presentation.changes(observed, data).length > 0) adopt(data);
		});
	});

	$effect(() => {
		const handler = onChange;
		if (!handler) return;
		const unsubscribe = store.subscribe(() => {
			pending = () => {
				const next = currentData();
				if (!next.success) {
					failure = 'The widget produced data it cannot save.';
					adopt(widget.data);
					return;
				}
				const patch = presentation.changes(observed, next.data);
				if (patch.length === 0) return;
				observed = next.data;
				const change: WidgetChange = { kind: 'data', patch };
				staging += 1;
				void handler(change)
					.then((outcome) => {
						failure = outcome.kind === 'failure' ? outcome.message : null;
						if (outcome.kind === 'failure') adopt(widget.data);
					})
					.finally(() => (staging -= 1));
			};
			clearTimeout(timer);
			timer = setTimeout(flush, PAUSE_MS);
		});
		const onHidden = () => {
			if (document.visibilityState === 'hidden') flush();
		};
		window.addEventListener('pagehide', flush);
		document.addEventListener('visibilitychange', onHidden);
		return () => {
			unsubscribe();
			window.removeEventListener('pagehide', flush);
			document.removeEventListener('visibilitychange', onHidden);
			// Leaving the view still hands over what was typed.
			flush();
		};
	});

	/**
	 * A reload inside the pause, or before the queue write lands, would drop the last edit: the
	 * write is asynchronous and `pagehide` does not wait for it. Hand the edit over now, and ask
	 * the browser to hold the page while it is still being written, as the note editor does.
	 */
	function onbeforeunload(event: BeforeUnloadEvent): void {
		flush();
		if (staging > 0) event.preventDefault();
	}
</script>

<svelte:window {onbeforeunload} />

{#snippet fix()}
	<AgentAction
		action={agentActions.widget}
		variant="outline"
		class="w-fit text-label text-foreground hover:text-foreground"
		context={{
			projectId: widget.projectId,
			chips: [{ kind: 'widget', id: widget.id, name: widget.title }]
		}}
	/>
{/snippet}

{#snippet body()}
	<!-- A widget keeps its own typography wherever it is shown. In a note it sits inside the
	     editor's `prose` body: `not-prose` keeps Tailwind Typography's margins, link and table
	     styles out of it, and `text-sm`, the app's base size, replaces the note's body size it
	     would otherwise inherit. The editor's own rules fence widget nodes off in `editor.css`. -->
	<div
		data-slot="widget-view"
		data-widget-id={widget.id}
		class="not-prose @container flex min-w-0 flex-col gap-group text-sm"
	>
		<Field.Set
			disabled={!onChange && surface !== 'preview' && surface !== 'tile'}
			class="min-w-0 gap-0"
		>
			<JsonUIProvider {store}>
				<Renderer {spec} registry={widgetRegistry} fallback={UnsupportedElement} />
			</JsonUIProvider>
		</Field.Set>
		{#if failure}
			<p role="alert" class="text-label text-destructive">{failure}</p>
		{/if}
		{#if widget.layout.sources && sources.kind === 'unavailable'}
			<p role="status" class="text-label text-muted-foreground">
				This widget shows workspace data, which is not loaded here.
			</p>
		{/if}
		{#if view.problems.length > 0}
			<WidgetProblem
				title="Part of this widget reads nothing it can show."
				reasons={view.problems}
			/>
		{/if}
		{#if formulaIssues.length > 0}
			<WidgetProblem
				title="Part of this widget could not be worked out."
				reasons={formulaIssues.map((issue) => `${issue.path.split('/').at(-1)}: ${issue.message}`)}
			/>
		{/if}
	</div>
{/snippet}

{#if surface === 'page'}
	<div class="not-prose flex min-w-0 flex-col gap-group">
		{#if description}
			<p data-slot="widget-lead" class="text-base text-muted-foreground">{description}</p>
		{/if}
		{@render body()}
	</div>
{:else if surface === 'preview'}
	<div inert class="min-w-0">
		<WidgetFrame band={{ title: widget.title, description }}>{@render body()}</WidgetFrame>
	</div>
{:else if surface === 'tile'}
	<div inert class="min-w-0" data-slot="widget-tile-frame">
		<WidgetFrame band={undefined}>{@render body()}</WidgetFrame>
	</div>
{:else}
	<WidgetFrame band={{ title: widget.title, description, action }}>{@render body()}</WidgetFrame>
{/if}
