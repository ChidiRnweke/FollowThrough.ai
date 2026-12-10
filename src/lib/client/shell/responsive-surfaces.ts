import { goto } from '$app/navigation';
import type { ConversationId } from '$lib/models/agent';
import type { TodoView } from '$lib/models/todos';
import { chatRegistry } from '$lib/stores/agent/registries/chat-registry.svelte';
import { stageChatHandoff, type ChatHandoff } from '$lib/stores/agent/chat-handoff';
import { rightPanel, type PanelSurface } from '$lib/stores/shell/right-panel.svelte';

/** Whether the right panel is docked beside the content now, as the app shell decided it. */
const panelDocked = (): boolean => rightPanel.surface === 'docked';

export function openTodoSurface(view: TodoView, returnTo: string): void {
	if (panelDocked()) {
		rightPanel.openTodo(view.todo.id);
		return;
	}
	void goto(`/todos/${view.todo.id}?returnTo=${encodeURIComponent(returnTo)}`);
}

/** Shows one existing chat: in the docked panel when it fits, as its own page when it does not. */
export function openConversationSurface(conversationId: ConversationId): void {
	if (panelDocked()) {
		rightPanel.openConversation(conversationId);
		return;
	}
	void goto(`/chats/${conversationId}`);
}

export function openChatSurface(trigger?: HTMLElement): void {
	rightPanel.openChat(trigger);
}

export interface AskAgentDependencies {
	readonly surface: () => PanelSurface;
	readonly openChat: (trigger?: HTMLElement) => void;
	readonly stage: (request: ChatHandoff) => void;
	readonly handoff: (request: ChatHandoff) => void;
	readonly navigate: (href: string) => void;
}

export const createAskAgent =
	(dependencies: AskAgentDependencies) =>
	(request: ChatHandoff, trigger?: HTMLElement): void => {
		const surface = dependencies.surface();
		if (surface === 'docked') {
			dependencies.openChat(trigger);
			dependencies.stage(request);
			return;
		}
		// The sheet's chat mounts as it opens and takes the prompt from the handoff then.
		dependencies.handoff(request);
		if (surface === 'sheet') dependencies.openChat(trigger);
		else dependencies.navigate('/chats/new');
	};

/**
 * Open the chat with a prompt already written, from anywhere in the app.
 *
 * This is the one path for every invocation point, so they all behave the same:
 * the prompt is *prefilled, never sent*. It also lands in the current conversation
 * rather than clearing it — starting fresh stays the panel's `+` button's job.
 *
 * The branches differ only in where the panel is about to exist. Docked, it is
 * mounted already, so the prompt goes through the store. As a sheet or a page it
 * mounts afterwards, so the prompt rides sessionStorage until it does. The app
 * shell decides which (`rightPanel.surface`) from the room the content needs;
 * a widget that the panel does not fit beside opens the sheet, so the widget
 * is still there when the chat closes, and other screens open the page.
 */
export const askAgent = createAskAgent({
	surface: () => rightPanel.surface,
	openChat: (trigger) => rightPanel.openChat(trigger),
	// `peek`, not `for`: staging a prompt reads the panel's session, it does not
	// take a reference to it. The panel's own hold is what keeps it alive.
	stage: (request) => chatRegistry.peek(rightPanel.chatSessionKey)?.stage(request),
	handoff: stageChatHandoff,
	navigate: (href) => void goto(href)
});
