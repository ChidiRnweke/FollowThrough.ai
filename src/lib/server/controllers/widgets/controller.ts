import { StaleRevisionError, ValidationError } from '$lib/errors';
import type { WidgetCatalogReader } from '$lib/models/widgets';
import type { WidgetIndexing } from '$lib/server/services/knowledge-search/retrieval';
import type { ProjectLister } from '$lib/server/services/projects/catalog';
import type { ProjectChoiceRules } from '$lib/services/projects/rules';
import type { WorkspaceCommandRules } from '$lib/services/workspace/commands';

import type {
	WidgetCandidate,
	WidgetCandidateReader,
	WidgetCatalog,
	WidgetChange,
	WidgetCreation,
	WidgetDraft,
	WidgetEdit
} from '$lib/models/widgets';
import type { IWidgetCatalogService } from '$lib/services/widgets/catalog-prompt';
import type { IWidgetEditingService } from '$lib/services/widgets/edits';
import type { IWidgetEvaluationService } from '$lib/services/widgets/edits';
import type { IWidgetInspectionService } from '$lib/services/widgets/inspection';
import type { IWidgetSourceService } from '$lib/services/widgets/sources';
import type { Todo, TodoListFilter } from '$lib/models/todos';
import type { NoteSummary } from '$lib/models/notes';
import type { LocalDate } from '$lib/models/workspace';
import type { WidgetSourceRows } from '$lib/models/widgets';
import type { IWidgetPatchService } from '$lib/services/widgets/patches';
import type { IWidgetSearchService } from '$lib/services/widgets/search-text';
import type { IWidgetLifecycleService } from '$lib/services/widgets/trash';

import type { ActorContext } from '$lib/models/identity';
import type { ProjectId, WithProjectChoice } from '$lib/models/projects';
import {
	widgetCatalog,
	type CreateWidgetInput,
	type EditWidgetInput,
	type Widget,
	type WidgetEditResult,
	type WidgetId,
	type WidgetLayout,
	type WidgetReport
} from '$lib/models/widgets';
import type { DateTime, AtomicOperation as TransactionRunner } from '$lib/models/workspace';
import type {
	WidgetMutationRequest,
	WorkspaceMutationResult
} from '$lib/models/workspace-mutations';
import type {
	WidgetLister,
	WidgetReader,
	WidgetWriter
} from '$lib/server/services/widgets/library';
import type { WorkspaceMutationGuard } from '$lib/server/services/workspace/mutation-receipts';

/**
 * Application boundary for widgets (ADR 0043). Every change, from the workspace queue or an
 * agent tool, is a `WidgetEdit` that `applyWidgetEdit` decides against the locked current
 * widget, so the browser's optimistic result and the saved result come from one rule.
 */
export interface WidgetsController {
	synchronize(input: WidgetMutationRequest): Promise<WorkspaceMutationResult>;
	/** The widget, and what it shows on its data now. */
	get(input: { readonly widgetId: WidgetId }): Promise<ShownWidget>;
	/** The catalog a layout must fit, written for an agent that is about to write one. */
	catalog(): Promise<{ catalogVersion: number; reference: string }>;
	/** @throws ProjectChoiceRequiredError if the request names no project. */
	list(input: { readonly projectId?: ProjectId }): Promise<{ widgets: readonly Widget[] }>;
	/**
	 * @throws ValidationError if the draft uses a component or prop the catalog rejects.
	 * @throws ProjectChoiceRequiredError if the request names no project.
	 */
	create(input: WithProjectChoice<CreateWidgetInput>): Promise<ShownWidget>;
	/**
	 * @throws StaleRevisionError if the edited part changed since the edit was made.
	 * @throws ValidationError if the patch does not apply or its result is not a valid widget.
	 */
	edit(input: EditWidgetInput): Promise<ShownWidget>;
	/** Move a widget to the trash. Notes that embed it show it as in the trash. */
	archive(input: { readonly widgetId: WidgetId }): Promise<{ widget: Widget }>;
	restore(input: { readonly widgetId: WidgetId }): Promise<{ widget: Widget }>;
	/** @throws ValidationError unless the widget is in the trash. */
	delete(input: { readonly widgetId: WidgetId }): Promise<void>;
}

/**
 * A saved widget and what a person sees in it on its current data (ADR 0043), or why that could
 * not be read: the widget is saved either way.
 */
