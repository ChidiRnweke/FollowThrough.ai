<script lang="ts">
	import type { AgentExecutionMode, AgentModel, ConversationImageInput } from '$lib/models/agent';
	import type { ContextChip, SelectionChip } from '$lib/stores/agent/chat.svelte';
	import type { ResourceChip } from '$lib/models/chat';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Tip } from '$lib/components/ui/tooltip';
	import * as HoverCard from '$lib/components/ui/hover-card';
	import * as InputGroup from '$lib/components/ui/input-group';
	import { ModelInlinePicker } from '$lib/components/agent';
	import * as Icon from '$lib/components/icons';
	import { Increases } from '$lib/hooks/increases.svelte';
	import ImageLightbox from '../image-lightbox.svelte';

	/**
	 * Six kinds of candidate outgrow the panel, so the list scrolls at the same height as the
	 * command list; the arrow keys move `highlighted`, and the row they land on is kept in view.
	 */
	let mentionList = $state<HTMLDivElement | null>(null);
	$effect(() => {
		const row = mentionList?.querySelectorAll('[role="option"]')[highlighted];
		row?.scrollIntoView({ block: 'nearest' });
	});

	/** Total over the resource kinds, so a new kind is a type error here, not a "Note" label. */
	const resourceKinds: Record<
		ResourceChip['kind'],
		{ readonly label: string; readonly icon: typeof Icon.Document }
	> = {
		note: { label: 'Note', icon: Icon.Document },
		folder: { label: 'Folder', icon: Icon.Folder },
		skill: { label: 'Skill', icon: Icon.Skill },
		widget: { label: 'Widget', icon: Icon.Widget },
		diagram: { label: 'Diagram', icon: Icon.Diagram },
		attachment: { label: 'File', icon: Icon.Attachment },
		connections: { label: 'Connections', icon: Icon.Activity }
	};

	let {
		prompt = $bindable(''),
		textareaRef = $bindable<HTMLTextAreaElement | null>(null),
		placeholder,
		autoChip,
		liveSelection,
		chips,
		mentionCandidates,
		mentionPlace,
		chipPlace,
		highlighted,
		selectedImages,
		agentAvailable,
		isStreaming,
		connection,
		executionMode,
		models,
		modelOverride,
		defaultModelId,
		visionModelOverride,
		defaultVisionModelId,
		onremovechip,
		onpinselection,
		onpick,
		onhighlight,
		onremoveimage,
		onfiles,
		onkeydown,
		oninput,
		onbeforeinput,
		onpaste,
		ontoggleexecutionmode,
		onmodelchange,
		onvisionmodelchange,
		onsend,
		onstop
	}: {
		prompt?: string;
		textareaRef?: HTMLTextAreaElement | null;
		/** What to ask for, said where the reader types: a general request, or a change. */
		placeholder: string;
		autoChip?: ContextChip;
		/** The passage highlighted right now: attached, but still following the caret. */
		liveSelection?: SelectionChip;
		chips: readonly ContextChip[];
		mentionCandidates: readonly ResourceChip[];
		/** The project a candidate lives in, shown beside it so same-named items differ. */
		mentionPlace: (candidate: ResourceChip) => string | undefined;
		/**
		 * The project of a chip whose name another of the person's widgets shares, shown on the
		 * chip as the @ menu showed it, so the two stay apart once one is picked.
		 */
		chipPlace: (chip: ContextChip) => string | undefined;
		highlighted: number;
		selectedImages: readonly ConversationImageInput[];
		agentAvailable: boolean;
		isStreaming: boolean;
		connection: 'detached' | 'connected' | 'reconnecting' | 'offline';
		executionMode: AgentExecutionMode;
		models: readonly AgentModel[];
		/** This conversation's own model, or null when it inherits the workspace default. */
		modelOverride: string | null;
		/** The workspace default, resolved on the server so it names a real model. */
		defaultModelId: string;
		visionModelOverride: string | null;
		defaultVisionModelId: string;
		onremovechip: (chip: ContextChip, automatic: boolean) => void;
		/** Promotes the highlighted passage to a pin, which stops it following the caret. */
		onpinselection: (chip: SelectionChip) => void;
		onpick: (chip: ResourceChip) => void;
		onhighlight: (index: number) => void;
		onremoveimage: (id: string) => void;
		onfiles: (files: readonly File[]) => void;
		onkeydown: (event: KeyboardEvent) => void;
		oninput: (event: Event) => void;
		onbeforeinput?: (event: InputEvent) => void;
		onpaste: (event: ClipboardEvent) => void;
		ontoggleexecutionmode: () => void;
		onmodelchange: (value: string | null) => void;
		onvisionmodelchange: (value: string | null) => void;
		onsend: () => void;
		onstop: () => void;
	} = $props();

	// A message going out lifts the arrow off while the stop square draws in. Keyed on starts the
	// user saw, so a page that loads mid-stream shows the stop square still.
	const sends = new Increases(() => (isStreaming ? 1 : 0));
