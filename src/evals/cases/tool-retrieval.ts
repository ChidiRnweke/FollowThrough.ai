import { AgentToolCatalogService } from '$lib/services/agent/tool-catalog';
const toolCatalogRules = new AgentToolCatalogService();
import { randomUUID } from 'node:crypto';
import * as px from '@arizeai/phoenix-client/vitest';
import { expect } from 'vitest';
import type { ActorContext, UserId } from '$lib/models/identity';
import { type ToolName } from '$lib/models/agent/tool-catalog';
import { rankToolsForGoal } from '../lab/tool-catalog';
import { ARCHETYPES, type EvalCase } from './types';

/**
 * No workspace is seeded: the catalog is built from static tool definitions and
 * ranked by embedding the descriptions, so nothing here reads user data. Seeding
 * per case would add a second of database work each to prove nothing.
 */
const catalogActor = (): ActorContext => ({ userId: randomUUID() as UserId });

/**
 * Coverage over the whole long-tail catalog, one goal per capability.
 *
 * `search_tools` is the only way the agent reaches a non-first-class tool, so if
 * the catalog cannot surface a tool for a plainly-worded goal, no amount of
 * model quality recovers it — the capability is simply unreachable. That failure
 * is invisible at the agent level, where it looks like the model "chose not to"
 * do something.
 *
 * These are deterministic and cheap: no agent turn, and embeddings replay from
 * the cache. Top-5 rather than top-1 because the agent is shown several
 * candidates with their schemas and picks among them, so rank 3 of 5 is a
 * success, not a near-miss.
 */

interface RetrievalGoal {
	readonly id: string;
	readonly goal: string;
	/**
	 * A catalog name, so a goal expecting a tool this application does not have
	 * fails to compile. It used to be `string`, and such a case would have run
	 * against the retriever and reported a retrieval miss for a tool that was
	 * never there to retrieve.
	 */
	readonly expected: ToolName;
}