export interface ShownWidget {
	readonly widget: Widget;
	readonly report: WidgetReport;
}

export interface WidgetsDependencies {
	/** Works out a widget's formulas, for inspection and for what it shows. */
	readonly widgetEvaluation: IWidgetEvaluationService;
	/** Finds what a person would see wrong; some findings refuse a write (ADR 0043). */
	readonly widgetInspection: IWidgetInspectionService;
	/** Turns the project's todos and notes into the rows a widget's sources read. */
	readonly widgetSources: IWidgetSourceService;
	/** The project's todos and notes, read only for a widget that shows them. */
	readonly todoLister: { list(filter: TodoListFilter): Promise<readonly Todo[]> };
	readonly noteLister: { list(projectId?: ProjectId): Promise<readonly NoteSummary[]> };

	/** The process clock, shared by every capability that stamps time. */
	readonly now: () => DateTime;
	readonly projectChoice: ProjectChoiceRules;
	readonly projectLister: ProjectLister;

	catalogReader: WidgetCatalogReader;
	widgetEditingRules: IWidgetEditingService;
	widgetPatches: IWidgetPatchService;
	widgetCandidateReader: WidgetCandidateReader;
	lifecycle: IWidgetLifecycleService;
	catalog: IWidgetCatalogService;
	search: IWidgetSearchService;
	syncMutations: WorkspaceMutationGuard;
	syncRetry: 'database-only' | 'never';
	widgetReader: WidgetReader;
	widgetLister: WidgetLister;
	widgetWriter: WidgetWriter;
	/** Keeps the knowledge index in step with what each widget shows (ADR 0019). */
	widgetIndexer: WidgetIndexing;
	transactionRunner: TransactionRunner;
}

/** The decided widget, or the domain failure the caller reports. */
const decided = (result: WidgetEditResult): Widget => {
	switch (result.kind) {
		case 'applied':
			return result.widget;
		case 'stale':
			throw new StaleRevisionError(
				`The widget ${result.part} is at revision ${result.currentRevision}. Read it again and retry.`
			);
		// A person reads this when a synced edit is refused (the sync review shows the message),
		// and an agent reads it from a tool: the words first, the place each one is about after.
		case 'invalid':
			throw new ValidationError(
				`The widget was not saved. ${result.issues
					.map((issue) => `${issue.message} (at ${issue.path})`)
					.join(' ')}`
			);
	}
};

export class Widgets implements WidgetsController {
	constructor(
		private readonly actor: ActorContext,
		private readonly workspaceCommandRules: WorkspaceCommandRules,
		private readonly dependencies: WidgetsDependencies
	) {}

	async synchronize(input: WidgetMutationRequest): Promise<WorkspaceMutationResult> {
		try {
			return await this.dependencies.transactionRunner.run(
				async () => {
					const target = this.workspaceCommandRules.mutationResource(input.command);
					const prepared = await this.dependencies.syncMutations.prepare(input, {
						identity: target,
						key: this.workspaceCommandRules.workspaceResourceKey(target)
					});
					if (prepared.kind === 'finished') return prepared.result;
					const command = input.command;
					switch (command.kind) {
						case 'createWidget':
							await this.save(command);
							break;
						case 'editWidget':
							await this.write(command.widgetId, (current) =>
								this.applyWidgetChange(
									current,
									command.change,
									widgetCatalog,
									this.dependencies.now()
								)
							);
							break;
						case 'archiveWidget':
							await this.archive(command);
							break;
						case 'restoreWidget':
							await this.restore(command);
							break;
						case 'deleteWidget':
							await this.delete(command);
							break;
					}
					return this.dependencies.syncMutations.complete(input, target);
				},
				{ retry: this.dependencies.syncRetry }
			);
		} catch (error) {
			if (!(error instanceof Error)) throw error;
			return this.dependencies.syncMutations.reject(error);
		}
	}

	async get(input: { readonly widgetId: WidgetId }): Promise<ShownWidget> {
		return this.shown(await this.dependencies.widgetReader.get(input.widgetId));
	}

	async catalog(): Promise<{ catalogVersion: number; reference: string }> {
		return {
			catalogVersion: widgetCatalog.version,
			reference: this.dependencies.catalog.describe(
				this.dependencies.catalogReader.readCatalog(widgetCatalog)
			)
		};
	}

