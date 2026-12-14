import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { drawioProtocolFixtureCommands } from './src/lib/testing/diagrams/drawio-protocol-fixture';

const lib = fileURLToPath(new URL('./src/lib', import.meta.url));
/**
 * Pre-bundled for the browser projects. Harper reaches Vite only through a
 * dynamic import and Floating UI only through a component, so neither is in the
 * dependency scan; discovered mid-run, they are optimized on the spot and the
 * page reloads under whichever test triggered it.
 *
 * Named rather than written inline because the topology audit checks that every
 * `include:` array in this file matches real spec files, and these are packages.
 */
const browserPrebundled = [
	'dexie-export-import',
	'harper.js',
	'harper.js/binary',
	'@floating-ui/dom',
	'@lucide/svelte/icons/chevron-right',
	'@lucide/svelte/icons/cloud-off',
	'@lucide/svelte/icons/cloud-upload',
	'@lucide/svelte/icons/refresh-cw'
];
const common = {
	expect: { requireAssertions: true },
	pool: 'forks' as const
};
const svelteCompiler = {
	runes: ({ filename }: { filename: string }) =>
		filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
	experimental: { async: true }
};
const componentSvelteKit = async () =>
	(
		await sveltekit({
			compilerOptions: svelteCompiler,
			outDir: '.svelte-kit-browser',
			files: {
				hooks: { server: 'src/lib/testing/browser-no-hooks' },
				routes: 'src/lib/testing/browser-no-routes'
			},
			experimental: { remoteFunctions: true, handleRenderingErrors: true }
		})
	).map((plugin) =>
		plugin.name === 'vite-plugin-sveltekit-compile'
			? { ...plugin, configureServer: undefined, configurePreviewServer: undefined }
			: plugin
	);

