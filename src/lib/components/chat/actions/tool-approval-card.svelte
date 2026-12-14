<script lang="ts">
	import type { ShellContext } from '$lib/models/workspace-views';
	import type { DrawioEmbedViews } from '$lib/controllers/workspace/views';
	import type { NewNoteBodies } from '$lib/models/note-markdown';

	import { workspaceSession } from '$lib/factories/workspace/session';
	import type { AgentPreferenceValues } from '$lib/models/agent';

	import { legacyNoteReview, type ChatToolActivity } from '$lib/stores/agent/chat-tools';
	import { createDiagramReviews } from '$lib/factories/diagrams/reviews';
	const diagramReviews = createDiagramReviews();
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Collapsible from '$lib/components/ui/collapsible';
	import { Tip } from '$lib/components/ui/tooltip';
	import * as Icon from '$lib/components/icons';
	import NoteVersionDiff from '../../notes/note-version-diff.svelte';
	import ErrorBoundary from '$lib/components/layout/error-boundary.svelte';
	import ChatMarkdown from '../chat-markdown.svelte';
	import RecordFields from './disclosure/record-fields.svelte';
	import {
		activityLabel,
		approvalConsequence,
		connectorToolLabel
	} from '../../agent/actions/tool-presentation';
	import { ConnectorLogo } from '$lib/components/connectors';
	import {
		approvalPreview,
		firstPreviewFaultReport,
		isNoteBodyTool,
		type ApprovalBaseline,
		type NewNoteTitle,
		type WidgetRefusal
	} from './tool-approval-preview';
	import { approvalFields, argumentLabel, noteTitle } from './tool-approval-fields';
	import WidgetApproval from './widget-approval.svelte';

	let {
		tool,
		shell,
		drawioEmbeds,
		noteBodies,
		preferences,
		onapprove,
		onreject,
		onaskagain,
		showFooter = true,
		framed = true,
		busy = false,
		onrefusal
	}: {
		tool: ChatToolActivity;
		shell?: ShellContext;
		/**
		 * Which diagram each draw.io embed in a proposed note shows, by the rule the note's editor
		 * uses, so the person sees the diagrams of the note they approve.
		 */
		drawioEmbeds: DrawioEmbedViews;
		/** Reads a proposed new note's body, and reports a read that failed by a fault. */
		noteBodies: NewNoteBodies;
		/** The settings in force, so a change to them can be shown as a change and not a value. */
		preferences?: AgentPreferenceValues;
		onapprove: () => void;
		onreject: () => void;
		/** Rejects with a message for the agent, so a refused proposal can be asked for again. */
		onaskagain: (message: string) => void;
		/** False inside a bundle, where one footer answers every change at once. */
		showFooter?: boolean;
		/** False inside a bundle, where the group draws one region around them all. */
		framed?: boolean;
		busy?: boolean;
		/**
		 * Told what this device's check refuses in the proposal, if anything, so a bundle can mark
		 * it and ask the agent again about this call by name.
		 */
		onrefusal?: (refusal: WidgetRefusal | undefined) => void;
	} = $props();

	/** An edit_diagram call names the diagram it changes; its labels are the before-image. */
	const editedDiagramId = $derived(
		tool.name === 'edit_diagram' && typeof tool.arguments.diagramId === 'string'
			? tool.arguments.diagramId
			: undefined
	);
	let expanded = $state(false);

	/** A widget edit names its widget; the copy on this device is what the edit is compared to. */
	const editedWidgetId = $derived(
		(tool.name === 'edit_widget_data' || tool.name === 'edit_widget_layout') &&
			typeof tool.arguments.widgetId === 'string'
			? tool.arguments.widgetId
			: undefined
	);

	/** An update_todo call names its subject by id alone; resolve it to a title. */
	const todoSubjectId = $derived(
		tool.name === 'update_todo' && typeof tool.arguments.todoId === 'string'
			? tool.arguments.todoId
			: undefined
	);
	// Notes carry their saved review; other subjects still use local workspace records.
	const resources = $derived(workspaceSession.current?.resources);
	const todoSubject = $derived(
		todoSubjectId ? resources?.view({ type: 'todos', id: [todoSubjectId] }) : undefined
	);
	const todoTitle = $derived(
		!todoSubject || todoSubject.state.kind === 'wait'
			? undefined
			: todoSubject.state.kind === 'ready'
				? todoSubject.state.value.title
				: 'Todo title unavailable'
	);
	const diagram = $derived(
		editedDiagramId ? resources?.view({ type: 'diagrams', id: [editedDiagramId] }) : undefined
	);
	const editedWidget = $derived(
		editedWidgetId ? resources?.view({ type: 'widgets', id: [editedWidgetId] }) : undefined
	);
	const diagramBaseline = $derived.by((): ApprovalBaseline => {
		if (diagram?.state.kind !== 'ready') return { kind: 'none' };
		const { source, title } = diagram.state.value;
		const read = diagramReviews.read(source);
		return read.kind === 'labels'
			? { kind: 'diagram', labels: read.labels, title: title ?? 'Untitled diagram' }
			: { kind: 'none' };
	});

	/**
	 * One baseline, chosen by what the tool actually changes.
	 *
	 * A note baseline said nothing about a settings change and a diagram cannot be
	 * diffed against a note, so passing all three and letting the preview sort it
	 * out made shapes sayable that mean nothing.
	 */
	const approvalBaseline = $derived.by((): ApprovalBaseline => {
		if (tool.name === 'update_agent_preferences')
			return preferences ? { kind: 'preferences', preferences } : { kind: 'none' };
		if (editedDiagramId) return diagramBaseline;
		if (editedWidgetId) {
			if (editedWidget?.state.kind !== 'ready') return { kind: 'none' };
			// The server's copy as this device last saw it, so a copy ahead of it only by an
			// unsaved change of this device's own is not mistaken for the server having moved on.
			const saved = resources?.snapshot({ type: 'widgets', id: [editedWidgetId] })?.value;
			return {
				kind: 'widget',
				widget: editedWidget.state.value,
				saved: saved?.type === 'widgets' ? saved.value : null
			};
		}
		if (tool.name === 'create_note') return { kind: 'new_note', bodies: noteBodies };
		if (isNoteBodyTool(tool.name))
			return {
				kind: 'note_review',
				review:
					tool.status === 'approval_required' && tool.noteReview
						? tool.noteReview
						: legacyNoteReview
			};
		return { kind: 'none' };
	});

	const preview = $derived(approvalPreview(tool.name, tool.arguments, approvalBaseline));
	/**
	 * A read of the new note's body that failed by a fault, not a limit of this device, reaches
	 * an operator once for this call on this page. The preview is derived again when its inputs
	 * change, and the card is drawn again when the turn's calls regroup into a bundle; each would
	 * otherwise report the one fault again.
	 */
	$effect(() => {
		if (preview.kind !== 'note' || preview.change.kind !== 'unpreviewed') return;
		if (preview.change.why.kind !== 'failed') return;
		const call = tool.callId ?? `${tool.name}\u0000${preview.change.markdown}`;
		if (firstPreviewFaultReport(call)) noteBodies.reportFailure(preview.change.why.error);
	});
	const approvalUnavailable = $derived(
		preview.kind === 'note' && preview.change.kind === 'failure'
	);
	const refusal = $derived(
		preview.kind === 'widget' && preview.change.kind === 'refused' ? preview.change : undefined
	);
	$effect(() => onrefusal?.(refusal));

	/**
	 * Where the widget is. A new one lands where the agent's ids say: creating does not embed it,
	 * the agent's next call does, so the note is where it goes rather than where it already is,
	 * and a note this device has not loaded is still a note. An edited one is named by its
	 * project, since two widgets in two projects can share a name.
	 */
	const widgetPlace = $derived.by((): string | undefined => {
		const projectName = (projectId: string | undefined) =>
			shell?.projects.find((candidate) => candidate.id === projectId)?.name;
		if (tool.name !== 'create_widget') {
			const project =
				editedWidget?.state.kind === 'ready'
					? projectName(editedWidget.state.value.projectId)
					: undefined;
			return project ? `In ${project}` : undefined;
		}
		const named = typeof tool.arguments.noteId === 'string';
		const note = noteTitle(shell, tool.arguments.noteId);
		const project = projectName(
			typeof tool.arguments.projectId === 'string'
				? tool.arguments.projectId
				: shell?.noteTree.find((entry) => entry.id === tool.arguments.noteId)?.projectId
		);
		const into = note
			? `Goes into ${note}`
			: named
				? 'Goes into a note this device has not loaded'
				: undefined;
		if (into) return project ? `${into} · ${project}` : into;
		if (project) return `Saved in ${project} · Not in a note yet`;
		return undefined;
	});
	const loadingDiagram = $derived(
		diagram?.state.kind === 'wait' || editedWidget?.state.kind === 'wait'
	);
	const fields = $derived(approvalFields(tool.arguments, shell));
	const subject = $derived(
		preview.kind === 'note'
			? preview.change.kind === 'failure'
				? 'Note'
				: preview.change.kind === 'prepared'
					? preview.change.title
					: // A blank title is no title; the card names nothing the server will not.
						preview.change.title.kind === 'titled'
						? preview.change.title.text
						: undefined
			: preview.kind === 'diagram'
				? preview.change.title
				: preview.kind === 'widget' &&
					  (preview.change.kind === 'created' || preview.change.kind === 'edited')
					? preview.change.after.title
					: preview.kind === 'settings'
						? // The tool's own name is the whole subject; the fields below are the change.
							undefined
						: (fields.headline ?? todoTitle)
	);

	/** How many items the compact card shows before it starts counting the rest. */
	const COMPACT_ITEM_CAP = 5;

	/**
	 * The dialog is offered only where the compact card is actually holding something back: a
	 * diff that needs more width than a 384px column has, or a list longer than the cap. Offered
	 * for every call, it opened a full-width modal onto a single line — "Default model:
	 * openai/gpt-5.6" — which asked the user to open a window to learn nothing. A change already
	 * shown whole is one the user can answer where it is.
	 */
	const expandable = $derived(
		preview.kind === 'note'
			? preview.change.kind === 'prepared' || preview.change.kind === 'created'
			: preview.kind === 'arguments' && (fields.items?.length ?? 0) > COMPACT_ITEM_CAP
	);
	const consequence = $derived(approvalConsequence(tool));
	/** A call into a connected service carries that service's mark, so whose data it touches reads first. */
	const connector = $derived(
		tool.status !== 'failed' && tool.source === 'connector' ? connectorToolLabel(tool) : undefined
	);

	/**
	 * With a subject to lead on, the tool's own name becomes the subtitle; without one there
	 * is nothing else to head the block with, so it takes the title back rather than leaving
	 * the change unnamed.
	 *
	 * The action and its subject share one line. Split across two, the pair read as a note
	 * that happened to be mentioned; together they say what is about to happen to which
	 * thing, which is the whole question being asked.
	 */
	const heading = $derived(subject ? `${activityLabel(tool)} · ${subject}` : activityLabel(tool));
	const action = $derived(subject ? activityLabel(tool) : undefined);

	/**
	 * A second line only where it adds something. The consequence of an archive or a version
	 * restore is not visible in the change itself; the tool's own name is, in the title
	 * directly above.
	 */
	const caption = $derived(consequence);

	/** Long string payloads are prose the model wrote, so they read as prose. */
	const proseFields = $derived(
		isNoteBodyTool(tool.name) || preview.kind === 'note'
			? []
			: Object.entries(tool.arguments)
					.filter(([, value]) => typeof value === 'string' && value.length > 120)
					.map(([key, value]) => ({ key: argumentLabel(key), text: value as string }))
	);
