import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../../routes/layout.css';
import { widgetTemplates } from '$lib/models/widgets';
import type { NoteId } from '$lib/models/notes';
import type { ProjectId } from '$lib/models/projects';
import type { AgentPayloadObject } from '$lib/models/agent/payload';
import type { ChatToolActivity } from '$lib/stores/agent/chat-tools';
import {
	noteBuilder,
	projectBuilder,
	shellContextBuilder
} from '$lib/testing/workspace/fixtures/domain-builders';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import ToolApprovalCard from './tool-approval-card.svelte';
import ToolApprovalGroup from './tool-approval-group.svelte';
import WidgetApproval from './widget-approval.svelte';
import { approvalPreview, type WidgetApprovalChange } from './tool-approval-preview';
import { createWorkspaceViews } from '$lib/factories/workspace/views';
import { recordingNoteBodies } from '$lib/testing/agent/fixtures/note-bodies';

/** No diagrams: these calls embed none. */
const drawioEmbeds = createWorkspaceViews(new Map());
const noteBodies = recordingNoteBodies().bodies;

const PROJECT_ID = 'e0d3f07c-460b-40c3-9b8c-a8dc00ddc565' as ProjectId;
const NOTE_ID = '9e8e1812-0a7c-474d-96e4-65c5b60b3f75' as NoteId;

const shell = shellContextBuilder({
	projects: [projectBuilder({ id: PROJECT_ID, name: 'Household finances' })],
	noteTree: [noteBuilder({ id: NOTE_ID, title: 'Planning note', projectId: PROJECT_ID })]
});

const pending = (
	args: AgentPayloadObject,
	callId = '00000000-0000-4000-8000-0000000000aa'
): ChatToolActivity => ({
	callId,
	source: 'catalog',
	name: 'create_widget',
	arguments: args,
	status: 'approval_required'
});

const savingsProposal = pending({
	title: 'Savings simulator',
	projectId: PROJECT_ID,
	noteId: NOTE_ID,
	layout: JSON.stringify(widgetTemplates.savings.layout),
	data: JSON.stringify(widgetTemplates.savings.data)
});

const timelineProposal = pending({
	title: 'Critical-path simulator',
	projectId: PROJECT_ID,
	layout: JSON.stringify({
		root: 'a',
		elements: { a: { type: 'Timeline', props: {}, children: [] } }
	}),
	data: '{}'
});

/** A recording of the messages a reader sent back with "Reject and ask again". */
const askedAgain = () => {
	const messages: string[] = [];
	return { messages, onaskagain: (message: string) => void messages.push(message) };
};

const renderCard = (tool: ChatToolActivity, onaskagain = (_: string) => {}) =>
	render(ToolApprovalCard, {
		tool,
		shell,
		drawioEmbeds,
		noteBodies,
		onapprove: () => {},
		onreject: () => {},
		onaskagain
	});

const top = (element: Element) => element.getBoundingClientRect().top;

/** A CSS colour as the browser paints it, [r, g, b, a] in 0–255 and 0–1. */
const rgba = (color: string): string => {
	const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
	context.fillStyle = color;
	context.fillRect(0, 0, 1, 1);
	return [...context.getImageData(0, 0, 1, 1).data].join(',');
};

/** WCAG contrast of an element's text against the first opaque background behind it. */
const contrast = (element: Element): number => {
	const channels = (color: string) => rgba(color).split(',').map(Number);
	let background = [255, 255, 255, 255];
	for (let at: Element | null = element; at; at = at.parentElement) {
		const fill = channels(getComputedStyle(at).backgroundColor);
		if (fill[3] === 255) {
			background = fill;
			break;
		}
	}
	const luminance = ([r, g, b]: number[]) =>
		[r!, g!, b!]
			.map((value) => value / 255)
			.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
			.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
	const [lighter, darker] = [
		luminance(channels(getComputedStyle(element).color)),
		luminance(background)
	].sort((left, right) => right - left);
	return (lighter! + 0.05) / (darker! + 0.05);
};

