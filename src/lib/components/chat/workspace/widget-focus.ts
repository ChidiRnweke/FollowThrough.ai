import type { ContextResourceRef } from '$lib/models/agent';
import type { ContextChip } from '$lib/models/chat';
import type { ChatHandoff } from '$lib/stores/agent/chat-handoff';

/** What a chat holds that says which widget it is about, if any. */
export interface ChatFocus {
	/** Whether "Change with agent" opened the chat; see `openedToChange`. */
	readonly opened: boolean;
	/** The chips pinned to the chat, by the person or by the invocation that opened it. */
	readonly chips: readonly ContextChip[];
	/** The key of the open item's chip the person took away, if they did. */
	readonly dismissed: string | undefined;
	/** The widget or diagram whose tab is in focus. */
	readonly openResource: Extract<ContextResourceRef, { kind: 'widget' | 'diagram' }> | undefined;
}

/**
 * The widget the chat is about changing, from the chip in effect: the one "Change with agent"
 * pinned, else the open widget while its chip still travels along. A widget the person only
 * mentioned is context, not a change request. Taking the chip away takes the framing with it,
 * so the panel never asks for a change to a widget the message no longer names. A widget the
 * workspace no longer holds (deleted, trashed) is not one; `titleOf` answers for the live ones.
 */
export const widgetBeingChanged = (
	focus: ChatFocus,
	keyOf: (chip: Pick<ContextChip, 'kind' | 'id'>) => string,
	titleOf: (id: string) => string | undefined
): { readonly id: string; readonly title: string } | undefined => {
	const pinned = focus.opened ? focus.chips.find((chip) => chip.kind === 'widget') : undefined;
	const open =
		focus.openResource?.kind === 'widget' && focus.dismissed !== keyOf(focus.openResource)
			? focus.openResource
			: undefined;
	const id = pinned?.id ?? open?.id;
	if (id === undefined) return undefined;
	const title = titleOf(id);
	return title === undefined ? undefined : { id, title };
};

/**
 * Whether the chat was opened by "Change with agent": the invocation handed it the widget. Only
 * such a chat drops the general starters, the counts and the history; a chat opened any other
 * way keeps them, whichever tab is in focus.
 */
export const openedToChange = (handoff: ChatHandoff | undefined): boolean =>
	handoff?.chips?.some((chip) => chip.kind === 'widget') ?? false;

/**
 * The composer's text once a chip is taken away. The sentence an invocation wrote for its chip
 * ("Change this widget so that") means nothing without the chip, so while it stands as written
 * it goes with the chip. Text the person typed or changed stays as it is.
 */
export const promptWithoutChip = (
	remaining: string,
	chip: Pick<ContextChip, 'kind' | 'id'>,
	handoff: ChatHandoff,
	keyOf: (chip: Pick<ContextChip, 'kind' | 'id'>) => string
): string =>
	handoff.chips?.some((pinned) => keyOf(pinned) === keyOf(chip)) &&
	remaining.trim() === handoff.prompt.trim()
		? ''
		: remaining;
