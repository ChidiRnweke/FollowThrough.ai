import { WidgetSourceService } from '$lib/services/widgets/sources';
import { WidgetSearchService } from '$lib/services/widgets/search-text';
import { SchedulePresentationService } from '$lib/services/schedules/presentation';
import { ScheduleRules } from '$lib/services/schedules/rules';
import { SkillPortabilityService } from '$lib/services/skills/manifest';
import { BacklinkPresentationService } from '$lib/services/relationships/presentation';
import { ReferencePresentationService } from '$lib/services/references/presentation';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { ProvenancePresentationService } from '$lib/services/provenance/presentation';
import { TodayPresentationService } from '$lib/services/workspace/today';
import { TodoPresentationService } from '$lib/services/todos/presentation';
import { NoteSectionNumberingService } from '$lib/services/notes/section-numbering';
import { NotePresentationService } from '$lib/services/notes/presentation';
import { ProjectTreePresentationService } from '$lib/services/projects/presentation';
import { SuggestionPresentationService } from '$lib/services/suggestions/presentation';
import { MemoryPresentationService } from '$lib/services/memory/presentation';
import { NoteEmbedService } from '$lib/services/notes/embeds';
import { DrawioEmbedRuleService } from '$lib/services/diagrams/embeds';
import { WorkspaceViews, type WorkspaceViewsController } from '$lib/controllers/workspace/views';
import type { WorkspaceRecord } from '$lib/models/workspace-records';
import { WorkspaceProjectionStore } from '$lib/stores/workspace/projection.svelte';
import { WorkspaceSessionStore } from '$lib/stores/workspace/session.svelte';
/** Views over the projection the workspace replicates into, for its signed-in session. */
export const workspaceViewsOver = (
	projection: WorkspaceProjectionStore,
	session: WorkspaceSessionStore
): WorkspaceViewsController =>
	new WorkspaceViews(
		new BacklinkPresentationService(),
		new ReferencePresentationService(),
		new WorkspaceCommandRulesService(),
		new ProvenancePresentationService(),
		new TodayPresentationService(),
		new TodoPresentationService(),
		projection,
		new SuggestionPresentationService(),
		new MemoryPresentationService(),
		new ProjectTreePresentationService(),
		new NotePresentationService(),
		new NoteSectionNumberingService(),
		session,
		new SkillPortabilityService(),
		new WidgetSourceService(),
		new SchedulePresentationService(),
		new ScheduleRules(),
		new NoteEmbedService(),
		new DrawioEmbedRuleService(),
		new WidgetSearchService()
	);

/** Views over a fixed set of records, as a server parity check or a scenario supplies them. */
export const createWorkspaceViews = (
	records: ReadonlyMap<string, WorkspaceRecord>
): WorkspaceViewsController =>
	workspaceViewsOver(new WorkspaceProjectionStore(records), new WorkspaceSessionStore());
