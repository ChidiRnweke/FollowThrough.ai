<script lang="ts">
	import * as Sidebar from '$lib/components/ui/sidebar';
	import type { ShellContext } from '$lib/models/workspace-views';
	import AppSidebar from './app-sidebar.svelte';

	let { shell }: { shell: ShellContext } = $props();
</script>

<Sidebar.Provider>
	<AppSidebar {shell} scheduled={{ waiting: [], finished: [], working: 0 }} activePath="/today" />
</Sidebar.Provider>