describe('A widget proposal in the chat', () => {
	it('keeps Approve and Reject beside the name, with the widget behind a disclosure', async () => {
		const screen = await renderCard(savingsProposal);
		const statement = screen.getByText('Create widget', { exact: true }).element();
		const approve = screen.getByRole('button', { name: 'Approve', exact: true }).element();
		const gap = top(approve) - top(statement);
		const widgetBefore = screen.container.querySelector('[data-slot="widget-view"]');
		await screen.getByRole('button', { name: 'Preview' }).click();
		await expect.element(screen.getByText('Starting amount')).toBeVisible();
		expect({ gap: gap < 120, widgetBefore }).toEqual({ gap: true, widgetBefore: null });
	});

	it('says what the widget holds and where it goes', async () => {
		const screen = await renderCard(savingsProposal);
		await expect.element(screen.getByText('Create widget', { exact: true })).toBeVisible();
		await expect
			.element(screen.getByText('4 inputs, 2 figures, a chart and a table', { exact: true }))
			.toBeVisible();
		await expect
			.element(screen.getByText('Goes into Planning note · Household finances', { exact: true }))
			.toBeVisible();
	});

	it('names the project of a widget that is not meant for a note', async () => {
		const screen = await renderCard(
			pending({
				title: 'Savings simulator',
				projectId: PROJECT_ID,
				layout: JSON.stringify(widgetTemplates.savings.layout),
				data: JSON.stringify(widgetTemplates.savings.data)
			})
		);
		await expect
			.element(screen.getByText('Saved in Household finances · Not in a note yet', { exact: true }))
			.toBeVisible();
	});
});

describe('A widget proposal the check accepts but notices something about', () => {
	it('says what would show wrong without opening the preview', async () => {
		const screen = await renderCard(
			pending({
				title: 'Reading list',
				projectId: PROJECT_ID,
				layout: JSON.stringify({
					root: 'card',
					elements: {
						card: { type: 'Card', props: {}, children: ['heading', 'note'] },
						heading: { type: 'Heading', props: { text: { $state: '/title' } }, children: [] },
						note: { type: 'Text', props: { text: 'Three books a month.' }, children: [] }
					}
				}),
				data: JSON.stringify({ title: '' })
			})
		);
		await expect.element(screen.getByText('heading shows no text.', { exact: true })).toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Approve', exact: true }))
			.toBeEnabled();
	});
});

describe('A refused widget proposal', () => {
	it('offers no Approve and gives the reason in plain words', async () => {
		const screen = await renderCard(timelineProposal);
		await expect
			.element(
				screen.getByText(
					"The agent's widget uses “Timeline”, which widgets cannot show yet, so it cannot be added as written.",
					{ exact: true }
				)
			)
			.toBeVisible();
		await expect.element(screen.getByText('Not created', { exact: true })).toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Approve', exact: true }))
			.not.toBeInTheDocument();
	});

	// A refusal is not the live thing: its verb is neutral ink, never the teal of a pending change,
	// and it stays readable on the chat in both themes.
	it.each(['light', 'dark'])('says Not created in neutral ink, not teal (%s)', async (theme) => {
		document.documentElement.classList.toggle('dark', theme === 'dark');
		const refusal = await renderCard(timelineProposal);
		const proposal = await renderCard(savingsProposal);
		const verb = refusal.getByText('Not created', { exact: true }).element();
		const pending = proposal.getByText('Create widget', { exact: true }).element();
		const result = {
			sameAsPending: rgba(getComputedStyle(verb).color) === rgba(getComputedStyle(pending).color),
			contrast: contrast(verb) >= 4.5
		};
		document.documentElement.classList.remove('dark');
		expect(result).toEqual({ sameAsPending: false, contrast: true });
	});

	it("keeps the check's own words behind a disclosure", async () => {
		const screen = await renderCard(timelineProposal);
		const raw = '/layout/elements/a/type: Timeline is not in the widget catalog';
		await expect.element(screen.getByText(raw)).not.toBeInTheDocument();
		await screen.getByRole('button', { name: 'What the check found' }).click();
		await expect.element(screen.getByText(raw)).toBeVisible();
	});

	it("rejects and asks again with the check's findings for the agent", async () => {
		const recorder = askedAgain();
		const screen = await renderCard(timelineProposal, recorder.onaskagain);
		await screen.getByRole('button', { name: 'Reject and ask again' }).click();
		expect(recorder.messages).toEqual([
			[
				'The widget check refused this widget before the user could approve it. What the check found:',
				'/layout/elements/a/type: Timeline is not in the widget catalog',
				'Fix these problems and propose the widget again.'
			].join('\n')
		]);
	});

	it('keeps a quiet way to approve a create anyway, since this tab may be wrong about the catalog', async () => {
		const approvals: string[] = [];
		const screen = await render(ToolApprovalCard, {
			drawioEmbeds,
			noteBodies,
			tool: timelineProposal,
			shell,
			onapprove: () => void approvals.push('approved'),
			onreject: () => {},
			onaskagain: () => {}
		});
		await screen.getByRole('button', { name: 'What the check found' }).click();
		await screen.getByRole('button', { name: 'Approve anyway' }).click();
		expect(approvals).toEqual(['approved']);
	});
});

