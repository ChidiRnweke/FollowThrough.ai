import { describe, expect, it } from 'vitest';
import type { ChatHandoff } from '$lib/stores/agent/chat-handoff';
import { createAskAgent, type AskAgentDependencies } from './responsive-surfaces';
import type { PanelSurface } from '$lib/stores/shell/right-panel.svelte';

class FakeAskAgentSurface implements AskAgentDependencies {
	chat: PanelSurface = 'docked';
	opened = false;
	staged?: ChatHandoff;
	carried?: ChatHandoff;
	href?: string;

	readonly surface = () => this.chat;
	readonly openChat = () => {
		this.opened = true;
	};
	readonly stage = (request: ChatHandoff) => {
		this.staged = request;
	};
	readonly handoff = (request: ChatHandoff) => {
		this.carried = request;
	};
	readonly navigate = (href: string) => {
		this.href = href;
	};
}

const request = { prompt: 'Connect these notes' };

describe('agent invocation surface', () => {
	it('opens chat beside content when the docked panel fits', () => {
		const surface = new FakeAskAgentSurface();
		createAskAgent(surface)(request);
		expect({ opened: surface.opened, staged: surface.staged }).toEqual({
			opened: true,
			staged: request
		});
	});

	it('carries the prompt when chat needs a full-page navigation', () => {
		const surface = new FakeAskAgentSurface();
		surface.chat = 'page';
		createAskAgent(surface)(request);
		expect({ carried: surface.carried, href: surface.href }).toEqual({
			carried: request,
			href: '/chats/new'
		});
	});

	it('opens the chat as a sheet over a widget, keeping the page under it', () => {
		const surface = new FakeAskAgentSurface();
		surface.chat = 'sheet';
		createAskAgent(surface)(request);
		expect({ opened: surface.opened, carried: surface.carried, href: surface.href }).toEqual({
			opened: true,
			carried: request,
			href: undefined
		});
	});

	it('preserves selection context for the eventual send', () => {
		const surface = new FakeAskAgentSurface();
		const selection = { noteId: 'note-1', text: 'a promise', from: 0, to: 9 };
		createAskAgent(surface)({ ...request, selection } as ChatHandoff);
		expect(surface.staged?.selection).toEqual(selection);
	});
});