</script>

{#snippet labelList(title: string, labels: readonly string[])}
	<p class="text-sm">
		<span class="text-muted-foreground">{title}</span>
		{labels.join(', ')}
	</p>
{/snippet}

{#snippet untitled(title: NewNoteTitle)}
	{#if title.kind === 'untitled'}
		<!-- Said, not decided: the server refuses it, and the person may still send it. -->
		<p class="text-sm text-destructive">
			This note has no title. The server refuses a note without one.
		</p>
	{/if}
{/snippet}

{#snippet changeBody(compact: boolean)}
	{#if preview.kind === 'widget'}
		<!-- A widget proposal is WidgetApproval's to describe; only its loading state comes here. -->
	{:else if preview.kind === 'diagram'}
		<!--
			Labels, not a picture. The server cannot render draw.io, so a card that waited
			for one would show nothing at the moment the user is deciding — and the labels
			are the part of a diagram a person recognises anyway.
		-->
		{#if preview.change.kind === 'unreadable'}
			<p class="text-sm text-destructive">
				This diagram could not be read, so there is nothing to show. Rejecting is safe.
			</p>
		{:else if preview.change.kind === 'created'}
			{@render labelList('Contains:', preview.change.labels)}
		{:else}
			{#if preview.change.added.length}
				{@render labelList('Adds:', preview.change.added)}
			{/if}
			{#if preview.change.removed.length}
				{@render labelList('Removes:', preview.change.removed)}
			{/if}
			{#if !preview.change.added.length && !preview.change.removed.length}
				<p class="text-sm text-muted-foreground">
					No labels change. This alters layout or styling only.
				</p>
			{:else}
				<p class="text-xs text-muted-foreground">
					{preview.change.kept} unchanged
				</p>
			{/if}
		{/if}
	{:else if preview.kind === 'note'}
		{#if preview.change.kind === 'failure'}
			{#each preview.change.problems as problem (problem)}
				<p class="text-sm text-destructive">{problem}</p>
			{/each}
		{:else if preview.change.kind === 'prepared'}
			{@const noteId = preview.change.noteId}
			<NoteVersionDiff
				base={preview.change.body.base}
				candidate={preview.change.body.candidate}
				baseLabel="Reviewed note"
				candidateLabel="Proposed change"
				layout={compact ? 'stacked' : 'split'}
				frame={compact ? 'bare' : 'box'}
				focus={compact}
				{compact}
				resolveDrawio={(reference) => drawioEmbeds.noteDrawioEmbed(noteId, reference)}
			/>
			<p class="text-sm text-muted-foreground">
				Reviewed revision {preview.change.revision}. If the note changes, a new review is required.
			</p>
		{:else if preview.change.kind === 'unpreviewed'}
			{@render untitled(preview.change.title)}
			<!-- A prediction this device could not make is not a refusal: the server reads the
			     Markdown again and decides, so Approve and Reject stay. -->
			<p class="text-sm text-muted-foreground">
				{preview.change.why.kind === 'too_large'
					? 'This note is too large to preview here. The server checks it when you approve.'
					: preview.change.why.kind === 'too_deep'
						? 'This note cannot be previewed here. The server checks it when you approve.'
						: 'The preview failed here. The server checks it when you approve.'}
			</p>
			<Collapsible.Root>
				<Collapsible.Trigger class="flex items-center gap-1 text-sm text-muted-foreground">
					<Icon.ChevronDown class="size-3.5" />Markdown as sent
				</Collapsible.Trigger>
				<Collapsible.Content class="pt-2">
					<pre
						class="max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs break-all whitespace-pre-wrap">{preview
							.change.markdown}</pre>
				</Collapsible.Content>
			</Collapsible.Root>
			{#if fields.location}
				<p class="provenance-caption pt-1">{fields.location}</p>
			{/if}
		{:else}
			<!-- The whole new note, as it will read: there is nothing before it to compare with. -->
			{@render untitled(preview.change.title)}
			{@const projectId = preview.change.projectId}
			<NoteVersionDiff
				base={preview.change.document}
				candidate={preview.change.document}
				baseLabel="New note"
				candidateLabel="New note"
				layout="candidate"
				frame={compact ? 'bare' : 'box'}
				showCounts={false}
				{compact}
				resolveDrawio={(reference) => drawioEmbeds.drawioEmbed(projectId, reference)}
			/>
			{#if fields.location}
				<p class="provenance-caption pt-1">{fields.location}</p>
			{/if}
		{/if}
	{:else if preview.kind === 'settings'}
		<!-- The same `from → to` renderer the settled row uses, so the question asked before the
		     change and the record left after it read as one thing rather than two. -->
		<div class="text-sm">
			<RecordFields changed={preview.change.changes} />
		</div>
		{#if preview.change.notice}
			<p class="text-sm text-muted-foreground">{preview.change.notice}</p>
		{/if}
	{:else}
		{#each fields.details as detail (detail)}
			<p class="text-sm text-muted-foreground">{detail}</p>
		{/each}
		{@const items = fields.items ?? []}
		{@const shown = compact ? items.slice(0, COMPACT_ITEM_CAP) : items}
		{#each shown as item, index (index)}
			<div class="flex flex-col gap-bind {shown.length > 1 ? 'border-l-2 border-border pl-2' : ''}">
				{#if item.headline}
					<p class="text-sm">{item.headline}</p>
				{/if}
				{#each item.details as detail (detail)}
					<p class="text-sm text-muted-foreground">{detail}</p>
				{/each}
			</div>
		{/each}
		{#if compact && items.length > shown.length}
			<p class="text-sm text-muted-foreground">…and {items.length - shown.length} more</p>
		{/if}
		{#each proseFields as field (field.key)}
			<div class="flex flex-col gap-bind">
				<p class="provenance-caption">{field.key}</p>
				<ChatMarkdown content={field.text} />
			</div>
		{/each}
		{#if fields.location}
			<!-- Provenance is about the whole change, so it sits a step away from it. -->
			<p class="provenance-caption pt-1">{fields.location}</p>
		{/if}
	{/if}
{/snippet}

{#snippet fallback(error: App.Error, reset: () => void)}
	<div class="flex flex-col gap-bind">
		<p class="text-sm text-destructive" role="alert">
			This change could not be previewed, so there is nothing to review. Reject it, or try again.
		</p>
		<p class="provenance-caption">{error.message}</p>
		<Button variant="ghost" size="xs" class="self-start" onclick={reset}>Try again</Button>
	</div>
{/snippet}

<!--
	Flat, with no rectangle of its own — the panel is already a surface, which is why the
	thread gives the agent no bubble either, and a card here made three nested outlines in a
	384px column. What marks the region instead is a pair of teal hairlines and the air
	around them: a pending approval is the live thing on the screen, which is exactly what
	the accent is for, and a rule costs one line where a box costs four edges.

	It leads with the action and its subject on one line, so the first thing read says what
	is about to happen to which thing. The ladder inside: 4px binds the title to its caption,
	8px to the change, 24px to the actions.
-->
<div class="flex flex-col gap-item {framed ? 'my-2 border-y border-brand py-3.5' : ''}">
	{#if preview.kind === 'widget' && !loadingDiagram}
		<!-- Its own boundaries sit around what can fail to draw, never around Approve and Reject. -->
		<WidgetApproval
			change={preview.change}
			place={widgetPlace}
			{showFooter}
			{busy}
			{onapprove}
			{onreject}
			{onaskagain}
		/>
	{:else}
		<div class="flex min-w-0 items-baseline gap-2">
			{#if connector}
				<ConnectorLogo
					logo={connector.logo}
					title={connector.service}
					size="sm"
					class="self-center"
				/>
			{/if}
			<p class="min-w-0 flex-1 truncate text-sm font-medium">{heading}</p>
			{#if expandable}
				<Tip text="Review in full">
					{#snippet children({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon-xs"
							class="-my-1 shrink-0"
							aria-label="Review in full"
							onclick={() => (expanded = true)}
						>
							<Icon.External class="size-3.5" />
						</Button>
					{/snippet}
				</Tip>
			{:else if preview.kind === 'settings'}
				<!-- Where the dialog would have been: a settings change is one the user can also make
			     themselves, and the control that makes it is the one place that shows the rest of
			     what this would sit alongside. -->
				<Button
					href={preview.change.settingsHref}
					variant="link"
					size="xs"
					class="-my-1 h-auto shrink-0 p-0">Open settings</Button
				>
			{/if}
		</div>
		{#if caption}
			<!-- Bound to the subject as one unit, so the pair reads before the change does. -->
			<p class="-mt-1 text-sm text-muted-foreground">{caption}</p>
		{/if}
		{#if loadingDiagram}
			<p class="text-sm text-muted-foreground">
				{editedWidgetId ? 'Loading the current widget…' : 'Loading the current diagram…'}
			</p>
		{:else}
			<!-- Unreadable saved reviews remain rejectable and cannot be approved. -->
			<ErrorBoundary label="this change preview" {fallback}>
				<div class="flex flex-col gap-item">
					{@render changeBody(true)}
				</div>
			</ErrorBoundary>
		{/if}
		{#if showFooter}
			<div class="mt-4 flex gap-2">
				<Button size="sm" disabled={busy || approvalUnavailable} onclick={onapprove}>Approve</Button
				>
				<Button size="sm" variant="ghost" disabled={busy} onclick={onreject}>Reject</Button>
			</div>
		{/if}
	{/if}
</div>

{#if expandable}
	<Dialog.Root bind:open={expanded}>
		<Dialog.Content class="dialog-fill flex flex-col sm:max-w-7xl">
			<Dialog.Header>
				<Dialog.Title>{heading}</Dialog.Title>
				<Dialog.Description>
					{action ? `${action} · ` : ''}Review the change before approving it.
				</Dialog.Description>
			</Dialog.Header>
			<!-- The dialog exists to give the comparison the width the panel cannot: the diff
		     takes the height rather than sitting capped in the middle of it. -->
			<div class="flex min-h-0 flex-1 flex-col gap-row overflow-y-auto">
				<ErrorBoundary label="this change preview" {fallback}>
					{@render changeBody(false)}
				</ErrorBoundary>
			</div>
			<Dialog.Footer>
				<Button
					size="sm"
					disabled={busy || approvalUnavailable}
					onclick={() => {
						expanded = false;
						onapprove();
					}}>Approve</Button
				>
				<Button
					size="sm"
					variant="ghost"
					onclick={() => {
						expanded = false;
						onreject();
					}}>Reject</Button
				>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
{/if}
