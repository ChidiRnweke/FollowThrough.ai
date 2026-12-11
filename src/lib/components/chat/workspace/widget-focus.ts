import type { ContextResourceRef } from '$lib/models/agent';
import type { Widget } from '$lib/models/widgets';
import { workspaceViews } from '$lib/factories/workspace/session';

/**
 * The widget the chat works on while a widget's tab is in focus, as "Change with agent" opens
 * it: the panel is then about changing that widget, so its heading names it and its composer
 * asks for the change, instead of offering the general starters. A trashed widget cannot be
 * changed, so it is not one.
 */
export const widgetInFocus = (
	openResource: Extract<ContextResourceRef, { kind: 'widget' | 'diagram' }> | undefined
): Widget | undefined => {
	if (openResource?.kind !== 'widget') return undefined;
	const widget = workspaceViews.widget(openResource.id);
	return widget && !widget.archivedAt ? widget : undefined;
};