</script>

{#snippet chipBadge(chip: ContextChip, automatic: boolean)}
	<!-- The live selection is the one chip that is still moving: it stands for whatever is
	     highlighted, and is let go once the caret lands somewhere else. The dashed, unfilled
	     badge says that; a pin, by contrast, stays where it was put. -->
	{@const live = automatic && chip.kind === 'selection'}
	{@const place = live ? undefined : chipPlace(chip)}
	<!-- A pinned passage spends part of its width on the word count, so the title would be
	     truncated past use inside a resource chip's budget. The extra room buys back the note
	     name, which is the half that says where the passage came from. -->
	<Badge
		variant={live ? 'outline' : 'secondary'}
		class="{chip.kind === 'selection' || place ? 'max-w-60' : 'max-w-44'} gap-1 pr-1 {live
			? 'border-dashed text-muted-foreground'
			: ''}"
	>
		{#if chip.kind === 'selection'}
			{#if live}
				<!-- The gesture the pin glyph invites, made real. Reaching for it and getting
				     nothing was the whole complaint: it looked like the control that keeps the
				     passage, so it is. -->
				<Tip text="Keep this passage in the message">
					{#snippet children({ props })}
						<Button
							{...props}
							type="button"
							variant="ghost"
							size="icon-xs"
							aria-label="Pin this passage to the message"
							onclick={() => onpinselection(chip)}
						>
							<Icon.Pin />
						</Button>
					{/snippet}
				</Tip>
			{:else}
				<Icon.Pin class="size-3 shrink-0" />
			{/if}
		{:else}
			{@const Glyph = resourceKinds[chip.kind].icon}
			<Glyph class="size-3 shrink-0" />
		{/if}
		<!-- Naming the note would be a worse label here: the highlight is not the note, and it
		     is about to be some other part of it. The title is on the hover card instead. -->
		<span class="truncate">{live ? 'Current selection' : chip.name}</span>
		{#if place}
			<!-- The project, as the @ menu named it: two widgets can share a name. -->
			<span class="min-w-0 truncate text-xs text-muted-foreground">{place}</span>
		{:else if chip.kind === 'folder'}
			<span class="shrink-0 text-xs text-muted-foreground">
				{chip.noteCount === 1 ? '1 note' : `${chip.noteCount} notes`}
			</span>
		{:else if chip.kind === 'selection'}
			<!-- The count goes where the folder's does, because it answers the same question:
			     the chip names a source, and this says how much of it came along. -->
			<span class="shrink-0 text-xs text-muted-foreground">
				{chip.wordCount === 1 ? '1 word' : `${chip.wordCount} words`}
			</span>
		{/if}
		<!-- A note chip and a passage chip from the same note read identically by name, so the
		     passage says what it is: "Remove Q3 planning" and "Remove the passage pinned from Q3
		     planning" are different things to undo. -->
		<Button
			type="button"
			variant="ghost"
			size="icon-xs"
			aria-label={live
				? 'Remove the current selection from context'
				: chip.kind === 'selection'
					? `Remove the passage pinned from ${chip.name} from context`
					: place
						? `Remove ${chip.name} (${place}) from context`
						: `Remove ${chip.name} from context`}
			onclick={() => onremovechip(chip, automatic)}
		>
			<Icon.Close />
		</Button>
	</Badge>
{/snippet}

<!--
	A pinned passage is the one chip whose name does not identify it: two excerpts of the same
	note carry the same title, and the title says nothing about which paragraph travelled. The
	card is where that is settled — the excerpt itself, clamped, so a long pin stays a chip.
-->
{#snippet selectionChipBadge(chip: SelectionChip, automatic: boolean)}
	<HoverCard.Root openDelay={120}>
		<HoverCard.Trigger>
			{#snippet child({ props })}
				<span {...props}>{@render chipBadge(chip, automatic)}</span>
			{/snippet}
		</HoverCard.Trigger>
		<HoverCard.Content class="w-72 gap-1" side="top" align="start">
			<p class="eyebrow">{automatic ? 'Selected in' : 'Pinned from'} {chip.name}</p>
			<p class="line-clamp-6 text-sm whitespace-pre-wrap text-muted-foreground">
				{chip.selection.text}
			</p>
		</HoverCard.Content>
	</HoverCard.Root>
{/snippet}

<!--
	The composer is one group: chips, attachments, field, and toolbar all describe the
	message about to be sent. Its internal ladder follows DESIGN_SYSTEM's spacing rule —
	8px between the parts that stand on their own (chips, thumbnails, the field) and 4px
	binding the toolbar to the field it acts on.
-->
<div class="flex flex-col gap-item">
	{#if autoChip || liveSelection || chips.length > 0}
		<div class="flex flex-wrap items-center gap-1" aria-label="Chat context">
			{#if autoChip}
				{@render chipBadge(autoChip, true)}
			{/if}
			<!-- Between the note it was highlighted in and the passages already pinned: it is
			     narrower than the note and less settled than the pins. -->
			{#if liveSelection}
				{@render selectionChipBadge(liveSelection, true)}
			{/if}
			{#each chips as chip (chip.kind + chip.id)}
				{#if chip.kind === 'selection'}
					{@render selectionChipBadge(chip, false)}
				{:else}
					{@render chipBadge(chip, false)}
				{/if}
			{/each}
		</div>
	{/if}

	<div class="relative flex flex-col gap-bind">
		{#if mentionCandidates.length > 0}
			<!-- chisel-ignore design-system:no-ad-hoc-shadow -- The mention listbox floats above the composer; shadow-md matches the sanctioned overlay elevation of the ui popovers it cannot reuse here. -->
			<div
				bind:this={mentionList}
				class="absolute bottom-full left-0 z-50 mb-1 max-h-72 w-72 scroll-py-1 overflow-x-hidden overflow-y-auto rounded-md border border-border bg-popover shadow-md"
				role="listbox"
				aria-label="Mention a note, folder, skill, widget, diagram, or file"
			>
				{#each mentionCandidates as candidate, index (candidate.kind + candidate.id)}
					<Button
						variant="ghost"
						type="button"
						role="option"
						aria-selected={index === highlighted}
						class="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm {index ===
						highlighted
							? 'bg-accent text-accent-foreground'
							: ''}"
						onpointerenter={() => onhighlight(index)}
						onclick={() => onpick(candidate)}
					>
						{@const kind = resourceKinds[candidate.kind]}
						<kind.icon class="size-3.5 shrink-0 text-muted-foreground" />
						<span class="min-w-0 truncate">{candidate.name}</span>
						<span class="ml-auto shrink-0 text-label text-muted-foreground"
							>{mentionPlace(candidate) ?? kind.label}</span
						>
					</Button>
				{/each}
			</div>
		{/if}
		<!--
			Outside the group on purpose. `InputGroupAddon` focuses the first `<input>` it
			finds inside the group when its blank space is clicked, and a hidden file input
			in the toolbar is exactly that element — clicking beside the paperclip would
			focus the file picker instead of the draft.
		-->
		<Input
			id="chat-composer-attach"
			type="file"
			accept="image/png,image/jpeg,image/webp"
			multiple
			class="sr-only"
			onchange={(event) => {
				const input = event.currentTarget;
				onfiles([...(input.files ?? [])]);
				input.value = '';
			}}
		/>
		<!--
			Field and toolbar are one control, not a box with a row under it: what the next
			turn will do — which model, whether it asks first, what it carries — is part of
			the message being written, and the group's single focus wash says so.
		-->
		<InputGroup.Root>
			{#if selectedImages.length}
				<InputGroup.Addon align="block-start" class="flex-wrap gap-2">
					{#each selectedImages as image (image.id)}
						<div class="relative">
							<ImageLightbox
								src={image.dataUrl}
								alt={image.name}
								class="size-16 rounded-md object-cover"
							/>
							<Button
								variant="secondary"
								size="icon-xs"
								class="absolute -right-1 -top-1"
								aria-label={`Remove ${image.name}`}
								onclick={() => onremoveimage(image.id)}
							>
								<Icon.Close />
							</Button>
						</div>
					{/each}
				</InputGroup.Addon>
			{/if}
			<!-- The base textarea is `field-sizing-content` with no ceiling, so a long draft
		     grows until it owns the panel. The cap turns it into an internal scroll; the
		     `@layer base` scrollbar rules already style it to match the ScrollArea panes. -->
			<InputGroup.Textarea
				id="chat-composer"
				bind:value={prompt}
				bind:ref={textareaRef}
				placeholder={connection === 'offline' ? 'Reconnect to send' : placeholder}
				rows={2}
				class="max-h-56 min-h-16 px-3 overflow-y-auto"
				{onkeydown}
				{oninput}
				{onbeforeinput}
				{onpaste}
				disabled={!agentAvailable}
			/>
			<!--
				One rule for this row: the model name is the only thing whose length varies, so
				it is the only thing allowed to give. Everything else holds its size. Without
				that, `buttonVariants` makes every control `shrink-0` and the row simply
				overflows — the send button ended up sitting on the box's right border.
			-->
			<InputGroup.Addon align="block-end" class="gap-2">
				<Tip text="Attach images">
					{#snippet children({ props })}
						<Label
							{...props}
							for="chat-composer-attach"
							class="tactile inline-flex size-8 shrink-0 items-center justify-center rounded-md"
							aria-label="Attach images"
						>
							<Icon.Attachment class="size-4" />
						</Label>
					{/snippet}
				</Tip>
				<Tip
					text={executionMode === 'auto_accept'
						? 'The agent applies changes without asking. Click to require approval.'
						: 'The agent asks before it changes anything. Click to auto-accept.'}
				>
					{#snippet children({ props })}
						<Button
							{...props}
							variant="ghost"
							size="xs"
							aria-pressed={executionMode === 'auto_accept'}
							class={executionMode === 'auto_accept'
								? 'bg-brand/10 text-brand dark:bg-brand/15'
								: 'text-muted-foreground group-has-[[data-slot=input-group-control]:focus-visible]/input-group:text-brand-muted-foreground'}
							onclick={ontoggleexecutionmode}
						>
							{#if executionMode === 'auto_accept'}
								<Icon.Diagram data-icon="inline-start" /> Auto-accept
							{:else}
								<Icon.Check data-icon="inline-start" /> Approval
							{/if}
						</Button>
					{/snippet}
				</Tip>
				<!--
					One `ml-auto`, on the group rather than on whichever member happens to be
					rendered. Three conditional members each claiming it is how the row jumped
					when a run started.
				-->
				<div class="ml-auto flex min-w-0 shrink items-center gap-2">
					<Badge
						variant="secondary"
						class={connection === 'offline' || (isStreaming && connection !== 'connected')
							? 'shrink-0'
							: 'hidden'}
						aria-live="polite"
					>
						{connection === 'offline'
							? isStreaming
								? 'Offline · run continues'
								: 'Offline'
							: 'Reconnecting'}
					</Badge>
					<!--
						A run in flight, in the toolbar's own quiet register. The stop button says
						the same thing, but it is a control the eye skips over; this is the part
						that reads as motion.
					-->
					{#if isStreaming && connection === 'connected'}
						<Icon.Loader
							class="size-4 animate-spin text-muted-foreground group-has-[[data-slot=input-group-control]:focus-visible]/input-group:text-brand-muted-foreground"
							aria-hidden="true"
						/>
					{/if}
					<ModelInlinePicker
						owner="chat"
						{models}
						value={modelOverride}
						{defaultModelId}
						vision={{
							value: visionModelOverride,
							defaultModelId: defaultVisionModelId,
							onchange: onvisionmodelchange
						}}
						disabled={!agentAvailable}
						onchange={onmodelchange}
					/>
					<Button
						size="icon-sm"
						aria-label={isStreaming ? 'Stop generation' : 'Send message'}
						onclick={isStreaming ? onstop : onsend}
						disabled={!agentAvailable ||
							connection === 'offline' ||
							(!isStreaming && prompt.trim() === '' && !selectedImages.length)}
					>
						<span class="grid *:col-start-1 *:row-start-1">
							{#if isStreaming}
								<Icon.Stop class={sends.count > 0 ? 'ft-draw' : undefined} />
							{:else}
								<Icon.Send class={['size-4', sends.count > 0 && 'ft-draw']} />
							{/if}
							{#key sends.count}{#if sends.count > 0}<Icon.Send
										class="ft-launch pointer-events-none size-4"
									/>{/if}{/key}
						</span>
					</Button>
				</div>
			</InputGroup.Addon>
		</InputGroup.Root>
	</div>
</div>
