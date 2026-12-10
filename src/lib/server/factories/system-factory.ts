import { tracedService } from '$lib/server/infrastructure/telemetry/service-boundary';
import type { ScheduledTask } from '$lib/models/maintenance';
import {
	AttachmentBacklogReader,
	type AttachmentBacklogController
} from '$lib/server/controllers/attachments/backlog';
import type { EmbeddingBacklogController } from '$lib/server/controllers/knowledge-indexing/controller';
import { RunRecovery, type RunRecoveryController } from '$lib/server/controllers/agent/recovery';
import {
	ScheduleBacklogReader,
	type ScheduleBacklogController
} from '$lib/server/controllers/schedules/backlog';
import { ScheduleBacklogRecords } from '$lib/server/repositories/schedules/postgres/schedules';
import { ScheduleBacklogService } from '$lib/server/services/schedules/runs';
import { AgentRunBacklogRecords } from '$lib/server/repositories/agent/postgres/agent-settings';
import { RunBacklogService } from '$lib/server/services/agent/runs/backlog';
import type { ApplicationConfig } from '$lib/server/application';
import { createAttachmentMaintenance } from './capabilities/attachments-capability-factory';
import { createIdentityMaintenance } from './capabilities/identity-capability-factory';
import {
	createEmbeddingBacklog,
	createToolDiscovery
} from './capabilities/knowledge-search-capability-factory';
import type { ToolDiscoveryController } from '$lib/server/controllers/tool-discovery/controller';
import { DEFAULT_LANGUAGE_MODEL_BASE_URL } from '$lib/server/config';

/** Controllers for work that acts for no user: they list work and say whose it is. */
export interface SystemControllers {
	runRecovery(): RunRecoveryController;
	embeddingBacklog(): EmbeddingBacklogController;
	attachmentBacklog(): AttachmentBacklogController;
	/** The schedules whose time has come; the worker runs each as its owner. */
	scheduleBacklog(): ScheduleBacklogController;
	/** Seeds and ranks the tool catalog's embeddings. */
	toolDiscovery(): ToolDiscoveryController;
}

export interface SystemApplication {
	readonly controllers: SystemControllers;
	/** Worker tasks that belong to no user. */
	readonly tasks: readonly ScheduledTask[];
}

/**
 * The composition for startup recovery and the worker. Work owned by a user is listed here and
 * then run through that user's composition, so no system class ever holds an actor.
 */
export const createSystemApplication = (config: ApplicationConfig): SystemApplication => {
	const attachments = createAttachmentMaintenance({
		db: config.db,
		...(config.s3 ? { s3: config.s3 } : {}),
		...(config.overrides?.attachmentStorage ? { storage: config.overrides.attachmentStorage } : {})
	});
	return {
		controllers: {
			runRecovery: () =>
				new RunRecovery(
					tracedService(
						'RunBacklogService',
						new RunBacklogService(new AgentRunBacklogRecords(config.db), config.executor)
					)
				),
			embeddingBacklog: () => createEmbeddingBacklog(config.db),
			attachmentBacklog: () => new AttachmentBacklogReader(attachments.backlog),
			scheduleBacklog: () =>
				new ScheduleBacklogReader(
					tracedService(
						'ScheduleBacklogService',
						new ScheduleBacklogService(new ScheduleBacklogRecords(config.db), config.now)
					)
				),
			toolDiscovery: () =>
				createToolDiscovery({
					db: config.db,
					transactionRunner: config.transactionRunner,
					tokenizer: config.tokenizer,
					openRouterApiKey: config.openRouterApiKey,
					openRouterBaseURL: config.openRouterBaseURL ?? DEFAULT_LANGUAGE_MODEL_BASE_URL,
					appURL: config.appURL ?? 'http://localhost:5173',
					traceContent: config.agentTraceContent,
					...(config.overrides?.toolSearch ? { toolSearch: config.overrides.toolSearch } : {})
				})
		},
		tasks: [...attachments.tasks, ...createIdentityMaintenance({ db: config.db }).tasks]
	};
};