export default defineConfig({
	resolve: {
		alias: {
			$lib: lib
		}
	},
	test: {
		// A local report (`pnpm test:coverage`), not a gate: it locates public behaviour without a
		// test. The application layers only; fakes, fixtures and specs are not code under test.
		coverage: {
			provider: 'v8',
			include: [
				'src/lib/server/services/**/*.ts',
				'src/lib/server/controllers/**/*.ts',
				'src/lib/services/**/*.ts',
				'src/lib/controllers/**/*.ts'
			],
			exclude: ['**/*.spec.ts', '**/*.d.ts'],
			reporter: ['text-summary', 'json-summary', 'html'],
			reportsDirectory: 'artifacts/coverage'
		},
		projects: [
			{
				plugins: [
					sveltekit({
						compilerOptions: svelteCompiler,
						experimental: { remoteFunctions: true, handleRenderingErrors: true }
					})
				],
				resolve: { alias: { $lib: lib } },
				test: {
					...common,
					name: 'node-fast',
					environment: 'node',
					include: [
						'src/**/*.{test,spec}.{js,ts}',
						'scripts/**/*.spec.ts',
						// The corpus conformance specs. In the default gate deliberately:
						// they are the only tests whose inputs came from a producer rather
						// than from an author of the schema they check.
						'tests/unit/*.spec.ts'
					],
					exclude: [
						'src/**/*.svelte.{test,spec}.{js,ts}',
						'src/**/*.isolated.spec.{js,ts}',
						'src/**/*.contract.spec.ts'
					],
					isolate: false,
					// One fork, one retained module graph: the shared server/agent/editor
					// closure is ~1GB across ~250 files, so a second fork would duplicate
					// it (measured ~1.17GB peak total at maxWorkers: 1). Bump only on a
					// machine with >=32GB RAM; the memory cuts belong in the specs and
					// graph, not in more workers.
					maxWorkers: 1,
					sequence: { groupOrder: 0 }
				}
			},
			{
				// Tailwind turns utility classes into real layout, which specs that
				// import `layout.css` rely on (the drop targets of the project tree are
				// positioned entirely by utilities).
				plugins: [tailwindcss(), componentSvelteKit()],
				optimizeDeps: { include: browserPrebundled },
				test: {
					...common,
					name: 'browser-focused',
					browser: {
						enabled: true,
						provider: playwright(),
						commands: drawioProtocolFixtureCommands,
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: [
						// Feeds real editor JSON through `parseProseMirrorDocument` and asserts
						// `attrs: { textAlign: null }`. It would have caught the strict-schema
						// outage on the day it landed; it sat in `browser-full`, which the
						// default gate does not run, so nobody saw it fail until users did.
						// Mounts the real editor on a real stored document held in `$state` —
						// the path a route takes, which nothing covered while opening a note
						// was broken twice over.
						'src/lib/components/notes/open-note.svelte.spec.ts',
						'src/lib/components/projects/project-tree-startup.svelte.spec.ts',
						// Drives real svelte-dnd-action drags against the zone geometry of the tree;
						// dropping into folders broke silently when that geometry drifted.
						'src/lib/components/projects/project-tree-drop.svelte.spec.ts',
						// Measured geometry: the room under the sidebar's last row once it scrolls.
						'src/lib/components/shell/navigation/app-sidebar.svelte.spec.ts',
						'src/lib/controllers/notes/selection-submissions.svelte.spec.ts',
						'src/lib/controllers/notes/diagram-submissions.svelte.spec.ts',
						'src/lib/client/notes/action-run-storage.svelte.spec.ts',
						// Feeds real editor JSON through `parseProseMirrorDocument` and asserts
						// `attrs: { textAlign: null }`. It would have caught the strict-schema
						// outage on the day it landed; it sat in `browser-full`, which the
						// default gate does not run, so nobody saw it fail until users did.
						'src/lib/components/notes/note-editor.svelte.spec.ts',
						'src/lib/components/widgets/widget-view.svelte.spec.ts',
						'src/lib/components/widgets/elements/widget-table.svelte.spec.ts',
						// Widget layout is measured geometry: the frame and its band, the body's rhythm,
						// a label past its pill, a note's rules inside a widget, a table wider than its
						// widget. Only a real browser lays these out.
						'src/lib/components/widgets/widget-in-note.svelte.spec.ts',
						'src/lib/components/widgets/widget-frame.svelte.spec.ts',
						'src/lib/components/widgets/widget-body.svelte.spec.ts',
						'src/lib/components/widgets/elements/widget-select.svelte.spec.ts',
						'src/lib/components/widgets/elements/widget-data-table.svelte.spec.ts',
						'src/lib/components/widgets/elements/widget-gaps.svelte.spec.ts',
						'src/lib/components/widgets/elements/widget-fields.svelte.spec.ts',
						// A field under 16px on a phone makes iOS Safari zoom the page on focus.
						'src/lib/components/diagrams/mermaid-node.svelte.spec.ts',
						'src/lib/components/widgets/widget-json-editor.svelte.spec.ts',
						// The gallery, the widget page and the chooser: measured tiles, focus and the
						// trashed state only hold in a real browser.
						'src/lib/components/widgets/library/widget-gallery.svelte.spec.ts',
						'src/lib/components/widgets/widget-pane.svelte.spec.ts',
						'src/lib/components/widgets/follow-sync.svelte.spec.ts',
						'src/lib/components/widgets/widget-chooser.svelte.spec.ts',
						'src/lib/components/ui/ref-contracts.svelte.spec.ts',
						// Whether a tooltip opens depends on how focus arrived, which only a browser tracks.
						'src/lib/components/ui/tooltip/tooltip-tip.svelte.spec.ts',
						// The icon motion contract lives in layout.css; only a real browser resolves it.
						'src/lib/components/icons/icons.svelte.spec.ts',
						'src/lib/components/shared/empty-state.svelte.spec.ts',
						'src/lib/components/edra/commands/InlineSuggestion.svelte.spec.ts',
						'src/lib/components/diagrams/drawio-embed.svelte.spec.ts',
						'src/lib/components/notes/export/export-slider.svelte.spec.ts',
						'src/lib/components/notes/note-conflict-dialog.svelte.spec.ts',
						'src/lib/components/notes/note-sync-status.svelte.spec.ts',
						'src/lib/components/edra/section-numbering.svelte.spec.ts',
						// The draw.io card in a real editor: which diagram each embed shows, in each state.
						'src/lib/components/notes/drawio-embed-card.svelte.spec.ts',
						'src/lib/components/shared/safe-svg-preview.svelte.spec.ts',
						'src/lib/components/shared/workspace-write-review.svelte.spec.ts',
						'src/lib/components/shared/workspace-record-preview.svelte.spec.ts',
						'src/lib/components/layout/error-boundary.svelte.spec.ts',
						'src/lib/client/repositories/workspace/database.svelte.spec.ts',
						'src/lib/client/clipboard/transfer.svelte.spec.ts',
						'src/lib/client/markdown/rendering.svelte.spec.ts',
						'src/lib/controllers/diagrams/mermaid.svelte.spec.ts',
						'src/lib/components/edra/commands/cut-editor.svelte.spec.ts',
						'src/lib/components/edra/commands/table-editing.svelte.spec.ts',
						'src/lib/client/repositories/workspace/replica.svelte.spec.ts',
						'src/lib/controllers/workspace/resources.svelte.spec.ts',
						'src/lib/controllers/workspace/durable-outbox.svelte.spec.ts',
						'src/lib/controllers/search/global-search.svelte.spec.ts',
						'src/lib/components/search/global-search-panel.svelte.spec.ts',
						'src/lib/components/settings/trust-policy-control.svelte.spec.ts',
						'src/lib/controllers/agent/chat-replay.svelte.spec.ts',
						'src/lib/controllers/agent/chat-mention-context.svelte.spec.ts',
						'src/lib/components/chat/workspace/mention-input.svelte.spec.ts',
						'src/lib/components/chat/actions/tool-approval-card.svelte.spec.ts',
						// A note's draw.io diagrams in an approval, drawn where they sit in the note.
						'src/lib/components/chat/actions/tool-approval-note-diagrams.svelte.spec.ts',
						// A widget approval is measured: Approve beside the name, the widget behind a disclosure.
						'src/lib/components/chat/actions/widget-approval.svelte.spec.ts',
						// Removing a widget embed is reported and can be undone, in a real editor.
						'src/lib/components/edra/commands/widget-removals.svelte.spec.ts',
						// What an embed shows when its widget is in the trash, missing or offline.
						'src/lib/components/widgets/widget-placeholder.svelte.spec.ts',
						'src/lib/components/widgets/widget-removal-toast.svelte.spec.ts',
						'src/lib/client/workbench/indexeddb-layout.svelte.spec.ts',
						'src/lib/components/edra/commands/proofread-menu.svelte.spec.ts',
						'src/lib/components/notes/proofread-menu.svelte.spec.ts'
					],
					isolate: true,
					maxWorkers: 1,
					sequence: { groupOrder: 2 }
				}
			},
			{
				// Same real layout as `browser-focused`, which runs a subset of these specs.
				plugins: [tailwindcss(), componentSvelteKit()],
				optimizeDeps: { include: browserPrebundled },
				test: {
					...common,
					name: 'browser-full',
					browser: {
						enabled: true,
						provider: playwright(),
						commands: drawioProtocolFixtureCommands,
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**'],
					isolate: true,
					maxWorkers: 1
				}
			},
			{
				resolve: { alias: { $lib: lib } },
				test: {
					...common,
					name: 'contracts',
					environment: 'node',
					include: ['tests/integration/**/*.contract.spec.ts'],
					setupFiles: ['./tests/integration/database-setup.ts'],
					globalSetup: ['./src/lib/server/db/contract-global-setup.ts'],
					// These contracts share a large repository and schema graph. Keep files
					// serial, but reuse that graph; an isolated verification lane runs on pushes.
					isolate: false,
					fileParallelism: false,
					maxWorkers: 1
				}
			},
			{
				resolve: { alias: { $lib: lib } },
				test: {
					...common,
					name: 'evals',
					environment: 'node',
					include: ['src/evals/**/*.eval.ts'],
					fileParallelism: false,
					maxWorkers: 1,
					// A recorded full gate produced valid late results at 199s and 322s.
					// Keep the harness alive long enough to observe the production client's
					// retry outcome; judge requests are separately bounded and retried.
					testTimeout: 420_000,
					hookTimeout: 180_000,
					retry: 0
				}
			}
		]
	}
});
