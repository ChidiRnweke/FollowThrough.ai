import { testClock } from '$lib/testing/workspace/fixtures/domain-builders';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import type { Url } from '$lib/models/references';
import type { DateTime } from '$lib/models/workspace';
import {
	noteRecordSchema,
	projectRecordSchema,
	resourceDataSchemas,
	type WorkspaceRecord
} from '$lib/models/workspace-records';
import { createReferenceServices } from '$lib/server/factories/capabilities/references-capability-factory';
import { createRelationshipServices } from '$lib/server/factories/capabilities/relationships-capability-factory';
import { createSuggestionServices } from '$lib/server/factories/capabilities/suggestions-capability-factory';
import { NoteArchiveImportService } from '$lib/server/services/notes/import';
import { NotePatchPreparationService } from '$lib/server/services/notes/patches';
import { NoteRevisionComparisonService } from '$lib/server/services/notes/revision-diff';
import { SelectionOrigins } from '$lib/server/services/notes/selection-origin';
import { NoteEditingService as NoteEditingRulesService } from '$lib/services/notes/editing';
import { NoteLifecycleService as NoteLifecycleRulesService } from '$lib/services/notes/lifecycle';
import { NotePresentationService } from '$lib/services/notes/presentation';
import { NoteReferenceService } from '$lib/services/notes/references';
import { NoteEmbedService } from '$lib/services/notes/embeds';
import { DrawioEmbedRuleService } from '$lib/services/diagrams/embeds';
import { DiagramLibraryService } from '$lib/server/services/diagrams/library';
import { InMemoryProjectRepository } from '$lib/testing/projects/fakes/in-memory-project-repository';
import { noteViewFixture } from '$lib/testing/notes/fixtures/view';
import { NoteSectionNumberingService } from '$lib/services/notes/section-numbering';
import { NoteTextSearchService } from '$lib/services/notes/text-search';
import { ProvenancePresentationService } from '$lib/services/provenance/presentation';
import { ReferencePresentationService } from '$lib/services/references/presentation';
import { BacklinkPresentationService } from '$lib/services/relationships/presentation';
import { SuggestionPresentationService } from '$lib/services/suggestions/presentation';
import { TodoPresentationService } from '$lib/services/todos/presentation';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import { InMemoryUserPreferencesRepository } from '$lib/testing/identity/fakes/in-memory-user-preferences';
import { InMemoryNoteContent } from '$lib/testing/notes/fakes/in-memory-content';
import {
	InMemoryAnchorRepository,
	InMemoryNoteRepository
} from '$lib/testing/notes/fakes/in-memory-note-repositories';
import { InMemoryProjects } from '$lib/testing/projects/fakes/in-memory-projects';
import { InMemoryProvenanceRepository } from '$lib/testing/provenance/fakes/in-memory-provenance-repository';
import {
	InMemoryDiagramRepository,
	InMemoryReferenceRepository,
	InMemoryRelationshipRepository
} from '$lib/testing/skills/fakes/in-memory-artifact-repositories';
import { InMemorySuggestionRepository } from '$lib/testing/suggestions/fakes/in-memory-suggestion-repository';
import { InMemoryTodos } from '$lib/testing/todos/fakes/in-memory-todos';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import {
	diagramBuilder,
	drawioDiagramBuilder,
	madeFromNote,
	madeInStudio,
	noteBuilder,
	projectBuilder,
	testActor,
	testDiagramId,
	testNoteId,
	testNow,
	testProjectId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { describe, expect, it } from 'vitest';
import { Notes, type NotesDependencies } from './controller';

describe('note view assembly', () => {
	it('assembles matching note details and proposal source context from downloaded and server records', async () => {
		const actor = testActor();
		const text = 'Review the architecture.';
		const note = noteBuilder({
			plainText: text,
			document: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
		});
		const target = noteBuilder({ id: testNoteId(2), title: 'Related note' });
		const notes = new InMemoryNoteRepository(actor);
		notes.notes = [note, target];
		const content = new InMemoryNoteContent(actor);
		content.notes = notes.notes;
		const projects = new InMemoryProjects(actor);
		projects.projects = [projectBuilder()];
		const anchors = new InMemoryAnchorRepository(actor);
		const provenance = new InMemoryProvenanceRepository(actor);
		const graph = createRelationshipServices(
			actor,
			new InMemoryRelationshipRepository(actor),
			notes,
			anchors,
			provenance,
			testClock
		);
		const library = createReferenceServices(
			actor,
			new InMemoryReferenceRepository(actor),
			notes,
			anchors,
			provenance,
			testClock
		);
		const relationship = await graph.creator
			.createWithChange({
				sourceNoteId: note.id,
				targetNoteId: target.id,
				kind: 'mentions'
			})
			.then((change) => change.after);
		const reference = await library.creator.create({
			noteId: note.id,
			title: 'Source',
			url: 'https://example.com' as Url,
			tier: 'official',
			relevanceNote: 'Explains the note'
		});
		const todos = new InMemoryTodos(actor);
		const suggestions = createSuggestionServices(
			actor,
			new InMemorySuggestionRepository(actor),
			notes,
			provenance,
			anchors,
			{ now: testClock }
		);
		const origins = new SelectionOrigins(actor, notes, anchors, provenance);
		const source = await origins.resolve({
			noteId: note.id,
			revision: note.currentRevision,
			from: 0,
			to: note.plainText.length,
			text: note.plainText
		});
		const origin = await origins.record(source, {
			producerKind: 'pipeline',
			producerName: 'Extract Promises',
			pipeline: 'extract_promises',
			metadata: {}
		});
		const proposal = await suggestions.creator.createFromSelection(origin, {
			kind: 'todo',
			payload: { title: 'Review the architecture', responsibility: 'mine' }
		});
		const controller = new Notes(
			actor,
			new BacklinkPresentationService(),
			new ReferencePresentationService(),
			new WorkspaceCommandRulesService(),
			new ProvenancePresentationService(),
			capabilityDependencies<NotesDependencies>({
				...agentToolResultsFixture(),
				archiveImport: new NoteArchiveImportService(),
				patchPreparation: new NotePatchPreparationService(),
				revisionComparison: new NoteRevisionComparisonService(),
				todoPresentation: new TodoPresentationService(),
				textSearch: new NoteTextSearchService(),
				noteReferences: new NoteReferenceService(),
				noteEmbeds: new NoteEmbedService(),
				drawioEmbeds: new DrawioEmbedRuleService(),
				sections: new NoteSectionNumberingService(),
				noteCreationRules: new NoteLifecycleRulesService(),
				noteTrashRules: new NoteLifecycleRulesService(),
				notePublicationRules: new NoteLifecycleRulesService(),
				noteEditingRules: new NoteEditingRulesService(),
				notePresentation: new NotePresentationService(),
				suggestionPresentation: new SuggestionPresentationService(),
				noteLibrary: content,
				projectReader: projects,
				userPreferences: new InMemoryUserPreferencesRepository(actor),
				relationshipReader: graph.reader,
				referenceReader: library.reader,
				diagramReader: new DiagramLibraryService(
					actor,
					new InMemoryDiagramRepository(actor),
					notes,
					anchors,
					provenance,
					new InMemoryProjectRepository(actor),
					testClock
				),
				todoLister: todos,
				todoContextReader: todos,
				suggestionReader: suggestions.reader,
				suggestionExpirer: suggestions.expirer
			})
		);
		const records = [
			{ type: 'suggestions', value: resourceDataSchemas.suggestions.parse(proposal) },
			{ type: 'provenance', value: resourceDataSchemas.provenance.parse(origin.provenance) },
			{ type: 'source_anchors', value: resourceDataSchemas.source_anchors.parse(origin.anchor) },
			...notes.notes.map((value) => ({
				type: 'notes' as const,
				value: noteRecordSchema.parse(value)
			})),
			{ type: 'projects', value: projectRecordSchema.parse(projects.projects[0]) },
			{
				type: 'note_relationships',
				value: resourceDataSchemas.note_relationships.parse(relationship)
			},
			{
				type: 'references',
				value: resourceDataSchemas.references.parse({ ...reference, projectId: note.projectId })
			}
		] satisfies WorkspaceRecord[];
		const downloaded = createWorkspaceViews(
			new Map(records.map((record) => [JSON.stringify([record.type, record.value.id]), record]))
		);
		expect(downloaded.note(note.id)?.view).toEqual(await controller.get({ noteId: note.id }));
	});
});

describe("a note view's diagrams", () => {
	// The in-app note and `get_note` read the same view; they must list the same diagrams.
	it('lists the same diagrams on the server as on the device: made from the note, or embedded and in its project', async () => {
		const generated = diagramBuilder(madeFromNote(), {
			createdAt: '2026-07-10T09:00:00.000Z' as DateTime
		});
		const studio = drawioDiagramBuilder(madeInStudio, { id: testDiagramId(2) });
		const trashed = drawioDiagramBuilder(madeInStudio, {
			id: testDiagramId(3),
			archivedAt: testNow
		});
		const elsewhere = drawioDiagramBuilder(madeInStudio, {
			id: testDiagramId(4),
			projectId: testProjectId(2)
		});
		const note = noteBuilder({
			document: {
				type: 'doc',
				content: [studio, trashed, elsewhere, studio].map((diagram) => ({
					type: 'drawio' as const,
					attrs: { diagramId: diagram.id }
				}))
			}
		});
		const fixture = noteViewFixture(note);
		fixture.diagrams.diagrams = [generated, studio, trashed, elsewhere];
		const records = [
			{ type: 'notes', value: noteRecordSchema.parse(note) },
			{ type: 'projects', value: projectRecordSchema.parse(projectBuilder()) },
			...fixture.diagrams.diagrams.map((value) => ({
				type: 'diagrams' as const,
				value: resourceDataSchemas.diagrams.parse(value)
			}))
		] satisfies WorkspaceRecord[];
		const downloaded = createWorkspaceViews(
			new Map(records.map((record) => [JSON.stringify([record.type, record.value.id]), record]))
		);
		const server = (await fixture.controller.get({ noteId: note.id })).diagrams;
		expect({
			server: server.map((diagram) => diagram.id),
			device: downloaded.note(note.id)?.view.diagrams.map((diagram) => diagram.id)
		}).toEqual({ server: [generated.id, studio.id], device: [generated.id, studio.id] });
	});
});
