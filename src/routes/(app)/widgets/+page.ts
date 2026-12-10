import { workspaceViews } from '$lib/factories/workspace/session';
import { workspacePresentation } from '$lib/factories/workspace/presentation';
import { prepareRoute, requireRouteResource, routeResourceId } from '$lib/client/sync/route-access';
import { workbench } from '$lib/stores/workbench/workbench.svelte';
import { error, redirect } from '@sveltejs/kit';
import { projectRecordSchema } from '$lib/models/workspace-records';
import type { ProjectId } from '$lib/models/projects';
import type { PageLoad } from './$types';

/**
 * The gallery always shows one project. `/widgets` on its own, the palette's and the overview's
 * way in, opens the project being worked in, else the one whose widget changed last, else the
 * inbox, so the page never asks someone to pick before it shows anything.
 */
const frontDoorProject = (): ProjectId | undefined => {
	const active = workbench.activeProjectId;
	if (active && workspaceViews.project(active)) return active;
	return (
		workspaceViews.widgetEntries()[0]?.widget.projectId ??
		workspaceViews.projects.find((project) => project.role === 'inbox')?.id ??
		workspaceViews.projects[0]?.id
	);
};

export const load: PageLoad = async ({ parent, url }) => {
	const { session } = await parent();
	const selection = url.searchParams.get('projectId');
	const query = url.searchParams.get('q')?.trim() ?? '';
	if (!selection) {
		// Answered inside the route's readiness, so an offline device or a workspace still
		// downloading waits on the outlet's loading line instead of SvelteKit's error page.
		const routeReady = prepareRoute(async () => {
			await session.resources.requireCollections();
			const projectId = frontDoorProject();
			if (!projectId) error(404, 'This workspace has no project yet.');
			const params = new URLSearchParams({ projectId });
			if (query) params.set('q', query);
			redirect(303, `/widgets?${params}`);
		});
		return { routeReady, gallery: null };
	}
	const projectId = routeResourceId(projectRecordSchema.shape.id, selection);
	const routeReady = prepareRoute(async () => {
		const opened = await session.resources.open({ type: 'projects', id: [projectId] });
		requireRouteResource(workspacePresentation, opened, session.resources.online, 'project');
		await session.resources.requireCollections();
	});
	return { routeReady, gallery: { projectId, query } };
};