	async list(input: { readonly projectId?: ProjectId }): Promise<{ widgets: readonly Widget[] }> {
		const projectId =
			input.projectId ??
			this.dependencies.projectChoice.requireChoice(
				await this.dependencies.projectLister.list(),
				'list widgets'
			);
		return { widgets: await this.dependencies.widgetLister.listForProject(projectId) };
	}

	async create(input: WithProjectChoice<CreateWidgetInput>): Promise<ShownWidget> {
		return this.shown(await this.save(input));
	}

	/** Decide and save a new widget; a workspace command needs no report of what it shows. */
	private async save(input: WithProjectChoice<CreateWidgetInput>): Promise<Widget> {
		const projectId =
			input.projectId ??
			this.dependencies.projectChoice.requireChoice(
				await this.dependencies.projectLister.list(),
				'create a widget'
			);
		return this.dependencies.transactionRunner.run(async () => {
			const widget = decided(
				this.createWidget(
					input.draft,
					{
						id: input.id,
						userId: this.actor.userId,
						projectId,
						...(input.sourceNoteId ? { sourceNoteId: input.sourceNoteId } : {}),
						now: this.dependencies.now()
					},
					widgetCatalog
				)
			);
			const saved = await this.dependencies.widgetWriter.create(widget);
			await this.index(saved);
			return saved;
		});
	}

	async edit(input: EditWidgetInput): Promise<ShownWidget> {
		return this.shown(
			await this.write(input.widgetId, (current) =>
				this.applyWidgetEdit(current, input.edit, widgetCatalog, this.dependencies.now())
			)
		);
	}

	async archive(input: { readonly widgetId: WidgetId }): Promise<{ widget: Widget }> {
		return { widget: await this.moveTrash(input.widgetId, 'archive') };
	}

	async restore(input: { readonly widgetId: WidgetId }): Promise<{ widget: Widget }> {
		return { widget: await this.moveTrash(input.widgetId, 'restore') };
	}

	async delete(input: { readonly widgetId: WidgetId }): Promise<void> {
		await this.dependencies.transactionRunner.run(async () => {
			const current = await this.dependencies.widgetWriter.getForEdit(input.widgetId);
			const decision = this.dependencies.lifecycle.decide('delete', current);
			if (decision.kind === 'invalid') throw new ValidationError(decision.message);
			await this.dependencies.widgetWriter.deleteArchived(input.widgetId);
		});
	}

	private async moveTrash(widgetId: WidgetId, action: 'archive' | 'restore'): Promise<Widget> {
		return this.write(widgetId, (current) => {
			const change = this.dependencies.lifecycle.change(action, current, this.dependencies.now());
			return change.kind === 'change'
				? { kind: 'applied', widget: change.widget }
				: { kind: 'invalid', issues: [{ path: '/archivedAt', message: change.message }] };
		});
	}

	/** Decide a change against the locked current widget and save it from that revision. */
	private async write(
		widgetId: WidgetId,
		decide: (current: Widget) => WidgetEditResult
	): Promise<Widget> {
		return this.dependencies.transactionRunner.run(async () => {
			const current = await this.dependencies.widgetWriter.getForEdit(widgetId);
			const saved = await this.dependencies.widgetWriter.update(decided(decide(current)), {
				layoutRevision: current.layoutRevision,
				dataRevision: current.dataRevision
			});
			await this.index(saved);
			return saved;
		});
	}

	private async shown(widget: Widget): Promise<ShownWidget> {
		return { widget, report: await this.report(widget) };
	}

	/**
	 * What a person sees in the widget on its data now, every control moved once to find one that
	 * changes nothing (ADR 0043). The widgets controller and the note preview each compose this
	 * from the same services: controllers do not share operations (ADR 0007).
	 *
	 * The widget is already saved when a tool asks. Reading its sources can still fail, and a tool
	 * that failed there would tell the agent to try again, which would make a second widget; so a
	 * failure is a value the caller reports beside the saved widget.
	 */
	private async report(widget: Widget): Promise<WidgetReport> {
		let rows: WidgetSourceRows;
		try {
			rows = await this.sourceRows(widget);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			// The caller's result succeeds with this failure inside it, so the boundary logs no
			// warning: say here that the store behind the widget's sources did not answer.
			console.warn(`[widgets] The sources of widget ${widget.id} could not be read: ${reason}`);
			return { kind: 'failure', reason };
		}
		const { layout, data } = widget;
		const { widgetEvaluation: evaluation, widgetInspection: inspection } = this.dependencies;
		return {
			kind: 'shows',
			shows: inspection.shows({
				layout,
				state: evaluation.resolve(layout, data, rows),
				moved: inspection.controlProbes(layout, data).map((probe) => ({
					probe,
					states: probe.moved.map((moved) => evaluation.resolve(layout, moved, rows).state)
				}))
			})
		};
	}

