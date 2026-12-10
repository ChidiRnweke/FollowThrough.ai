import { testClock } from '$lib/testing/workspace/fixtures/domain-builders';
import { directTool } from '$lib/testing/agent/fixtures/direct-tool';
import { InMemoryRetrievalProvider } from '$lib/testing/knowledge-search/fakes/in-memory-retrieval-provider';
import { createWidgetRules } from '$lib/factories/widgets/rules';
import { agentPayloadObjectResultSchema } from '$lib/models/agent/payload';
import { widgetTemplates } from '$lib/models/widgets';
import { jsonObjectSchema } from '$lib/server/infrastructure/agents/sdk-tool';
import { NoteMarkdownCodec } from '$lib/infrastructure/notes/markdown';
import { Widgets, type WidgetsDependencies } from '$lib/server/controllers/widgets/controller';
import type { ControllerFactory } from '$lib/server/factories/controller-factory';
import { WidgetLibrary } from '$lib/server/services/widgets/library';
import { WorkspaceCommandRulesService } from '$lib/services/workspace/commands';
import { InMemoryToolRetriever } from '$lib/testing/agent/fakes/in-memory-agent';
import { agentToolResultsFixture } from '$lib/testing/agent/fixtures/tool-results';
import { InMemorySearchRepository } from '$lib/testing/knowledge-search/fakes/in-memory-search';
import { createTestContentIndex as createContentIndex } from '$lib/testing/knowledge-search/fixtures/content-index';
import { InMemoryNoteRepository } from '$lib/testing/notes/fakes/in-memory-note-repositories';
import { InMemoryProjectRepository } from '$lib/testing/projects/fakes/in-memory-project-repository';
import { testTokenizer } from '$lib/testing/tokenization/fixtures/tokenizer';
import { InMemoryWidgetRepository } from '$lib/testing/widgets/fakes/in-memory-widget-repository';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { memberSyntaxGuide, topicGuide } from '$lib/testing/widgets/fixtures/guides';
import { WidgetSourceService } from '$lib/services/widgets/sources';
import { capabilityDependencies } from '$lib/testing/workspace/fakes/dependency-builder';
import { InMemoryTransactionRunner } from '$lib/testing/workspace/fakes/in-memory-transaction';
import {
	projectBuilder,
	testActor,
	testConversationId,
	testProjectId,
	testProvenanceId
} from '$lib/testing/workspace/fixtures/domain-builders';
import { describe, expect, it } from 'vitest';
import { createAgentToolSurface } from '$lib/testing/agent/fixtures/tool-surface';
const noteMarkdown = new NoteMarkdownCodec();

import { NoteReferenceService } from '$lib/services/notes/references';
const noteReferences = new NoteReferenceService();

const setup = () => {
	const repository = new InMemoryWidgetRepository(testActor());
	repository.widgets = [widgetBuilder()];
	const projects = new InMemoryProjectRepository(testActor());
	projects.projects = [projectBuilder()];
	const library = new WidgetLibrary(
		testActor(),
		repository,
		projects,
		new InMemoryNoteRepository(testActor())
	);
	const embeddings = new InMemoryRetrievalProvider();
	const index = createContentIndex(new InMemorySearchRepository(testActor()), embeddings.model);
	const controller = new Widgets(
		testActor(),
		new WorkspaceCommandRulesService(),
		capabilityDependencies<WidgetsDependencies>({
			now: testClock,
			...agentToolResultsFixture(),
			...createWidgetRules(),
			widgetReader: library,
			widgetLister: library,
			widgetWriter: library,
			widgetIndexer: index,
			widgetSources: new WidgetSourceService(),
			// Reached only for a widget that reads the project's work; unreachable here.
			todoLister: {
				list: async () => {
					throw new Error('The todo store did not answer');
				}
			},
			noteLister: { list: async () => [] },
			transactionRunner: new InMemoryTransactionRunner([repository])
		})
	);
	const tools = createAgentToolSurface(
		testTokenizer,
		capabilityDependencies<ControllerFactory>({ widgets: () => controller }),
		'auto_accept',
		{
			provenanceId: testProvenanceId(),
			input: { conversationId: testConversationId(), prompt: 'Tick the first step' },
			model: 'openai/gpt-5.6'
		},
		{ completed: async () => {} },
		new InMemoryToolRetriever(),
		{ isEnabled: () => true }
	);
	const tool = (name: string) => {
		const definition = tools.definitions().find((candidate) => candidate.name === name);
		return directTool(definition);
	};
	return { repository, tool };
};

