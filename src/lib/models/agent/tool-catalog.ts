/**
 * Static name + description catalog for every agent tool definition, kept
 * dependency-free so startup scripts (seeds, migrations, audits) can read the
 * catalog without instantiating `AgentTools` or its controller factory. The
 * factory resolves its descriptions through the tool catalog capability, so this module
 * is the single source of truth and any drift fails fast at module load.
 */

/**
 * Stable, frequently used tools the agent can call without first discovering
 * them. Everything else stays in the on-demand tool-search catalog.
 *
 * `search_note` is first-class not for frequency but because injected prompt
 * text names it: the oversized-context-note pointer tells the model to call it,
 * and a tool our own prompts reference must work without a discovery round-trip.
 *
 * `edit_note` and `save_note` are first-class for the same reason plus frequency:
 * they are the app's most common mutations, the prompt's note-safety rules name
 * both, and every production `Tool not found` failure was a note write that had
 * to survive a discovery round-trip first. Two extra schemas per generation is a
 * cheaper price than losing the user's edit.
 */
export const FIRST_CLASS_TOOL_NAMES = [
	'ls',
	'grep',
	'sed',
	'search',
	'search_note',
	'list_user_memory',
	'list_project_memory',
	'get_workspace_context',
	'get_note',
	'list_todos',
	'load_skill',
	'propose_memory_change',
	'edit_note',
	'save_note',
	// Direct rather than long-tail: it is the only way the agent can put a diagram
	// in front of the user, and every turn of a studio conversation is about to
	// need it. Nothing here is seeded into `tool_embeddings` — see AgentToolCatalog.discoverable —
	// because a first-class tool is offered outright and never retrieved.
	'create_diagram',
	'edit_diagram'
] as const satisfies readonly ToolName[];

/** Tools whose arguments carry a whole diagram source. */
export const DIAGRAM_WRITE_TOOLS: ReadonlySet<string> = new Set(['create_diagram', 'edit_diagram']);

export interface ToolCatalogEntry {
	readonly name: string;
	readonly description: string;
	readonly classification: 'read' | 'proposal' | 'mutation';
	/** Concise intent language used only for semantic tool discovery. */
	readonly retrievalText?: string;
	/**
	 * `app` for a tool whose whole effect lands in a surface of this application, such as
	 * this conversation's canvas. These are not offered over MCP at all: an external host
	 * has neither, so the tool could only ever fail there.
	 *
	 * `mcp` for a tool only an MCP host is offered: its result carries pictures, which only
	 * MCP content can (ADR 0054), or it serves a host that writes without a canvas.
	 */
	readonly surface?: 'app' | 'mcp';
}

/**
 * Every tool defined by AgentTools.buildDefinitions(), first-class included.
 *
 * `as const satisfies` rather than an annotation: the annotation widened every
 * `name` to `string`, so nothing downstream could be held total over the
 * catalog. `satisfies` still checks each entry against {@link ToolCatalogEntry},
 * while `as const` keeps the literal names — which is what lets
 * {@link ToolName} exist, and what makes a tool that renders without a label a
 * compile error rather than a machine name shown to a user.
 */
