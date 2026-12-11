<script lang="ts">
	import * as Sidebar from '$lib/components/ui/sidebar';
	import { SIDEBAR_WIDTH_DEFAULT_PX } from '$lib/models/workspace';
	import type { ShellContext } from '$lib/models/workspace-views';
	import AppSidebar from './app-sidebar.svelte';

	let { shell, width = SIDEBAR_WIDTH_DEFAULT_PX }: { shell: ShellContext; width?: number } =
		$props();
</script>

<Sidebar.Provider {width}>
	<!-- On a phone the sidebar is a sheet, opened from the header as the app shell does. -->
	<Sidebar.Trigger />
	<AppSidebar {shell} scheduled={{ waiting: [], finished: [], working: 0 }} activePath="/today" />
</Sidebar.Provider>
