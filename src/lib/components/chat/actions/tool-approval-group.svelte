<script lang="ts">
	import {
		askAgainForBundle,
		bundleApproveLabel,
		isNoteBodyTool,
		type BundleRefusal,
		type WidgetRefusal
	} from './tool-approval-preview';
	import * as Icon from '$lib/components/icons';
	import type { ShellContext } from '$lib/models/workspace-views';
	import type { DrawioEmbedViews } from '$lib/controllers/workspace/views';
	import type { NewNoteBodies } from '$lib/models/note-markdown';

	import type { AgentPreferenceValues } from '$lib/models/agent';

	import type { ChatToolActivity } from '$lib/stores/agent/chat-tools';
	import { Button } from '$lib/components/ui/button';
	import ToolApprovalCard from './tool-approval-card.svelte';

	let {
		tools,
		shell,
		drawioEmbeds,
		noteBodies,
		preferences,
		busy = false,
		onapprove,
		onreject,
		onaskagain
	}: {
		tools: readonly ChatToolActivity[];
		shell?: ShellContext;
		/** Which diagram each draw.io embed in a proposed note shows. */
		drawioEmbeds: DrawioEmbedViews;
		/** Reads a proposed new note's body, and reports a read that failed by a fault. */
		noteBodies: NewNoteBodies;
		preferences?: AgentPreferenceValues;
		busy?: boolean;
		onapprove: () => void;
		onreject: () => void;
		/** Rejects with a message for the agent, so it can propose again. */
		onaskagain: (message: string) => void;
	} = $props();

	/** What this device's check refuses in each call, by position, as each card works it out. */
	let refusals = $state<(WidgetRefusal | undefined)[]>([]);

	/**
	 * The refused calls, by id. A refusal here is a prediction: the server decides, so it does not
	 * hold back the rest of the bundle. It marks its card, and lets the person ask the agent again
	 * with the check's words, naming the call they are about.
	 */
	const refused = $derived(
		tools.flatMap((tool, index): BundleRefusal[] => {
			const change = refusals[index];
			return change ? [{ callId: tool.callId ?? `#${index + 1}`, tool: tool.name, change }] : [];
		})
	);

	const approveLabel = $derived(
		bundleApproveLabel(
			tools.length,
			refused.map(({ change }) => change)
		)
	);

	// A single call keeps its own card exactly as before — the bundle is what changes, not
	// the ordinary case.
	const bundled = $derived(tools.length > 1);
	const unavailable = $derived(
		tools.some(
			(tool) =>
				isNoteBodyTool(tool.name) &&
				(tool.status !== 'approval_required' || tool.noteReview?.kind !== 'prepared')
		)
	);
</script>

{#if bundled}
	<!--
		Spacing holds the bundle together, not a tray: a bordered box around bordered cards was
		the nested-rectangle failure the surface rule exists to prevent. 24px between the
		changes, because each is a different thing to weigh, and one action row answering all.
	-->
	<div class="my-2 flex flex-col gap-group border-y border-brand py-3.5">
		<p class="text-xs font-medium text-muted-foreground">
			{tools.length} changes need your approval
		</p>
		{#each tools as tool, index (tool.callId)}
			<ToolApprovalCard
				{tool}
				{shell}
				{drawioEmbeds}
				{noteBodies}
				{preferences}
				showFooter={false}
				framed={false}
				busy={busy || unavailable}
				{onapprove}
				{onreject}
				{onaskagain}
				onrefusal={(value) => (refusals[index] = value)}
			/>
		{/each}
		<!-- Wraps on a phone: a third action does not fit beside Approve all and Reject all at 390px. -->
		<div class="flex flex-wrap gap-2">
			<Button size="sm" disabled={busy || unavailable} onclick={onapprove}>{approveLabel}</Button>
			<Button size="sm" variant="ghost" disabled={busy} onclick={onreject}>Reject all</Button>
			{#if refused.length > 0}
				<Button
					size="sm"
					variant="outline"
					disabled={busy}
					onclick={() => onaskagain(askAgainForBundle(tools.length, refused))}
				>
					<Icon.Suggestion class="size-3.5" />
					Reject all and ask again
				</Button>
			{/if}
		</div>
	</div>
{:else if tools[0]}
	<ToolApprovalCard
		tool={tools[0]}
		{shell}
		{drawioEmbeds}
		{noteBodies}
		{preferences}
		{busy}
		{onapprove}
		{onreject}
		{onaskagain}
	/>
{/if}