const tickFirst = JSON.stringify([{ op: 'replace', path: '/items/0/done', value: true }]);

describe('agent widget tools', () => {
	it('save a data edit through the shared edit rule', async () => {
		const { repository, tool } = setup();
		await tool('edit_widget_data')
			.prepare({ widgetId: testWidgetId(), expectedDataRevision: 1, patch: tickFirst })
			.execute(new AbortController().signal);
		expect(repository.widgets[0]?.data.items).toEqual([
			{ id: 'first', label: 'First step', done: true },
			{ id: 'second', label: 'Second step', done: false },
			{ id: 'third', label: 'Third step', done: false }
		]);
	});
	it('refuse a layout the catalog rejects, naming the problem for the model', async () => {
		const { tool } = setup();
		await expect(
			tool('edit_widget_layout')
				.prepare({
					widgetId: testWidgetId(),
					expectedLayoutRevision: 1,
					patch: JSON.stringify([{ op: 'replace', path: '/elements/item/type', value: 'Iframe' }])
				})
				.execute(new AbortController().signal)
		).rejects.toThrow('Iframe is not in the widget catalog');
	});
	it('refuse a stale data revision, telling the model to read again', async () => {
		const { tool } = setup();
		await expect(
			tool('edit_widget_data')
				.prepare({ widgetId: testWidgetId(), expectedDataRevision: 4, patch: tickFirst })
				.execute(new AbortController().signal)
		).rejects.toThrow('Read it again and retry');
	});
	it('refuse a patch that is not JSON', async () => {
		const { tool } = setup();
		await expect(
			tool('edit_widget_data')
				.prepare({ widgetId: testWidgetId(), expectedDataRevision: 1, patch: '[{op:' })
				.execute(new AbortController().signal)
		).rejects.toThrow('patch is not valid JSON');
	});
	it('publish strict JSON Schema parameters, which a string patch makes possible', () => {
		const { tool } = setup();
		expect(() => jsonObjectSchema(tool('edit_widget_layout').parameters)).not.toThrow();
	});
	const createLaunch = async () => {
		const { repository, tool } = setup();
		const output = await tool('create_widget')
			.prepare({
				title: 'Launch',
				projectId: testProjectId(),
				layout: JSON.stringify(widgetTemplates.checklist.layout),
				data: JSON.stringify(widgetTemplates.checklist.data)
			})
			.execute(new AbortController().signal);
		const read = agentPayloadObjectResultSchema.parse(output);
		const embed = read.kind === 'valid' ? read.value.embed : null;
		return {
			embed: typeof embed === 'string' ? embed : '',
			created: repository.widgets.find((widget) => widget.title === 'Launch')
		};
	};
	it('create a widget from JSON strings and return a line that embeds it in a note', async () => {
		const { embed, created } = await createLaunch();
		const note = noteMarkdown.read(`Plan\n\n${embed}\n`);
		expect(noteReferences.widgets([note])).toEqual([created?.id]);
	});
	// The agent inserts the line inside edit_note's JSON arguments; a double quote it forgets to
	// escape there fails the whole run as malformed tool arguments.
	it('return an embed line with no double quote to escape', async () => {
		const { embed } = await createLaunch();
		expect(embed).toMatch(/^:::widgetNode \{widgetId='[^"]+'\} :::$/);
	});
	it('refuse to create a widget whose layout names an uncataloged component', async () => {
		const { tool } = setup();
		await expect(
			tool('create_widget')
				.prepare({
					title: 'Frame',
					projectId: testProjectId(),
					layout: JSON.stringify({
						root: 'x',
						elements: { x: { type: 'Iframe', props: {}, children: [] } }
					}),
					data: '{}'
				})
				.execute(new AbortController().signal)
		).rejects.toThrow('Iframe is not in the widget catalog');
	});
	// The production guide read `/derived/topic.rows`: saved, and shown blank.
	it('refuse to create a widget whose reads find nothing, naming the pointer they meant', async () => {
		const { tool } = setup();
		await expect(
			tool('create_widget')
				.prepare({
					title: 'Support guide',
					projectId: testProjectId(),
					layout: JSON.stringify(memberSyntaxGuide.layout),
					data: JSON.stringify(memberSyntaxGuide.data)
				})
				.execute(new AbortController().signal)
		).rejects.toThrow(
			'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows` (at /layout/elements/steps/props/rows)'
		);
	});
	// Seen live: `"children":[]}}},"derived"`, one brace too many, reported only as a position.
	it('quote the text around a JSON error and say the outer object already closed', async () => {
		const { tool } = setup();
		await expect(
			tool('create_widget')
				.prepare({
					title: 'Guide',
					projectId: testProjectId(),
					layout:
						'{"root":"a","elements":{"a":{"type":"Text","props":{"text":"Hi"},"children":[]}}},"derived":{}}',
					data: '{}'
				})
				.execute(new AbortController().signal)
		).rejects.toThrow(
			'layout is not valid JSON at character 82: …","props":{"text":"Hi"},"children":[]}}} ⟨here⟩ ,"derived":{}}. The outer object closes before this point: a `}` or `]` too many comes before it.'
		);
	});
	// An agent cannot open the widget it wrote; the result tells it what a person sees.
	it('say what a created widget shows, element by element', async () => {
		const { tool } = setup();
		const output = await tool('create_widget')
			.prepare({
				title: 'Support guide',
				projectId: testProjectId(),
				layout: JSON.stringify(topicGuide.layout),
				data: JSON.stringify(topicGuide.data)
			})
			.execute(new AbortController().signal);
		expect(JSON.parse(JSON.stringify(output)).shows).toEqual([
			'guide (Card): Support guide',
			'picker (Select): Topic: Returns (1 of 2)',
			'name (Heading): Returns',
			'purpose (Text): Take a bike back within 30 days.',
			'steps (Table): 2 rows; first: Check the order date | Desk'
		]);
	});
	// A stored widget may predate write-time inspection; a data edit still saves, and says why
	// it shows blanks.
	it('report the faults of a stored widget after a data edit, which still saves', async () => {
		const { repository, tool } = setup();
		repository.widgets = [widgetBuilder({ ...memberSyntaxGuide })];
		const output = await tool('edit_widget_data')
			.prepare({
				widgetId: testWidgetId(),
				expectedDataRevision: 1,
				patch: JSON.stringify([{ op: 'replace', path: '/focus', value: 'repairs' }])
			})
			.execute(new AbortController().signal);
		expect(JSON.parse(JSON.stringify(output)).problems).toEqual([
			'`/derived/topic.purpose` finds nothing; `$state` takes a JSON pointer: `/derived/topic/purpose`',
			'`/derived/topic.rows` finds nothing; `$state` takes a JSON pointer: `/derived/topic/rows`'
		]);
	});
	// The report is read after the widget is saved. A tool that failed there would tell the agent
	// to try again, and the retry would make a second widget.
	it('return the saved widget when what it shows cannot be read, and make no second one', async () => {
		const { repository, tool } = setup();
		const output = await tool('create_widget')
			.prepare({
				title: 'Dashboard',
				projectId: testProjectId(),
				layout: JSON.stringify(widgetTemplates.dashboard.layout),
				data: JSON.stringify(widgetTemplates.dashboard.data)
			})
			.execute(new AbortController().signal);
		const read = JSON.parse(JSON.stringify(output));
		expect({
			saved: repository.widgets.filter((widget) => widget.title === 'Dashboard').length,
			widgetId: typeof read.widgetId,
			report: read.report
		}).toEqual({
			saved: 1,
			widgetId: 'string',
			report:
				'The widget is saved, but what it shows could not be read: The todo store did not answer. Do not create it again; read it with read_widget.'
		});
	});
	// Reading a widget makes nothing, so its report must not speak of creating one again.
	it('say on a read that what the widget shows could not be read, and nothing of creating it', async () => {
		const { repository, tool } = setup();
		repository.widgets = [widgetBuilder({ ...widgetTemplates.dashboard })];
		const output = await tool('read_widget')
			.prepare({ widgetId: testWidgetId() })
			.execute(new AbortController().signal);
		expect(JSON.parse(JSON.stringify(output)).report).toBe(
			'What this widget shows could not be read: The todo store did not answer.'
		);
	});
	it('give the agent the catalog it must write to', async () => {
		const { tool } = setup();
		const output = await tool('read_widget_catalog')
			.prepare({})
			.execute(new AbortController().signal);
		expect(JSON.stringify(output)).toContain('### Checkbox');
	});
	it('publish strict JSON Schema parameters for creation', () => {
		const { tool } = setup();
		expect(() => jsonObjectSchema(tool('create_widget').parameters)).not.toThrow();
	});
});