export const TOOL_DESCRIPTIONS = [
	{
		name: 'ls',
		classification: 'read',
		description:
			'List a virtual directory or inspect one virtual file. Defaults to ".". File entries always include byte, token, and line counts, media type, checksum, and stable id so you can choose a precise grep or sed read.'
	},
	{
		name: 'grep',
		classification: 'read',
		description:
			'Search a virtual file or directory recursively. Pattern uses safe RE2 regular-expression syntax by default; set fixed for literal text and ignoreCase for case-insensitive matching. Returns Unix-like exitCode 0 for matches and 1 for a valid search with no matches.'
	},
	{
		name: 'sed',
		classification: 'read',
		description:
			'Read an explicit inclusive line range from one virtual file, such as the rest of a note body get_note returned paged, before an edit_note. Use range kind "lines" with startLine/endLine or "to_end" with startLine. This tool is read-only and never clamps an invalid starting line or guesses a path.'
	},
	{
		name: 'search',
		classification: 'read',
		description:
			"Search the knowledge base — the user's notes, uploaded documents and PDFs, diagrams, and indexed remembered facts — for content relevant to a query. Use it when knowledge-base evidence could improve the answer, and search again with a more focused query when the first results reveal useful leads or gaps. Pass projectId to restrict results to one project. Each hit's passage names the file path and line range it came from; when its nextActions is not empty the excerpt was cut, so continue with sed there."
	},
	{
		name: 'search_note',
		classification: 'read',
		description:
			'Search within a single note — semantically ranked chunks from that note only, its diagrams included. Use it when an attached note was too large to include in the conversation, or when a question is clearly about one specific note.'
	},
	{
		name: 'get_workspace_context',
		classification: 'read',
		description:
			'Read the user, projects, skills, and pending work in one call. Each project lists its notes as a nested tree in visible order (folders carry children) and a memoryCount. A userMemoryCount or memoryCount of 0 means list_user_memory or list_project_memory would return nothing.'
	},
	{
		name: 'get_today_view',
		classification: 'read',
		description: 'Read work due on a local date.'
	},
	{
		name: 'list_projects',
		classification: 'read',
		description: 'List active projects.'
	},
	{
		name: 'get_project',
		classification: 'read',
		description: 'Read a project and its note tree.'
	},
	{
		name: 'create_project',
		classification: 'mutation',
		description: 'Create a project.'
	},
	{
		name: 'rename_project',
		classification: 'mutation',
		description: 'Rename a project.'
	},
	{
		name: 'archive_project',
		classification: 'mutation',
		description: 'Archive a project.'
	},
	{
		name: 'create_folder',
		classification: 'mutation',
		description: 'Create a folder in a project.'
	},
	{
		name: 'move_project_entry',
		classification: 'mutation',
		description:
			'Move or reorder a note or folder by its zero-based position in the visible project tree.'
	},
	{
		name: 'get_note',
		classification: 'read',
		description:
			'Read a note: its metadata (backlinks, references, diagrams, todos, proposals, etag) and its authoritative Markdown body. body.kind says how much body came back: "inline" is the whole Markdown in body.content; "paged" is lines 1 to body.endLine, and body.nextActions holds the sed call for the rest; "file" is the descriptor only, so read body.file.path with sed or grep. Call this before your first edit_note or save_note; that exact Markdown is what edits anchor against.'
	},
	{
		name: 'create_note',
		classification: 'mutation',
		retrievalText: 'create, write or draft a new note or document, with its content in one call',
		description:
			'Create a note, optionally with its full Markdown body in the same call. Pass markdown to write the note at once; there is no need to follow with save_note. Change it later with edit_note.'
	},
	{
		name: 'save_note',
		classification: 'mutation',
		retrievalText: 'replace or rewrite an entire existing note body with complete markdown',
		description:
			'Replace a whole note body with Markdown. Pass only the noteId and complete desired Markdown body; use rename_note separately for the title. Use this only when the user asked for a full end-to-end rewrite. To write a new note, pass its body to create_note. A request to tidy, refresh, polish, or improve an existing note is not a full rewrite: use edit_note and preserve every existing fact. This tool discards anything you leave out, so it is never the way to recover from a failed edit_note. Skill bodies have their own tools: use save_skill or edit_skill instead.'
	},
	{
		name: 'edit_note',
		classification: 'mutation',
		retrievalText:
			'change, tidy, refresh, polish, or improve part of an existing note while preserving every existing fact and all unrelated content',
		description:
			'Mutating tool. Use this for an underspecified tidy, refresh, polish, or improvement: preserve every existing fact and make only small anchored changes. Before the first edit to a note in any turn, you MUST call get_note, then sed or grep its body.file.path and copy every oldText verbatim from that authoritative Markdown. Do not reconstruct anchors from memory, plain text, or earlier revisions. Batch verified replacements for the same note into one atomic call. Every edit object requires both oldText and newText strings. Never send an edit whose newText is identical to oldText. Each edit replaces an exact, unique snippet, and every edit must apply or none do. If an anchor is not found, re-read the file; never retry the same oldText or fall back to save_note.'
	},
	{
		name: 'rename_note',
		classification: 'mutation',
		description: 'Rename a note.'
	},
	{
		name: 'archive_note',
		classification: 'mutation',
		description: 'Move a note to the trash. It stays restorable with restore_note.'
	},
	{
		name: 'restore_note',
		classification: 'mutation',
		description: 'Bring a note back from the trash.'
	},
	{
		name: 'list_trashed_notes',
		classification: 'read',
		description: 'List the notes in the trash, most recently discarded first.'
	},
	{
		name: 'delete_note_forever',
		classification: 'mutation',
		description:
			'Mutating tool. Permanently delete a note that is already in the trash, together with any trashed notes inside it if it is a folder. This cannot be undone and there is no way to recover the note afterwards, so confirm with the user first. To discard a note that is still active, use archive_note instead.'
	},
	{
		name: 'empty_note_trash',
		classification: 'mutation',
		description:
			'Mutating tool. Permanently delete every note in the trash, or only those of one project when projectId is given. This cannot be undone, so confirm with the user first. Call list_trashed_notes to show what would go.'
	},
	{
		name: 'list_note_versions',
		classification: 'read',
		description:
			"List a note's published version history, newest first, marking the current published version. Use restore_note_version to roll one back."
	},
	{
		name: 'diff_note_versions',
		classification: 'read',
		description:
			"Show what changed between a note's published version and another version (the current published one by default) as a compact unified diff. Full version bodies are files under the note's versions directory; use ls then sed when the diff is insufficient."
	},
	{
		name: 'restore_note_version',
		classification: 'mutation',
		description:
			'Roll a note back to one of its published versions, copied forward as a new revision so the rollback is itself undoable.'
	},
	{
		name: 'publish_note',
		classification: 'mutation',
		description: 'Publish a note, creating a versioned snapshot.'
	},
	{
		name: 'discard_note_draft',
		classification: 'mutation',
		description: 'Discard unpublished changes and revert to the last published version.'
	},
	{
		name: 'list_todos',
		classification: 'read',
		description: 'List todos using optional filters.'
	},
	{
		name: 'create_todo',
		classification: 'mutation',
		description: 'Create a todo.'
	},
	{
		name: 'create_todos',
		classification: 'mutation',
		description:
			'Create multiple todos atomically in one call. Choose a unique requestId (UUID) for this batch and reuse it with identical input after an uncertain outcome. A retry returns the original result without creating more tasks. Prefer this over repeated create_todo calls when adding several todos.'
	},
	{
		name: 'update_todo',
		classification: 'mutation',
		description: 'Edit a todo or change its status.'
	},
	{
		name: 'extract_promises',
		classification: 'proposal',
		retrievalText:
			'selected highlighted passage with implied commitments obligations promises or action items; propose todos for review',
		description: 'Propose todos from a text selection without bypassing review.'
	},
	{
		name: 'relate_selection',
		classification: 'proposal',
		retrievalText:
			'selected highlighted passage; find related internal notes connections or backlinks and propose relationships for review',
		description: 'Propose relationships for a text selection.'
	},
	{
		name: 'find_references',
		classification: 'proposal',
		retrievalText:
			'substantiate or verify a selected highlighted claim with external sources citations references or web evidence; propose ranked references for review',
		description: 'Propose ranked references for a text selection.'
	},
	{
		name: 'revise_mermaid_diagram',
		classification: 'mutation',
		description: 'Revise a durable Mermaid diagram.'
	},
	{
		name: 'promote_diagram',
		classification: 'proposal',
		description:
			'Propose converting a stored Mermaid diagram, one made from a selection in a note, to draw.io for the user to review in the app. A ```mermaid block written into a note body is not a stored diagram and cannot be promoted. To make a new or styled draw.io diagram, use create_diagram.'
	},
	{
		name: 'list_suggestions',
		classification: 'read',
		description: 'List reviewable suggestions by status.'
	},
	{
		name: 'accept_suggestion',
		classification: 'mutation',
		description: 'Accept and apply a suggestion.'
	},
	{
		name: 'reject_suggestion',
		classification: 'mutation',
		description: 'Reject a suggestion.'
	},
	{
		name: 'revert_suggestion',
		classification: 'mutation',
		description: 'Revert an accepted suggestion.'
	},
	{
		name: 'list_skills',
		classification: 'read',
		description: 'List enabled skill summaries and trigger hints.'
	},
	{
		name: 'load_skill',
		classification: 'read',
		description:
			'Read a skill body as Markdown — its full instructions and details — and record usage. When a skill summary applies, load it here and follow its instructions before answering or acting.'
	},
	{
		name: 'save_skill',
		classification: 'mutation',
		description:
			'Replace a whole skill body with Markdown. Pass only the noteId and the complete desired Markdown instructions; the skill summary, description, and trigger hints are changed separately. Prefer edit_skill unless you are genuinely rewriting the skill end to end — this tool discards anything you leave out.'
	},
	{
		name: 'edit_skill',
		classification: 'mutation',
		description:
			'Mutating tool. Before the first edit to a skill in any turn, you MUST call load_skill on that noteId and copy every oldText verbatim from its returned Markdown — do not reconstruct anchors from memory, plain text, or earlier revisions. Each edit replaces an exact, unique snippet of the skill\'s Markdown, and every edit must apply or none do. Prefer this over save_skill for anything short of a full rewrite. If a call fails with "oldText was not found", re-run load_skill, and copy the closest text from the error verbatim — never retry the same oldText. If it fails a second time, stop retrying the patch and use save_skill with the complete desired body instead.'
	},
	{
		name: 'create_skill',
		classification: 'mutation',
		description: 'Create a reusable skill.'
	},
	{
		name: 'create_skill_from_selection',
		classification: 'mutation',
		retrievalText:
			'turn highlighted or selected note text describing a repeatable routine, process, checklist, or workflow into a reusable skill for future use',
		description: 'Create a skill from selected note text.'
	},
	{
		name: 'list_skill_versions',
		classification: 'read',
		description: 'List immutable revisions of a skill.'
	},
	{
		name: 'restore_skill_version',
		classification: 'mutation',
		description: 'Restore an old skill revision as a new current revision.'
	},
	{
		name: 'update_skill',
		classification: 'mutation',
		description:
			"Change a skill's summary or enable and disable it. Send only the fields to change. Instruction text is edited through the skill note itself."
	},
	{
		name: 'set_skill_pinned',
		classification: 'mutation',
		description: 'Pin or unpin a skill for a project. Pinned skills lead the advertised catalogue.'
	},
	{
		name: 'list_mcp_connections',
		classification: 'read',
		description:
			'List the MCP clients the user connected to this workspace through OAuth: client name, scope, and timestamps. Tokens are never retrievable.'
	},
	{
		name: 'revoke_mcp_connection',
		classification: 'mutation',
		description:
			'Revoke an MCP client connection. The client stops working immediately and must ask the user to approve it again. Clients connect only through the browser consent screen.'
	},
	{
		name: 'list_attachments',
		classification: 'read',
		retrievalText:
			'list find access open or read uploaded attached files, PDF documents, and immutable resources on a note or skill bundle',
		description: 'List the immutable resources attached to a note or skill bundle.'
	},
	{
		name: 'list_project_memory',
		classification: 'read',
		description:
			'Read the durable memory entries a specific project shares with agents: facts, decisions, constraints, terminology, and preferences. Use when the request concerns an active or referenced project and its projectId is known.'
	},
	{
		name: 'list_user_memory',
		classification: 'read',
		description:
			'Read the user profile memory shared with agents: who the user is, their role, goals, relationships, preferences, and working style across all projects.'
	},
	{
		name: 'propose_memory_change',
		classification: 'proposal',
		description:
			'Propose adding, updating, or removing a memory entry without bypassing review. Scope "project" remembers durable project facts, decisions, constraints, and terminology. Scope "user" builds the user profile: whenever the user reveals who they are — role, team, goals, relationships, expertise, preferences, or how they like to work — propose remembering it so future conversations already know them. For a user add, send scope, operation, and content; omit projectId and memoryEntryId entirely. Confidence is an optional integer percentage from 0 to 100; use 90, never 0.9. A proposal is not saved: it waits for the user to approve it, unless the result has an appliedEntry. Tell the user it is proposed, never that it is saved or remembered, unless appliedEntry is present.',
		// Discovery reads the unchanged wording; the last sentences only govern how a
		// result is reported, so tool search and its stored vectors stay as they were.
		retrievalText:
			'Propose adding, updating, or removing a memory entry without bypassing review. Scope "project" remembers durable project facts, decisions, constraints, and terminology. Scope "user" builds the user profile: whenever the user reveals who they are — role, team, goals, relationships, expertise, preferences, or how they like to work — propose remembering it so future conversations already know them. For a user add, send scope, operation, and content; omit projectId and memoryEntryId entirely. Confidence is an optional integer percentage from 0 to 100; use 90, never 0.9.'
	},
	{
		name: 'list_trust_policies',
		classification: 'read',
		description:
			'Read auto-accept policies for extracted tasks and memory proposals. Chat tool approval is controlled separately by execution mode.'
	},
	{
		name: 'update_trust_policy',
		classification: 'mutation',
		description:
			'Change automatic acceptance of extracted tasks or memory proposals. Note links and external references require review. This does not change chat tool approval or tool availability.'
	},
	{
		name: 'list_tool_preferences',
		classification: 'read',
		description:
			"List every FollowThrough tool with whether it is currently turned on, and whether that came from the workspace default or a project override. Use it before changing a tool's availability, or when the user asks what the assistant can and cannot do. Pass projectId to see one project's resolved list."
	},
	{
		name: 'set_tool_enabled',
		classification: 'mutation',
		description:
			'Turn a FollowThrough tool on or off, adding or removing a capability. Use it whenever the user asks to enable, disable, add or remove a tool, or tells the assistant to stop doing a kind of work entirely. Without projectId this sets the workspace default; with it, only that project changes. A few core tools are always available and will be refused.'
	},
	{
		name: 'get_agent_preferences',
		classification: 'read',
		description:
			'Read the agent defaults: chat, vision, inline and attachment models, execution mode, inline suggestions, web search settings, and the turn limit.'
	},
	{
		name: 'update_agent_preferences',
		classification: 'mutation',
		description:
			'Change any agent default: models, execution mode, inline suggestions, web search engine and result caps, or the per-run turn limit. Send only the fields to change; omitted fields keep their stored value and an explicit null clears one back to the deployment default.'
	},
	{
		name: 'list_agent_models',
		classification: 'read',
		description: 'List OpenRouter chat models and tool support.'
	},
	{
		name: 'export_document',
		classification: 'mutation',
		description:
			'Generate an artifact document (DOCX or PDF) from one or more project notes. Optionally apply a project template.'
	},
	{
		name: 'create_diagram',
		classification: 'mutation',
		description:
			'Create a draw.io diagram in a project. Takes a projectId and uncompressed mxfile XML, with any draw.io styling. In a chat it is saved as a working revision that the user reviews and publishes; from an MCP client it is published at once, so it shows everywhere and document exports include it. Send raw XML, never HTML-escaped: the source must start with a literal "<". The result holds an embed line and the revision it made; insert the embed line on its own line with edit_note to show the diagram in a note. Never paste the XML into a note. To create several diagrams, use create_diagrams. Use edit_diagram to change one that already exists.',
		retrievalText: 'show render draw a diagram on the canvas for the user to look at'
	},
	{
		name: 'edit_diagram',
		classification: 'mutation',
		description:
			'Change an existing draw.io diagram, and optionally its title. First call read_project_diagram for its verified id and file path, then sed that file for the exact mxfile XML. Send raw XML, never HTML-escaped: the source must start with a literal "<". In a chat the change is a new working revision, and what the user has published does not change until they publish it; from an MCP client it is published at once. A page with nothing on it never replaces a drawing. The result holds the revision it made. This is the only way to change a diagram; create_diagram makes a new one.',
		retrievalText: 'revise change update an existing saved diagram'
	},
	{
		name: 'create_diagrams',
		classification: 'mutation',
		surface: 'mcp',
		description:
			'Create several draw.io diagrams in one project with one call, all or none. Takes a projectId and diagrams, each with uncompressed mxfile XML and an optional title. Each is published at once. The result lists each diagram with its embed line and revision, in the order given; insert the embed lines with one edit_note call that carries several edits.',
		retrievalText: 'create draw several diagrams figures at once in one call'
	},
	{
		name: 'preview_diagram',
		classification: 'read',
		surface: 'mcp',
		description:
			'See how a stored diagram renders: returns a PNG image of its current revision, draft included, beside a report that says whether that revision is published. Icons from search_icons are drawn; a picture linked from any other web address is left blank. Use it to check a diagram you created or edited before you tell the user it is done.',
		retrievalText: 'see check look at view render a picture image of a diagram'
	},
	{
		name: 'preview_note',
		classification: 'read',
		surface: 'mcp',
		description:
			'See how a note renders: lists every diagram, Mermaid block and widget the note embeds, in order, says whether each one shows, and returns a PNG image of each diagram. It also flags draw.io XML pasted as a code block, which the note shows as code. Use it to check a note after you add diagrams or widgets.',
		retrievalText: 'check verify how a note looks renders its embedded diagrams and widgets'
	},
	{
		name: 'read_canvas_diagram',
		classification: 'read',
		// Reads *this conversation's* canvas. An MCP host has neither, so the tool
		// could only ever fail there.
		surface: 'app',
		description:
			'Read the diagram this conversation last wrote, including its id and full source as stored. Diagram source is left out of your history because it is large, so read it here before changing a diagram you wrote earlier.',
		retrievalText: 'read the current diagram source on the canvas before revising it'
	},
	{
		name: 'read_widget_catalog',
		classification: 'read',
		description:
			'Read the widget catalog: the layout format, the state expressions, the formula language, the todo and note sources, and every component with its props. Read it before create_widget or edit_widget_layout, and use only what it lists.',
		retrievalText:
			'which components, inputs, sliders, charts, tables and formulas an interactive widget can use, before building one'
	},
	{
		name: 'create_widget',
		classification: 'mutation',
		description:
			"Create a widget in a project: a live tool saved on its own so several notes can show it, such as a calculator or simulator with inputs, sliders, formulas and a chart; an expense, habit or OKR tracker with an editable table; a checklist; a decision matrix; or a dashboard that counts the project's todos. Use it instead of a Markdown table whenever the result must compute, respond to input or stay up to date. Read read_widget_catalog first, then create the finished widget in one call. When it presents material from a note, its data carries every record, row and field of that material in the note's own words; a widget that drops a step or a field shows less than the note. Never create a test or scratch widget, because no tool deletes one and it stays in the user's project. A rejected layout saves nothing and returns the problems to fix. `layout` and `data` are JSON objects sent as JSON strings. Creating does not put the widget in a note. When the user wants it in a note, pass that `noteId`; the result then carries an `embed` line such as :::widgetNode {widgetId='…'} ::: and the edit_note call to make, and you must make it before you finish. Insert the line exactly as returned, single quotes included.",
		retrievalText:
			'build an interactive calculator, simulator, budget or expense tracker, checklist, decision matrix, chart, or dashboard of project todos in a note'
	},
	{
		name: 'list_widgets',
		classification: 'read',
		description:
			'List the widgets in a project by title, newest change first, to find the id of a checklist, tracker or table the user names. Then read it with read_widget.',
		retrievalText: 'find a widget checklist tracker by name in a project'
	},
	{
		name: 'read_widget',
		classification: 'read',
		description:
			'Read a widget: its title, its layout (a json-render element map under `root` and `elements`), its data (the state the layout binds to), and the revision of each. Read it before editing, and send the revision you read with the edit.',
		retrievalText: 'read a widget checklist tracker layout and data embedded in a note'
	},
	{
		name: 'edit_widget_data',
		classification: 'mutation',
		description:
			'Change the data of a widget without changing how it looks, such as ticking a checklist item or updating a number. `patch` is an RFC 6902 JSON Patch array, sent as a JSON string, applied to the data read by read_widget, for example [{"op":"replace","path":"/items/0/done","value":true}]. Send expectedDataRevision from that read. A stale revision fails: read the widget again and retry.',
		retrievalText:
			'change a value in an existing widget: tick an item, set an input, rate, amount or number in a calculator, simulator, tracker or dashboard'
	},
	{
		name: 'edit_widget_layout',
		classification: 'mutation',
		description:
			'Change the structure of a widget: add, remove or reconfigure elements. `patch` is an RFC 6902 JSON Patch array, sent as a JSON string, applied to the layout read by read_widget. Every element needs `type`, `props` and `children` (an empty array for a leaf). Use only the components read_widget_catalog lists. Send expectedLayoutRevision from that read. A rejected layout returns the problems to fix.',
		retrievalText:
			'change how an existing widget looks: add or remove a chart, column, input, metric or element'
	},
	{
		name: 'search_icons',
		classification: 'read',
		description:
			"Find a logo or icon to put in a diagram. Search one word at a time — 'azure', 'kubernetes', 'postgres' — because the library matches names, not phrases. Each result carries a URL to use directly in a draw.io style as shape=image;image=<url>.",
		retrievalText: 'find a logo brand icon image for a diagram shape'
	},
	{
		name: 'read_project_diagram',
		classification: 'read',
		description:
			'Read a saved project diagram metadata, labels, and its exact virtual file path. Use sed on that path only when you need the Mermaid or draw.io source. For draw.io it also reports publication: the current revision, the published revision and every published revision in its history. A currentRevision above the revision your last write returned means someone else changed the diagram since.',
		retrievalText: 'inspect read an existing saved diagram in this project'
	},
	{
		name: 'list_artifacts',
		classification: 'read',
		description: 'List generated document artifacts for a project.'
	},
	{
		name: 'list_templates',
		classification: 'read',
		description: 'List available DOCX templates for a project.'
	},
	{
		name: 'get_export_settings',
		classification: 'read',
		description: 'Read the project document-export settings (font, size, line height, margins).'
	},
	{
		name: 'update_export_settings',
		classification: 'mutation',
		description: 'Change the project document-export settings.'
	},
	{
		name: 'get_artifact',
		classification: 'read',
		description: 'Read a generated artifact record.'
	},
	{
		name: 'download_artifact',
		classification: 'read',
		description: 'Create a time-limited download link for a generated artifact.'
	},
	{
		name: 'delete_artifact',
		classification: 'mutation',
		description: 'Delete a generated artifact.'
	},
	{
		name: 'regenerate_artifact',
		classification: 'mutation',
		description: 'Regenerate an artifact from its source notes and return a fresh download link.'
	},
	{
		name: 'list_schedules',
		classification: 'read',
		description:
			"List the user's schedules: prompts they saved for the agent to run again at set times, with nobody present. Each has its recurrence, its time zone, the project, model and skills its runs start with, whether a run asks before a change, its state (active, paused or finished) and its next run.",
		retrievalText:
			'what runs on a schedule, recurring or automatic agent runs, when the next scheduled run is'
	},
	{
		name: 'get_schedule',
		classification: 'read',
		description:
			'Read one schedule: its title, prompt, recurrence, time zone, the project, model and skills its runs start with, whether a run asks before a change, its state and its next run. Read it before update_schedule.',
		retrievalText: 'read one scheduled prompt, its recurrence and its next run'
	},
	{
		name: 'list_schedule_runs',
		classification: 'read',
		description:
			'List the runs a schedule has started, newest first. Each has the time it was due, whether the schedule or the user started it, the state of its agent run, and the conversation that holds its result.',
		retrievalText:
			'what a schedule did, past scheduled runs and whether one is waiting for approval'
	},
	{
		name: 'create_schedule',
		classification: 'mutation',
		description:
			'Save a prompt for the agent to run again at set times, such as a brief every weekday morning or a check every hour. Nobody is present when it runs, so write `prompt` as a complete request that needs no follow-up question and names where the result goes. `recurrence.kind` is once, hourly, daily, weekdays (Monday to Friday), weekly or monthly, with only the fields of that kind; a monthly day past the end of a month runs on its last day. Times are wall-clock times in `timeZone`, an IANA name such as Europe/Brussels: use the time zone in the application context, and ask the user when you do not know it. Each run is a new conversation. Optionally give the runs a project (`projectId`), a model (`model`, an id from list_agent_models) and skills to load first (`skillNoteIds`, from list_skills); without them a run uses the whole workspace and the default model of the user. A new schedule asks before each change it makes; only the user can let it act without asking, in the application.',
		retrievalText:
			'run this every day, every week, every morning, hourly, on a schedule, recurring, remind me, automate a prompt, do this again later'
	},
	{
		name: 'update_schedule',
		classification: 'mutation',
		description:
			'Change the title, prompt, recurrence, time zone, project, model or skills of a schedule. Send only the fields that change. Send null for `projectId` or `model` to remove it; `skillNoteIds` replaces the whole list. The next run is worked out again when the recurrence or the time zone changes. It cannot change whether a run asks before a change.',
		retrievalText: 'change when a schedule runs or what its prompt says'
	},
	{
		name: 'pause_schedule',
		classification: 'mutation',
		description: 'Stop a schedule from running until it is resumed. Its past runs stay.',
		retrievalText: 'stop a recurring scheduled run for now'
	},
	{
		name: 'resume_schedule',
		classification: 'mutation',
		description:
			'Make a paused or finished schedule active again, from its next occurrence. A one-off schedule whose time has passed needs a later date first.',
		retrievalText: 'turn a paused schedule back on'
	},
	{
		name: 'delete_schedule',
		classification: 'mutation',
		description: 'Delete a schedule. The conversations of its past runs stay in the chat history.',
		retrievalText: 'remove a recurring scheduled run for good'
	},
	{
		name: 'run_schedule',
		classification: 'mutation',
		description:
			'Run a schedule once now, without changing when it runs next. The run is a new conversation; its result arrives there, not in this conversation.',
		retrievalText: 'run a scheduled prompt right now, try a schedule out'
	}
] as const satisfies readonly ToolCatalogEntry[];