	/** The rows a widget's sources show now, with today the clock's UTC date, as export reads it. */
	private async sourceRows(widget: Widget): Promise<WidgetSourceRows> {
		if (!widget.layout.sources) return {};
		const [todos, notes] = await Promise.all([
			this.dependencies.todoLister.list({ projectId: widget.projectId }),
			this.dependencies.noteLister.list(widget.projectId)
		]);
		return this.dependencies.widgetSources.rows(widget.layout.sources, {
			projectId: widget.projectId,
			today: this.dependencies.now().slice(0, 10) as LocalDate,
			todos,
			notes
		});
	}

	/** Index what the widget now shows. */
	private index(widget: Widget): Promise<void> {
		return this.dependencies.widgetIndexer.indexWidget(
			widget,
			this.dependencies.search.text(widget)
		);
	}

	private validate(candidate: WidgetCandidate, catalog: WidgetCatalog): WidgetEditResult {
		const read = this.dependencies.widgetCandidateReader.read(candidate, catalog);
		return read.kind === 'invalid'
			? read
			: this.dependencies.widgetEditingRules.decide(read.widget, read.issues);
	}

	private createWidget(
		draft: WidgetDraft,
		creation: WidgetCreation,
		catalog: WidgetCatalog
	): WidgetEditResult {
		const widget = this.dependencies.widgetEditingRules.create(draft, creation, catalog.version);
		return this.inspected(this.validate(widget, catalog));
	}

	/**
	 * Write-time inspection (ADR 0043), the rule `WidgetEdits` applies in the browser: a create
	 * is refused for a refusing finding, a layout write only for one it introduces, judged
	 * against the stored layout on the same data. A data write is never inspected.
	 */
	private inspected(result: WidgetEditResult, stored?: Widget): WidgetEditResult {
		if (result.kind !== 'applied') return result;
		const { layout, data } = result.widget;
		const { widgetEvaluation: evaluation, widgetInspection: inspection } = this.dependencies;
		const findings = (on: WidgetLayout) =>
			inspection.findings(
				on,
				evaluation.resolve(
					on,
					data,
					Object.fromEntries(Object.keys(on.sources ?? {}).map((name) => [name, []]))
				),
				'unknown'
			);
		const issues = stored
			? inspection.introduced(findings(stored.layout), findings(layout))
			: inspection.rejections(findings(layout));
		return issues.length > 0 ? { kind: 'invalid', issues } : result;
	}

	private applyWidgetChange(
		widget: Widget,
		change: WidgetChange,
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult {
		if (change.kind === 'parts') {
			const data = this.dependencies.widgetPatches.propose(
				widget,
				{ kind: 'data', patch: change.data },
				catalog.version,
				now
			);
			if (data.kind === 'invalid') return data;
			const read = this.dependencies.widgetCandidateReader.read(data.widget, catalog);
			if (read.kind === 'invalid') return read;
			// Preserve data-shape failure precedence. Semantic and catalog issues belong
			// to the completed pair: the new layout may repair an intermediate issue.
			return this.applyWidgetChange(
				read.widget,
				{ kind: 'layout', patch: change.layout },
				catalog,
				now
			);
		}
		const proposal = this.dependencies.widgetPatches.propose(widget, change, catalog.version, now);
		if (proposal.kind === 'invalid') return proposal;
		// Renaming has never revalidated an unchanged stored layout or data.
		if (proposal.change === 'rename') return { kind: 'applied', widget: proposal.widget };
		const validated = this.validate(proposal.widget, catalog);
		return proposal.change === 'layout' ? this.inspected(validated, widget) : validated;
	}

	private applyWidgetEdit(
		widget: Widget,
		edit: WidgetEdit,
		catalog: WidgetCatalog,
		now: DateTime
	): WidgetEditResult {
		const stale = this.dependencies.widgetEditingRules.revision(widget, edit);
		return stale ?? this.applyWidgetChange(widget, edit, catalog, now);
	}
}