/**
 * The server decides; the browser only predicts. One proposal the browser refuses must not
 * hold back the other changes of its bundle, and the agent must learn which call it was.
 */
describe('Turning a refused proposal down', () => {
	it('can be done without asking the agent again', async () => {
		const decisions: string[] = [];
		const screen = await render(ToolApprovalCard, {
			drawioEmbeds,
			noteBodies,
			tool: timelineProposal,
			shell,
			onapprove: () => {},
			onreject: () => void decisions.push('rejected'),
			onaskagain: () => void decisions.push('asked again')
		});
		await screen.getByRole('button', { name: 'Reject', exact: true }).click();
		expect(decisions).toEqual(['rejected']);
	});
});

describe('A bundle that holds a refused widget proposal', () => {
	const todos: ChatToolActivity = {
		callId: 'todos-call',
		source: 'catalog',
		name: 'create_todos',
		arguments: { projectId: PROJECT_ID, todos: [{ title: 'Pay rent' }] },
		status: 'approval_required'
	};
	const bundle = (onaskagain: (message: string) => void) =>
		render(ToolApprovalGroup, {
			drawioEmbeds,
			noteBodies,
			tools: [todos, { ...timelineProposal, callId: 'widget-call' }],
			shell,
			onapprove: () => {},
			onreject: () => {},
			onaskagain
		});

	it('still lets the person approve the rest of the bundle', async () => {
		const screen = await bundle(() => {});
		await expect.element(screen.getByText('Not created', { exact: true })).toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Approve all (2) · 1 did not pass the check' }))
			.toBeEnabled();
	});

	// "Approve all (3)" said nothing of a card the check refuses. This tab only predicts the
	// refusal, so the label says the card did not pass the check, not that the server will refuse it.
	it('says on its Approve that a change did not pass the check here', async () => {
		const screen = await render(ToolApprovalGroup, {
			drawioEmbeds,
			noteBodies,
			tools: [
				todos,
				{ ...savingsProposal, callId: 'savings-call' },
				{ ...timelineProposal, callId: 'widget-call' }
			],
			shell,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect
			.element(screen.getByRole('button', { name: 'Approve all (3) · 1 did not pass the check' }))
			.toBeVisible();
	});

	it('rejects all and asks again, naming the call the check refused', async () => {
		const recorder = askedAgain();
		const screen = await bundle(recorder.onaskagain);
		await screen.getByRole('button', { name: 'Reject all and ask again' }).click();
		expect(recorder.messages).toEqual([
			[
				'The user rejected all 2 calls in this group so that you can propose them again.',
				'The widget check refused call widget-call (create_widget “Critical-path simulator”) before the user could approve it. What the check found:',
				'/layout/elements/a/type: Timeline is not in the widget catalog',
				'Fix these problems and propose the widget again.',
				'The other calls were rejected only because they came in the same group.'
			].join('\n')
		]);
	});
});

describe('A widget layout edit', () => {
	const loan = widgetBuilder({
		id: testWidgetId(),
		title: 'Mortgage - 25 years',
		layout: widgetTemplates.loan.layout,
		data: widgetTemplates.loan.data
	});
	const render_ = (patch: readonly object[]) => {
		const preview = approvalPreview(
			'edit_widget_layout',
			{ widgetId: loan.id, expectedLayoutRevision: 1, patch: JSON.stringify(patch) },
			{ kind: 'widget', widget: loan, saved: loan }
		);
		if (preview.kind !== 'widget' || preview.change.kind !== 'edited')
			throw new Error('The loan layout edit must apply');
		return render(WidgetApproval, {
			change: preview.change,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
	};

	// The old side of a title that read the data is a description of what it read, not a value
	// that is replaced, so it is not struck through; a literal old value is.
	it('strikes through a literal old value, and shows a worded one plain', async () => {
		const worded = await render_([
			{ op: 'replace', path: '/elements/card/props/title', value: 'Mortgage payoff' }
		]);
		const words = worded.getByText('the value of “title” in the data', { exact: true });
		await expect.element(words).toBeVisible();
		const struckWords = words.element().closest('del') !== null;
		worded.unmount();
		const literal = await render_([
			{ op: 'replace', path: '/elements/amount/props/label', value: 'Amount borrowed' }
		]);
		const old = literal.getByText('Loan amount', { exact: true });
		await expect.element(old).toBeVisible();
		expect({ struckWords, struckLiteral: old.element().closest('del') !== null }).toEqual({
			struckWords: false,
			struckLiteral: true
		});
	});
	it('shows plain, not struck through, what a removed setting read', async () => {
		const screen = await render_([{ op: 'remove', path: '/elements/card/props/title' }]);
		const words = screen.getByText('the value of “title” in the data', { exact: true });
		await expect.element(words).toBeVisible();
		expect(words.element().closest('del')).toBeNull();
	});
});

describe('A widget data edit', () => {
	const savings = widgetBuilder({
		id: testWidgetId(),
		title: 'Savings simulator',
		layout: widgetTemplates.savings.layout,
		data: widgetTemplates.savings.data
	});
	const preview = approvalPreview(
		'edit_widget_data',
		{
			widgetId: savings.id,
			expectedDataRevision: 1,
			patch: JSON.stringify([
				{ op: 'replace', path: '/monthly', value: 400 },
				{ op: 'replace', path: '/years', value: 15 }
			])
		},
		{ kind: 'widget', widget: savings, saved: savings }
	);
	const change = (): Exclude<WidgetApprovalChange, { kind: 'unavailable' }> => {
		if (preview.kind !== 'widget' || preview.change.kind !== 'edited')
			throw new Error('The savings edit must apply');
		return preview.change;
	};
	const renderEdit = () =>
		render(WidgetApproval, {
			change: change(),
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});

	it('lists each changed value by its label, old and new, instead of two whole widgets', async () => {
		const screen = await renderEdit();
		const rows = [...screen.container.querySelectorAll('li')].map((row) =>
			row.textContent?.replace(/\s+/g, ' ').trim()
		);
		expect({
			rows,
			widgets: screen.container.querySelectorAll('[data-slot="widget-view"]').length
		}).toEqual({
			rows: ['Monthly deposit 250 → becomes 400', 'Years 20 → becomes 15'],
			widgets: 0
		});
	});

	it('shows the proposed widget, worked out from the new values, and the current one on request', async () => {
		const screen = await renderEdit();
		await screen.getByRole('button', { name: 'Before and after' }).click();
		await expect
			.element(screen.getByRole('spinbutton', { name: 'Monthly deposit' }))
			.toHaveValue(400);
		await screen.getByRole('radio', { name: 'Before' }).click();
		await expect
			.element(screen.getByRole('spinbutton', { name: 'Monthly deposit' }))
			.toHaveValue(250);
	});

	it('shows at most five changed values in the block and counts the rest, all of them one click away', async () => {
		const many = widgetBuilder({
			title: 'Budget',
			layout: {
				root: 'card',
				elements: {
					card: {
						type: 'Card',
						props: {},
						children: Array.from({ length: 9 }, (_, index) => `field${index}`)
					},
					...Object.fromEntries(
						Array.from({ length: 9 }, (_, index) => [
							`field${index}`,
							{
								type: 'NumberInput',
								props: { label: `Line ${index + 1}`, value: { $bindState: `/line${index}` } },
								children: []
							}
						])
					)
				}
			},
			data: Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`line${index}`, 1]))
		});
		const bulk = approvalPreview(
			'edit_widget_data',
			{
				widgetId: many.id,
				expectedDataRevision: 1,
				patch: JSON.stringify(
					Array.from({ length: 9 }, (_, index) => ({
						op: 'replace',
						path: `/line${index}`,
						value: 2
					}))
				)
			},
			{ kind: 'widget', widget: many, saved: many }
		);
		if (bulk.kind !== 'widget' || bulk.change.kind !== 'edited') throw new Error('Must apply');
		const screen = await render(WidgetApproval, {
			change: bulk.change,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		const shown = () =>
			[...screen.container.querySelectorAll('[aria-label="What changes"] li')].length;
		const compact = shown();
		await expect.element(screen.getByText('and 4 more values', { exact: true })).toBeVisible();
		await screen.getByRole('button', { name: 'Before and after' }).click();
		await expect.poll(() => shown()).toBe(5 + 9);
		expect(compact).toBe(5);
	});

	it('keeps Approve, and says so, when this device holds an older copy than the agent read', async () => {
		const behind = approvalPreview(
			'edit_widget_data',
			{
				widgetId: savings.id,
				expectedDataRevision: 2,
				patch: JSON.stringify([{ op: 'replace', path: '/monthly', value: 400 }])
			},
			{ kind: 'widget', widget: savings, saved: savings }
		);
		if (behind.kind !== 'widget') throw new Error('A widget edit');
		const screen = await render(WidgetApproval, {
			change: behind.change,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect
			.element(
				screen.getByText(
					'This device has an older copy of this widget, so the change cannot be checked here.',
					{ exact: true }
				)
			)
			.toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Approve', exact: true }))
			.toBeEnabled();
	});

	it('offers no way to approve an edit this device knows is stale', async () => {
		const stale = approvalPreview(
			'edit_widget_data',
			{
				widgetId: savings.id,
				expectedDataRevision: 1,
				patch: JSON.stringify([{ op: 'replace', path: '/monthly', value: 400 }])
			},
			{
				kind: 'widget',
				widget: { ...savings, dataRevision: 3 },
				saved: { ...savings, dataRevision: 3 }
			}
		);
		if (stale.kind !== 'widget') throw new Error('A widget edit');
		const screen = await render(WidgetApproval, {
			change: stale.change,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await screen.getByRole('button', { name: 'What the check found' }).click();
		await expect
			.element(screen.getByRole('button', { name: 'Approve anyway' }))
			.not.toBeInTheDocument();
	});

	it('keeps Approve and Reject when the change cannot be drawn', async () => {
		const broken = { ...change() };
		Object.defineProperty(broken, 'noticed', {
			get: () => {
				throw new Error('The preview failed');
			}
		});
		const screen = await render(WidgetApproval, {
			change: broken,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect.element(screen.getByRole('button', { name: 'Reject', exact: true })).toBeVisible();
		await expect
			.element(screen.getByRole('button', { name: 'Approve', exact: true }))
			.toBeVisible();
	});

	it('says why it cannot be sure, and keeps Approve anyway, when the newer copy is its own unsaved change', async () => {
		const unsaved = approvalPreview(
			'edit_widget_data',
			{
				widgetId: savings.id,
				expectedDataRevision: 1,
				patch: JSON.stringify([{ op: 'replace', path: '/monthly', value: 400 }])
			},
			{ kind: 'widget', widget: { ...savings, dataRevision: 2 }, saved: savings }
		);
		if (unsaved.kind !== 'widget') throw new Error('A widget edit');
		const screen = await render(WidgetApproval, {
			change: unsaved.change,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect
			.element(
				screen.getByText(
					'This device has a change of its own that is not saved to the server yet.',
					{ exact: true }
				)
			)
			.toBeVisible();
		await screen.getByRole('button', { name: 'What the check found' }).click();
		await expect.element(screen.getByRole('button', { name: 'Approve anyway' })).toBeVisible();
	});

	it('counts hidden rows as changes when not all of them are values', async () => {
		const mixed = widgetBuilder({
			title: 'Budget',
			layout: {
				root: 'card',
				elements: {
					card: {
						type: 'Card',
						props: {},
						children: ['line0', 'line1', 'line2', 'line3', 'line4', 'table']
					},
					...Object.fromEntries(
						Array.from({ length: 5 }, (_, index) => [
							`line${index}`,
							{
								type: 'NumberInput',
								props: { label: `Line ${index + 1}`, value: { $bindState: `/line${index}` } },
								children: []
							}
						])
					),
					table: {
						type: 'Table',
						props: { columns: [{ key: 'item', label: 'Item' }], rows: { $state: '/rows' } },
						children: []
					}
				}
			},
			data: {
				...Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`line${index}`, 1])),
				rows: [{ item: 'Rent' }]
			}
		});
		const edit = approvalPreview(
			'edit_widget_data',
			{
				widgetId: mixed.id,
				expectedDataRevision: 1,
				patch: JSON.stringify([
					...Array.from({ length: 5 }, (_, index) => ({
						op: 'replace',
						path: `/line${index}`,
						value: 2
					})),
					{ op: 'replace', path: '/rows', value: [{ item: 'Food' }, { item: 'Bus' }] }
				])
			},
			{ kind: 'widget', widget: mixed, saved: mixed }
		);
		if (edit.kind !== 'widget' || edit.change.kind !== 'edited') throw new Error('Must apply');
		const screen = await render(WidgetApproval, {
			change: edit.change,
			onapprove: () => {},
			onreject: () => {},
			onaskagain: () => {}
		});
		await expect.element(screen.getByText('and 1 more change', { exact: true })).toBeVisible();
	});
});