export const TOOL_RETRIEVAL_GOALS: readonly RetrievalGoal[] = [
	// Projects and structure
	{
		id: 'projects-create',
		goal: 'start a new project to organise this work',
		expected: 'create_project'
	},
	{
		id: 'projects-rename',
		goal: 'change the name of one of my projects',
		expected: 'rename_project'
	},
	{
		id: 'projects-archive',
		goal: 'get rid of a project I no longer use',
		expected: 'archive_project'
	},
	{
		id: 'projects-folder',
		goal: 'group these notes into a folder inside the project',
		expected: 'create_folder'
	},
	{
		id: 'projects-move',
		goal: 'move this note somewhere else in the tree',
		expected: 'move_project_entry'
	},
	{ id: 'projects-list', goal: 'what projects do I have', expected: 'list_projects' },
	{
		id: 'projects-get',
		goal: 'show me everything inside one particular project',
		expected: 'get_project'
	},

	// Notes
	{ id: 'notes-create', goal: 'start a new note to write this down', expected: 'create_note' },
	{
		id: 'notes-create-with-body',
		goal: 'write up this design as a new document with all of its content',
		expected: 'create_note'
	},
	{ id: 'notes-save', goal: 'rewrite this whole note from scratch', expected: 'save_note' },
	{
		id: 'notes-edit-sentence',
		goal: 'change one sentence in this note and leave the rest alone',
		expected: 'edit_note'
	},
	{
		id: 'notes-edit-typo',
		goal: 'fix the typo in the second paragraph of my note',
		expected: 'edit_note'
	},
	{ id: 'notes-rename', goal: 'give this note a better title', expected: 'rename_note' },
	{ id: 'notes-archive', goal: 'remove a note I do not need any more', expected: 'archive_note' },
	{ id: 'notes-restore', goal: 'restore a note I moved to the trash', expected: 'restore_note' },
	{
		id: 'notes-trash-list',
		goal: 'show me the notes currently in the trash',
		expected: 'list_trashed_notes'
	},
	{
		id: 'notes-delete-forever',
		goal: 'permanently delete one note that is already in the trash',
		expected: 'delete_note_forever'
	},
	{
		id: 'notes-empty-trash',
		goal: 'permanently empty the note trash',
		expected: 'empty_note_trash'
	},
	{
		id: 'notes-publish',
		goal: 'publish this note as a versioned snapshot',
		expected: 'publish_note'
	},
	{
		id: 'notes-versions-list',
		goal: 'show me the published version history of this note',
		expected: 'list_note_versions'
	},
	{
		id: 'notes-versions-diff',
		goal: 'show what changed between two published versions of this note',
		expected: 'diff_note_versions'
	},
	{
		id: 'notes-version-restore',
		goal: 'roll this note back to an earlier published version',
		expected: 'restore_note_version'
	},
	{
		id: 'notes-discard',
		goal: 'throw away my unpublished edits and go back',
		expected: 'discard_note_draft'
	},

	// Todos
	{ id: 'todos-create', goal: 'remind me to do this task', expected: 'create_todo' },
	{
		id: 'todos-create-bulk',
		goal: 'add these five tasks to my list in one go',
		expected: 'create_todos'
	},
	{ id: 'todos-update', goal: 'mark that task as done', expected: 'update_todo' },
	{
		id: 'todos-extract',
		goal: 'find the commitments hidden in this paragraph',
		expected: 'extract_promises'
	},

	// Knowledge graph
	{ id: 'relate', goal: 'what other notes connect to this passage', expected: 'relate_selection' },
	{
		id: 'references',
		goal: 'find sources on the web backing up this claim',
		expected: 'find_references'
	},

	// Diagrams
	{
		id: 'relate-selection-implicit-review',
		goal: 'this highlighted decision feels connected to something I wrote elsewhere; surface the relationship for review',
		expected: 'relate_selection'
	},
	{
		id: 'diagram-revise',
		goal: 'change the arrows in the existing diagram',
		expected: 'revise_mermaid_diagram'
	},
	{
		id: 'diagram-promote',
		goal: 'turn this mermaid chart into an editable draw.io file',
		expected: 'promote_diagram'
	},
	{
		id: 'diagram-promote-implicit',
		goal: 'I need to move the boxes around myself after you finish the chart you already made',
		expected: 'promote_diagram'
	},
	{
		id: 'diagram-canvas-read',
		goal: 'read the source of the diagram currently shown on the canvas',
		expected: 'read_canvas_diagram'
	},
	{
		id: 'diagram-icons-search',
		goal: 'find a Kubernetes logo icon to use in a diagram shape',
		expected: 'search_icons'
	},
	{
		id: 'diagram-project-read',
		goal: 'inspect an existing saved diagram in this project',
		expected: 'read_project_diagram'
	},

	// Widgets
	{
		id: 'widget-catalog',
		goal: 'see which components a widget layout can use before building one',
		expected: 'read_widget_catalog'
	},
	{
		id: 'widget-create',
		goal: 'make a progress tracker widget for this project',
		expected: 'create_widget'
	},
	{
		id: 'widget-list',
		goal: 'find the relocation checklist widget in this project',
		expected: 'list_widgets'
	},
	{
		id: 'widget-read',
		goal: 'look at the checklist widget embedded in this note before changing it',
		expected: 'read_widget'
	},
	{
		id: 'widget-data-edit',
		goal: 'tick off the second item in the launch checklist widget',
		expected: 'edit_widget_data'
	},
	{
		id: 'widget-layout-edit',
		goal: 'add a progress bar element to the top of the tracker widget',
		expected: 'edit_widget_layout'
	},
	// The same capabilities as a person asks for them: the thing, not the word "widget".
	{
		id: 'widget-create-implicit-calculator',
		goal: 'an interactive savings calculator in this note',
		expected: 'create_widget'
	},
	{
		id: 'widget-create-implicit-budget',
		goal: 'track monthly expenses against a budget with a chart',
		expected: 'create_widget'
	},
	{
		id: 'widget-create-implicit-dashboard',
		goal: 'a dashboard of the open and overdue todos in this project',
		expected: 'create_widget'
	},
	{
		id: 'widget-catalog-implicit',
		goal: 'which charts, sliders and inputs can I build with',
		expected: 'read_widget_catalog'
	},
	{
		id: 'widget-data-edit-implicit',
		goal: 'change the interest rate on the savings simulator',
		expected: 'edit_widget_data'
	},
	{
		id: 'widget-layout-edit-implicit',
		goal: 'add a category column to the expense table',
		expected: 'edit_widget_layout'
	},
	{
		id: 'widget-list-implicit',
		goal: 'find the habit tracker in this project',
		expected: 'list_widgets'
	},
	{
		id: 'widget-read-implicit',
		goal: 'what does the budget tracker in this note show right now',
		expected: 'read_widget'
	},

	// Suggestions
	{
		id: 'suggestions-list',
		goal: 'what proposals are waiting for my review',
		expected: 'list_suggestions'
	},
	{ id: 'suggestions-accept', goal: 'apply that proposal', expected: 'accept_suggestion' },
	{
		id: 'suggestions-reject',
		goal: 'dismiss that proposal, it is wrong',
		expected: 'reject_suggestion'
	},
	{
		id: 'suggestions-revert',
		goal: 'undo the proposal I accepted earlier',
		expected: 'revert_suggestion'
	},
	{
		id: 'suggestions-revert-implicit',
		goal: 'that change I approved was a mistake; put things back the way they were',
		expected: 'revert_suggestion'
	},

	// Skills
	{ id: 'skills-list', goal: 'which skills are available to you', expected: 'list_skills' },
	{
		id: 'skills-create',
		goal: 'save this workflow so you can reuse it later',
		expected: 'create_skill'
	},
	{
		id: 'skills-from-selection',
		goal: 'turn this highlighted procedure into a reusable skill',
		expected: 'create_skill_from_selection'
	},
	{
		id: 'skills-from-selection-implicit',
		goal: 'this highlighted routine is how I work every week; make it reusable next time',
		expected: 'create_skill_from_selection'
	},
	{
		id: 'skills-versions',
		goal: 'show the revision history of that skill',
		expected: 'list_skill_versions'
	},
	{
		id: 'skills-restore',
		goal: 'roll that skill back to the previous version',
		expected: 'restore_skill_version'
	},
	{
		id: 'skills-save',
		goal: 'rewrite the complete instruction body of this skill',
		expected: 'save_skill'
	},
	{
		id: 'skills-edit',
		goal: 'change one instruction in this skill and preserve the rest',
		expected: 'edit_skill'
	},
	{
		id: 'skills-update',
		goal: 'change the summary and trigger hints for this skill',
		expected: 'update_skill'
	},
	{
		id: 'skills-pin',
		goal: 'pin this skill to the current project',
		expected: 'set_skill_pinned'
	},

	// API access and tool availability
	{
		id: 'mcp-connections-list',
		goal: 'show me the MCP clients connected to this workspace',
		expected: 'list_mcp_connections'
	},
	{
		id: 'mcp-connection-revoke',
		goal: 'disconnect an MCP client so it loses access',
		expected: 'revoke_mcp_connection'
	},
	{
		id: 'tool-preferences-list',
		goal: 'show which assistant tools are enabled or disabled',
		expected: 'list_tool_preferences'
	},
	{
		id: 'tool-enabled-set',
		goal: 'disable one assistant tool for this project',
		expected: 'set_tool_enabled'
	},

	// Attachments
	{
		id: 'attachments-list',
		goal: 'what files are attached to this note',
		expected: 'list_attachments'
	},
	{
		id: 'attachments-read',
		goal: 'read the contents of the PDF I uploaded',
		expected: 'list_attachments'
	},

	// Note: the memory tools are first-class, so they are deliberately absent
	// here — the catalog excludes them and they are covered by invocation cases.

	// Trust and preferences
	{
		id: 'trust-list',
		goal: 'what automation am I currently trusting',
		expected: 'list_trust_policies'
	},
	{
		id: 'trust-update',
		goal: 'stop auto-applying that pipeline without asking me',
		expected: 'update_trust_policy'
	},
	{
		id: 'trust-update-implicit',
		goal: 'that pipeline should ask me again before it applies anything',
		expected: 'update_trust_policy'
	},
	{
		id: 'prefs-get',
		goal: 'which chat model am I defaulting to',
		expected: 'get_agent_preferences'
	},
	{
		id: 'prefs-update',
		goal: 'switch my default model to something faster',
		expected: 'update_agent_preferences'
	},
	{ id: 'models-list', goal: 'which models can I choose between', expected: 'list_agent_models' },

	// Documents and artifacts
	{
		id: 'export',
		goal: 'turn these notes into a Word document I can send',
		expected: 'export_document'
	},
	{
		id: 'artifacts-list',
		goal: 'what documents have already been generated',
		expected: 'list_artifacts'
	},
	{
		id: 'artifact-get',
		goal: 'show me the record for one generated document',
		expected: 'get_artifact'
	},
	{ id: 'templates-list', goal: 'which docx templates can I apply', expected: 'list_templates' },
	{
		id: 'export-settings-get',
		goal: 'what font and margins do exports use',
		expected: 'get_export_settings'
	},
	{
		id: 'export-settings-update',
		goal: 'make the exported documents use wider margins',
		expected: 'update_export_settings'
	},
	{
		id: 'artifact-download',
		goal: 'give me a link to download that generated file',
		expected: 'download_artifact'
	},
	{ id: 'artifact-delete', goal: 'delete that generated document', expected: 'delete_artifact' },
	{
		id: 'artifact-regenerate',
		goal: 'rebuild that document from its source notes',
		expected: 'regenerate_artifact'
	},
	{
		id: 'artifact-regenerate-implicit',
		goal: 'the source notes changed, so the file we generated is stale; refresh it',
		expected: 'regenerate_artifact'
	},
	{
		id: 'notes-versions-diff-implicit',
		goal: 'what drifted since the copy of this note we published',
		expected: 'diff_note_versions'
	},

	// Time
	{ id: 'today', goal: 'what is due today', expected: 'get_today_view' },

	// Schedules
	{
		id: 'schedule-list',
		goal: 'see which prompts run on a schedule and when each runs next',
		expected: 'list_schedules'
	},
	{
		id: 'schedule-read',
		goal: 'read the prompt and the recurrence of the weekly review schedule',
		expected: 'get_schedule'
	},
	{
		id: 'schedule-runs',
		goal: 'check what the morning brief schedule did on its last runs',
		expected: 'list_schedule_runs'
	},
	{
		id: 'schedule-create',
		goal: 'set up a schedule that runs a prompt every Friday afternoon',
		expected: 'create_schedule'
	},
	{
		id: 'schedule-update',
		goal: 'move the morning brief schedule from eight to nine',
		expected: 'update_schedule'
	},
	{
		id: 'schedule-pause',
		goal: 'stop the hourly inbox check schedule for now',
		expected: 'pause_schedule'
	},
	{
		id: 'schedule-resume',
		goal: 'turn the paused weekly review schedule back on',
		expected: 'resume_schedule'
	},
	{
		id: 'schedule-delete',
		goal: 'remove the morning brief schedule for good',
		expected: 'delete_schedule'
	},
	{
		id: 'schedule-run-now',
		goal: 'run the weekly review schedule right now instead of waiting for Friday',
		expected: 'run_schedule'
	},
	// The same capability as a person asks for it: the habit, not the word "schedule".
	{
		id: 'schedule-create-implicit',
		goal: 'brief me on what is due every weekday morning at eight',
		expected: 'create_schedule'
	}
];

