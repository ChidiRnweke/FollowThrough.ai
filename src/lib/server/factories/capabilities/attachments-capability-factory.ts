import { tracedService } from '$lib/server/infrastructure/telemetry/service-boundary';
import type { DateTime } from '$lib/models/workspace';
import type { ActorContext } from '$lib/models/identity';
import { AttachmentExtraction } from '$lib/server/services/attachments/extraction';
import { AgentModelSelectionService } from '$lib/services/agent/model-selection';
import type { AttachmentIndexing } from '$lib/server/services/knowledge-search/retrieval';
import type { ScheduledTask } from '$lib/models/maintenance';
import { MaintenanceProgressService } from '$lib/server/services/maintenance/progress';
import { MaintenanceCursorRecords } from '$lib/server/repositories/maintenance/postgres/cursors';
import { AttachmentObjectRemoval } from '$lib/server/controllers/attachments/object-removal';
import {
	AttachmentProcessing,
	type AttachmentProcessingController
} from '$lib/server/controllers/attachment-processing/controller';
import type { AttachmentRepository } from '$lib/server/repositories/attachments';
import type { AttachmentClaims } from '$lib/server/repositories/attachments/claims';
import {
	AttachmentBacklogService,
	AttachmentClaimService,
	AttachmentVersionService,
	type AttachmentBacklog
} from '$lib/server/services/attachments/records';
import type { AtomicOperation } from '$lib/models/workspace';
import type { Database } from '$lib/server/db';
import type { NoteRepository } from '$lib/server/repositories/notes';
import {
	AttachmentBacklogRecords,
	AttachmentRecords
} from '$lib/server/repositories/attachments/postgres/attachments';
import type { AgentPreferenceEditor } from '$lib/server/services/agent/runs/preferences';
import { AttachmentFormatService } from '$lib/server/services/attachments/formats';
import { AttachmentProcessingService } from '$lib/server/services/attachments/content';
import {
	AttachmentUploadService,
	type AttachmentUploads,
	AttachmentReadingService,
	type AttachmentReader,
	AttachmentLifecycleService,
	type AttachmentLifecycle
} from '$lib/server/services/attachments/library';
import { UploadRetention } from '$lib/server/controllers/attachments/retention';
import {
	AttachmentStorage,
	type IAttachmentStorage,
	type ObjectStorageConfig
} from '$lib/server/services/attachments/object-storage';
import { operationObserver, workflowObserver } from '$lib/server/infrastructure/telemetry/tracing';
import {
	attachmentAdmissionLimits,
	DEFAULT_MISTRAL_BASE_URL,
	DEFAULT_OCR_MODEL,
	optionalProperty,
	positiveNumberFromEnvironment
} from '$lib/server/config';

export interface AttachmentsCapabilityInput {
	readonly db: Database;
	readonly claims: AttachmentClaims;
	readonly transactionRunner: AtomicOperation;
	readonly visionModel: string;
	readonly notes: NoteRepository;
	readonly preferences: AgentPreferenceEditor;
	readonly indexer: AttachmentIndexing;
	readonly openRouterApiKey: string;
	readonly openRouterBaseURL: string;
	readonly appURL: string;
	readonly mistralApiKey: string;
	readonly mistralBaseURL?: string;
	readonly ocrModel?: string;
	readonly s3?: ObjectStorageConfig;
	readonly storage?: IAttachmentStorage;
	readonly now: () => DateTime;
}

export interface AttachmentsCapability {
	readonly repository: AttachmentRepository;
	readonly storage: IAttachmentStorage;
	readonly uploads: AttachmentUploads;
	readonly reader: AttachmentReader;
	readonly lifecycle: AttachmentLifecycle;
	readonly processing: AttachmentProcessingController;
}

export const createAttachmentsCapability = (
	actor: ActorContext,
	input: AttachmentsCapabilityInput
): AttachmentsCapability => {
	const repository = new AttachmentRecords(actor, input.db);
	const storage = createAttachmentStorage(input);
	const extraction = tracedService(
		'AttachmentExtraction',
		new AttachmentExtraction({
			ocr: {
				url: `${input.mistralBaseURL ?? DEFAULT_MISTRAL_BASE_URL}/ocr`,
				model: input.ocrModel ?? DEFAULT_OCR_MODEL,
				headers: { authorization: `Bearer ${input.mistralApiKey}` },
				fetch: globalThis.fetch
			},
			vision: {
				url: `${input.openRouterBaseURL}/chat/completions`,
				headers: { authorization: `Bearer ${input.openRouterApiKey}` },
				fetch: globalThis.fetch
			},
			observer: operationObserver,
			logger: console
		})
	);
	return {
		repository,
		storage,
		uploads: tracedService(
			'AttachmentUploadService',
			new AttachmentUploadService(
				actor,
				repository,
				input.notes,
				input.now,
				attachmentAdmissionLimits()
			)
		),
		reader: tracedService('AttachmentReadingService', new AttachmentReadingService(repository)),
		lifecycle: tracedService(
			'AttachmentLifecycleService',
			new AttachmentLifecycleService(repository, input.notes)
		),
		processing: new AttachmentProcessing({
			modelSelection: new AgentModelSelectionService(),
			records: tracedService('AttachmentVersionService', new AttachmentVersionService(repository)),
			claims: tracedService('AttachmentClaimService', new AttachmentClaimService(input.claims)),
			extraction,
			storage,
			processing: tracedService('AttachmentProcessingService', new AttachmentProcessingService()),
			formats: tracedService('AttachmentFormatService', new AttachmentFormatService()),
			preferences: input.preferences,
			indexer: input.indexer,
			transactionRunner: input.transactionRunner,
			visionModel: input.visionModel,
			now: input.now,
			workflow: workflowObserver
		})
	};
};

/** The object storage provider: the configured S3 bucket, or an override such as an in-memory store. */
export const createAttachmentStorage = (
	input: Pick<AttachmentsCapabilityInput, 's3' | 'storage'>
): IAttachmentStorage =>
	input.storage ??
	tracedService(
		'AttachmentStorage',
		new AttachmentStorage(
			input.s3 ?? {
				endpoint: 'http://localhost:9000',
				region: 'us-east-1',
				accessKeyId: 'followthrough',
				secretAccessKey: 'followthrough-local-secret',
				bucket: 'followthrough-attachments',
				forcePathStyle: true
			}
		)
	);

/** Attachment upkeep that acts for no user: expired upload reservations and orphaned objects. */
export const createAttachmentMaintenance = (
	input: Pick<AttachmentsCapabilityInput, 'db' | 's3' | 'storage'>
): { readonly backlog: AttachmentBacklog; readonly tasks: readonly ScheduledTask[] } => {
	const backlog = tracedService(
		'AttachmentBacklogService',
		new AttachmentBacklogService(new AttachmentBacklogRecords(input.db))
	);
	const storage = createAttachmentStorage(input);
	return {
		backlog,
		tasks: [
			new AttachmentObjectRemoval(backlog, storage),
			new UploadRetention(
				backlog,
				storage,
				tracedService(
					'MaintenanceProgressService',
					new MaintenanceProgressService(new MaintenanceCursorRecords(input.db))
				),
				{
					...optionalProperty(
						'intervalMs',
						positiveNumberFromEnvironment('UPLOAD_SWEEP_INTERVAL_MS')
					),
					...optionalProperty(
						'maxPerTick',
						positiveNumberFromEnvironment('UPLOAD_SWEEP_MAX_PER_TICK')
					)
				}
			)
		]
	};
};
