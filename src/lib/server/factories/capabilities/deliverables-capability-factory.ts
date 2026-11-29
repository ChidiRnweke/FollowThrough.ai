import { DIAGRAM_ICON_ORIGIN, DRAWIO_ASSET_ORIGINS } from '$lib/models/diagrams';
import { tracedService } from '$lib/server/infrastructure/telemetry/service-boundary';
import type { DateTime } from '$lib/models/workspace';
import type { ActorContext } from '$lib/models/identity';
import type { TemplateAdmissionLimits } from '$lib/models/deliverables';
import { templateAdmissionLimits } from '$lib/server/config';
import {
	WidgetExportService,
	type IWidgetExportService
} from '$lib/services/widgets/export-blocks';
import { WidgetSourceService, type IWidgetSourceService } from '$lib/services/widgets/sources';
import {
	WidgetEvaluationService,
	type IWidgetEvaluationService
} from '$lib/services/widgets/edits';
import type { NoteMarkdownReader } from '$lib/models/note-markdown';
import {
	DocxTemplateStyleReader,
	type TemplateStyleReader
} from '$lib/server/services/deliverables/template-styles';
import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import { PdfDocumentService, type PdfRendering } from '$lib/server/services/deliverables/pdf';
import {
	DiagramRenderingService,
	type DiagramPreviewRendering,
	type DiagramRasterization,
	type DrawioSvgRendering
} from '$lib/server/services/deliverables/diagram-rendering';
import type { Database } from '$lib/server/db';
import type { IAttachmentStorage } from '$lib/server/services/attachments/object-storage';
import { fetchRemoteDataUrl } from '$lib/server/repositories/deliverables/export-images';
import { ArtifactRecords } from '$lib/server/repositories/deliverables/postgres/artifacts';
import { ExportSettingsRecords } from '$lib/server/repositories/deliverables/postgres/export-settings';
import { TemplateRecords } from '$lib/server/repositories/deliverables/postgres/templates';
import {
	DocumentBundleService,
	type DocumentBundlePacker
} from '$lib/server/services/deliverables/bundle';
import { DocxDocumentService, type DocxRenderer } from '$lib/server/services/deliverables/docx';
import { ArtifactFileService, type ArtifactFiles } from '$lib/services/deliverables/artifact-files';
import {
	ExportPreparationService,
	type ExportPreparation
} from '$lib/services/deliverables/export-preparation';
import {
	ExportSettingsRuleService,
	type ExportSettingsRules
} from '$lib/services/deliverables/settings';
import { MermaidThemeService, type MermaidThemeRules } from '$lib/services/diagrams/mermaid-theme';
import {
	createArtifactServices,
	createTemplateServices,
	type ArtifactServices
} from './deliverable-storage-factory';
import type { TemplateStore } from '$lib/server/services/deliverables/templates';

export interface DeliverablesCapabilityInput {
	readonly db: Database;
	readonly storage: IAttachmentStorage;
	readonly now: () => DateTime;
}

export interface DeliverablesCapability {
	readonly exportSettingsRules: ExportSettingsRules;
	readonly artifactFiles: ArtifactFiles;
	readonly templates: TemplateStore;
	readonly templateLimits: TemplateAdmissionLimits;
	readonly templateStorage: IAttachmentStorage;
	readonly templateStyles: TemplateStyleReader;
	readonly artifacts: ArtifactServices;
	readonly artifactStorage: IAttachmentStorage;
	readonly fetchImage: typeof fetchRemoteDataUrl;
	readonly prepareExport: ExportPreparation;
	readonly diagramRenderer: DiagramRasterization & DiagramPreviewRendering & DrawioSvgRendering;
	readonly mermaidThemes: MermaidThemeRules;
	readonly widgetExports: IWidgetExportService;
	readonly widgetSources: IWidgetSourceService;
	readonly widgetEvaluation: IWidgetEvaluationService;
	readonly docxGenerator: DocxRenderer;
	readonly pdfGenerator: PdfRendering;
	readonly zipPacker: DocumentBundlePacker;
	readonly markdownToContent: NoteMarkdownReader;
}
export const createDeliverablesCapability = (
	actor: ActorContext,
	input: DeliverablesCapabilityInput
): DeliverablesCapability => {
	const templateLimits = templateAdmissionLimits();
	return {
		exportSettingsRules: new ExportSettingsRuleService(),
		artifactFiles: new ArtifactFileService(),
		templates: createTemplateServices(
			actor,
			new TemplateRecords(actor, input.db),
			input.now,
			templateLimits
		),
		templateLimits,
		templateStorage: input.storage,
		templateStyles: tracedService(
			'DocxTemplateStyleReader',
			new DocxTemplateStyleReader(templateLimits)
		),
		artifacts: createArtifactServices(
			new ArtifactRecords(actor, input.db),
			new ExportSettingsRecords(actor, input.db)
		),
		artifactStorage: input.storage,
		fetchImage: fetchRemoteDataUrl,
		prepareExport: new ExportPreparationService(),
		diagramRenderer: tracedService(
			'DiagramRenderingService',
			new DiagramRenderingService({ icons: DIAGRAM_ICON_ORIGIN, drawio: DRAWIO_ASSET_ORIGINS })
		),
		mermaidThemes: new MermaidThemeService(),
		widgetExports: new WidgetExportService(),
		widgetSources: new WidgetSourceService(),
		widgetEvaluation: new WidgetEvaluationService(),
		docxGenerator: tracedService('DocxDocumentService', new DocxDocumentService()),
		pdfGenerator: tracedService('PdfDocumentService', new PdfDocumentService()),
		zipPacker: tracedService('DocumentBundleService', new DocumentBundleService()),
		markdownToContent: new NoteMarkdownCodec()
	};
};