const TOP_K = 5;

/**
 * Goals that need several tools in one search. Building a widget needs the catalog as well as
 * `create_widget`, and editing one needs its current revision from `read_widget`; a search that
 * surfaces only one of the pair leaves the agent guessing or making a second search.
 */
interface RetrievalToolSet {
	readonly id: string;
	readonly goal: string;
	readonly expected: readonly ToolName[];
}

export const TOOL_SET_GOALS: readonly RetrievalToolSet[] = [
	{
		id: 'widget-build-set',
		goal: 'build an interactive widget with inputs, formulas and a chart',
		expected: ['read_widget_catalog', 'create_widget']
	},
	{
		id: 'widget-edit-data-set',
		goal: 'update the values in an existing widget',
		expected: ['read_widget', 'edit_widget_data']
	},
	{
		id: 'widget-edit-layout-set',
		goal: 'add a chart to an existing widget',
		expected: ['read_widget', 'edit_widget_layout']
	}
];

export const toolRetrievalCases: readonly EvalCase[] = TOOL_RETRIEVAL_GOALS.filter(
	(entry) => !toolCatalogRules.isFirstClass(entry.expected)
).map((entry) => ({
	id: `tool-retrieval-${entry.id}`,
	name: `catalog surfaces ${entry.expected} for: ${entry.goal}`,
	splits: [ARCHETYPES.toolRetrieval],
	input: { goal: entry.goal, topK: TOP_K },
	expected: { tool: entry.expected },
	metadata: { layer: 'retriever', note: 'No agent turn; ranks the catalog directly.' },
	async run(lab) {
		const ranked = await rankToolsForGoal(lab, catalogActor(), entry.goal, TOP_K);

		const rank = ranked.indexOf(entry.expected);
		px.logOutput({ ranked, rank: rank === -1 ? null : rank + 1 });

		const hit = rank !== -1;
		px.logAnnotation({
			name: ARCHETYPES.toolRetrieval,
			score: hit ? 1 : 0,
			label: hit ? `rank_${rank + 1}` : 'miss',
			explanation: hit
				? `${entry.expected} ranked ${rank + 1} of ${TOP_K}`
				: `${entry.expected} absent from top ${TOP_K}; got ${ranked.join(', ')}`
		});

		expect(ranked, `expected ${entry.expected} in the top ${TOP_K}`).toContain(entry.expected);
	}
}));