/** Every tool name the catalog defines. */
export type ToolName = (typeof TOOL_DESCRIPTIONS)[number]['name'];

/** A tool the agent may call without a discovery round-trip. */
export type FirstClassToolName = (typeof FIRST_CLASS_TOOL_NAMES)[number];

/** A tool `search_tools` must surface before the model can call it. */
export type LongTailToolName = Exclude<ToolName, FirstClassToolName>;

/**
 * Every tool name the agent surface can produce, catalog or not.
 *
 * `search_tools` is the one name that is not a {@link ToolName}: it is assembled
 * inside `AgentTools.agentTools()` rather than defined, so it is bound to no
 * controller method and has no {@link TOOL_DESCRIPTIONS} entry. It is still a
 * name the provider calls and the journal stores, and pretending otherwise is
 * what kept every persisted tool name a bare `string`.
 *
 * The union is measured rather than guessed: across the 2554 stored run events
 * and 129 stored tool messages in `tests/corpus/`, every name is a catalog name
 * except `search_tools`, which accounts for 38 and 10 rows respectively.
 * `tests/unit/corpus.spec.ts` holds that at zero exceptions.
 *
 * The two diagram submission tools belong to the Diagram Agent, which records
 * its calls through the same mapper and journal. They are names, not grants:
 * the chat agent is never handed them.
 */
export type AgentToolName =
	ToolName | 'search_tools' | 'submit_mermaid_diagram' | 'submit_drawio_diagram';

export const LOCKED_TOOL_NAMES = [
	'get_workspace_context',
	'load_skill',
	'list_tool_preferences',
	'set_tool_enabled'
] as const satisfies readonly ToolName[];

/** Resolved settings metadata; locked tools cannot be disabled. */
export type ResolvedToolCatalogEntry = ToolCatalogEntry & {
	readonly name: ToolName;
	readonly locked: boolean;
};
