/**
 * The worker's fan-out ticks. Each lists work across every user through a system controller,
 * then runs every item as the user it belongs to. They take controllers rather than the
 * composition so a test can run the same tick over in-memory controllers.
 */
import type { ActorContext } from '$lib/models/identity';
import type { IndexSource } from '$lib/models/knowledge-search';
import type { ScheduledTask } from '$lib/models/maintenance';
import type { WorkflowObserver } from '$lib/models/telemetry';
import type { AgentHarness } from '$lib/server/controllers/agent/controller';
import type { ScheduleBacklogController } from '$lib/server/controllers/schedules/backlog';
import type { AttachmentProcessingController } from '$lib/server/controllers/attachment-processing/controller';
import type { AttachmentBacklogController } from '$lib/server/controllers/attachments/backlog';
import type {
	EmbeddingBacklogController,
	KnowledgeIndexingController
} from '$lib/server/controllers/knowledge-indexing/controller';

export interface TaskLogger {
	error(message: string, error: unknown): void;
	log(message: string): void;
}

/**
 * Fills in the vectors the write path deliberately skipped. Failures are per source: one
 * poisoned document must not stall every other user's index, and a failed source stays pending
 * without monopolizing the next tick.
 *
 * A pass that finds work is one trace, `knowledge_indexing.pass`, with one
 * `knowledge_indexing.source` span per source and that source's embedding batches below it. A
 * pass that finds nothing records nothing.
 */
export const embeddingBackfill = (
	controllers: {
		backlog(): EmbeddingBacklogController;
		indexingFor(actor: ActorContext): KnowledgeIndexingController;
	},
	settings: { intervalMs: number; maxSourcesPerTick: number },
	workflow: WorkflowObserver,
	logger: TaskLogger = console
): ScheduledTask => ({
	name: 'embedding-backfill',
	intervalMs: settings.intervalMs,
	async run() {
		const backlog = controllers.backlog();
		const pending = await backlog.next(settings.maxSourcesPerTick);
		if (!pending.length) return;
		const outcome = await workflow.run(
			'knowledge_indexing.pass',
			{ metadata: { sources: pending.length }, tags: ['indexing'] },
			async () => {
				let embedded = 0;
				let failed = 0;
				for (const entry of pending) {
					try {
						embedded += await workflow.run(
							'knowledge_indexing.source',
							{
								userId: entry.userId,
								metadata: { kind: entry.source.kind, id: sourceId(entry.source) },
								tags: ['indexing']
							},
							() => controllers.indexingFor({ userId: entry.userId }).backfill(entry.source),
							(chunks) => JSON.stringify({ embeddedChunks: chunks })
						);
						// chisel-ignore fail-loudly:silent-catch -- the batch counts and reports this failed source while leaving it pending for retry.
					} catch (error) {
						failed += 1;
						logger.error(
							`[embedding-backfill] ${entry.source.kind} ${sourceId(entry.source)} failed:`,
							error
						);
					} finally {
						await backlog.advance(entry.cursor);
					}
				}
				return { embedded, failed };
			},
			(result) => JSON.stringify({ embeddedChunks: result.embedded, failedSources: result.failed })
		);
		logger.log(
			`[embedding-backfill] embedded ${outcome.embedded} chunk(s) across ${pending.length - outcome.failed} source(s)` +
				(outcome.failed ? `, ${outcome.failed} failed` : '')
		);
	}
});

/** Extracts queued and interrupted attachment versions, each as the user it belongs to. */
export const attachmentProcessing = (
	controllers: {
		backlog(): AttachmentBacklogController;
		processingFor(actor: ActorContext): AttachmentProcessingController;
	},
	logger: TaskLogger = console
): ScheduledTask => ({
	name: 'attachment-processing',
	intervalMs: 1000,
	async run() {
		for (const item of await controllers.backlog().pendingVersions()) {
			const result = await controllers
				.processingFor({ userId: item.userId })
				.process(item.versionId);
			if (result.kind === 'failure') logger.error('Attachment processing failed', result.message);
		}
	}
});

/**
 * Starts the run of every schedule whose time has come, each as the user it belongs to
 * (ADR 0052). Times have a resolution of one minute, so a 30-second tick starts a run inside its
 * minute. A schedule that fails to start keeps its time and is tried again on the next tick; it
 * must not hold back another user's schedule.
 */
export const dueSchedules = (
	controllers: {
		backlog(): ScheduleBacklogController;
		harnessFor(actor: ActorContext): Pick<AgentHarness, 'runDueSchedule'>;
	},
	logger: TaskLogger = console
): ScheduledTask => ({
	name: 'due-schedules',
	intervalMs: 30_000,
	async run() {
		for (const due of await controllers.backlog().due()) {
			try {
				await controllers.harnessFor(due.owner).runDueSchedule(due.scheduleId);
				// chisel-ignore fail-loudly:silent-catch -- the tick reports this schedule and leaves it due for the next tick.
			} catch (error) {
				logger.error(`[due-schedules] schedule ${due.scheduleId} did not start:`, error);
			}
		}
	}
});

const sourceId = (source: IndexSource): string => {
	switch (source.kind) {
		case 'note':
			return source.noteId;
		case 'diagram':
			return source.diagramId;
		case 'widget':
			return source.widgetId;
		case 'memory':
			return source.memoryEntryId;
		case 'attachment':
			return source.attachmentId;
	}
};