export const toolSetRetrievalCases: readonly EvalCase[] = TOOL_SET_GOALS.map((entry) => ({
	id: `tool-retrieval-${entry.id}`,
	name: `catalog surfaces ${entry.expected.join(' and ')} for: ${entry.goal}`,
	splits: [ARCHETYPES.toolRetrieval],
	input: { goal: entry.goal, topK: TOP_K },
	expected: { tools: [...entry.expected] },
	metadata: { layer: 'retriever', note: 'No agent turn; every expected tool must rank.' },
	async run(lab) {
		const ranked = await rankToolsForGoal(lab, catalogActor(), entry.goal, TOP_K);
		const missing = entry.expected.filter((tool) => !ranked.includes(tool));
		px.logOutput({ ranked, missing });
		px.logAnnotation({
			name: ARCHETYPES.toolRetrieval,
			score: missing.length === 0 ? 1 : 0,
			label: missing.length === 0 ? 'all_ranked' : 'miss',
			explanation:
				missing.length === 0
					? `${entry.expected.join(', ')} all in the top ${TOP_K}`
					: `${missing.join(', ')} absent from top ${TOP_K}; got ${ranked.join(', ')}`
		});
		expect(missing, `expected ${entry.expected.join(', ')} in the top ${TOP_K}`).toEqual([]);
	}
}));
