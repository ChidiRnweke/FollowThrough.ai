import { describe, expect, it } from 'vitest';
import { widgetCatalog, type WidgetDraft } from '$lib/models/widgets';
import type { LocalDate } from '$lib/models/workspace';
import type { WidgetSourceRecords } from '$lib/models/widgets';
import { createWidgetEditingController } from '$lib/factories/widgets/editing';
import { testWidgetId, widgetBuilder } from '$lib/testing/widgets/fixtures/widgets';
import { testActor, testNow, testProjectId } from '$lib/testing/workspace/fixtures/domain-builders';
import { runWidgetProbe, type ProbeStep } from '../../assertions/widget/probe';
import { widgetIntegrity } from '../../assertions/widget/readout';
import { AUTHORING_BUILDS, AUTHORING_EDITS } from './authoring';
import { CANDIDATE_EDITS } from './candidate-edits';
import {
	everyTopicGuide,
	fixedTopicGuide,
	literalTopicsGuide,
	memberSyntaxGuide,
	numericKeyGuide,
	staleOptionGuide,
	translatedOptionsGuide
} from './defects';
import {
	bakehouseMarketTopic,
	bakehousePlaybook,
	gardenGuide,
	kestrelHandbook,
	kestrelLoanerTopic,
	labStations,
	tidewaterReleases,
	werkplaatsGids
} from './guide-content';
import {
	browseEveryTopic,
	guideNote,
	guideReference,
	type GuideContent,
	type GuideTopic
} from './guides';

const editing = createWidgetEditingController();
const noRecords: WidgetSourceRecords = {
	projectId: testProjectId(),
	today: '2026-10-05' as LocalDate,
	todos: [],
	notes: []
};

const findings = (draft: WidgetDraft, steps: readonly ProbeStep[]) =>
	runWidgetProbe(widgetBuilder({ ...draft }), noRecords, steps).findings;

const saved = (draft: WidgetDraft) =>
	editing.createWidget(
		draft,
		{ id: testWidgetId(), userId: testActor().userId, projectId: testProjectId(), now: testNow },
		widgetCatalog
	).kind;

const probeOf = (id: string): readonly ProbeStep[] => {
	const found = AUTHORING_BUILDS.find((build) => build.scenario.id === id);
	if (!found) throw new Error(`No authoring build "${id}"`);
	return found.scenario.probe;
};

const topicText = (topic: GuideTopic) =>
	[
		topic.name,
		topic.purpose,
		topic.boundary,
		...topic.rows.flatMap((row) => [row.step, row.owner, row.timing])
	]
		.join(' ')
		.toLowerCase();

describe('guide content', () => {
	// A mark another topic also shows would let a widget showing the wrong topic pass.
	it.each([
		['Kestrel handbook', kestrelHandbook, [kestrelLoanerTopic]],
		['Bakehouse playbook', bakehousePlaybook, [bakehouseMarketTopic]],
		['Werkplaatsgids', werkplaatsGids, []],
		['Garden guide', gardenGuide, []],
		['Release history', tidewaterReleases, []],
		['Lab stations', labStations, []]
	] as const)(
		'gives every %s mark to one topic alone',
		(_name, content: GuideContent, added: readonly GuideTopic[]) => {
			const topics = [...content.topics, ...added];
			const misplaced = topics.flatMap((topic) =>
				[topic.purposeMark, topic.boundaryMark, ...topic.rows.map((row) => row.mark)].flatMap(
					(mark) => {
						const holders = topics.filter((other) => topicText(other).includes(mark.toLowerCase()));
						return holders.length === 1 && holders[0] === topic
							? []
							: [`${mark} in ${holders.map((h) => h.name).join(', ') || 'no topic'}`];
					}
				)
			);
			expect(misplaced).toEqual([]);
		}
	);

	it('writes every topic of a guide into its note, with the steps as a list', () => {
		expect(guideNote(labStations)).toContain(
			'## 12\n\nStation 12 runs fatigue cycles on the Malham shaker.\n\n**Hard limit:** The shaker never runs unattended beyond the Nidderdale timer.\n\n- Torque the Otley fixture bolts — Done by: Technician — When: Before each run'
		);
	});
});

describe('authoring builds', () => {
	describe.each(AUTHORING_BUILDS.map((build) => [build.scenario.id, build.scenario] as const))(
		'%s',
		(_id, scenario) => {
			it('has a reference the write path saves', () => {
				expect(saved(scenario.reference)).toBe('applied');
			});

			it('is passed by its reference', () => {
				expect(findings(scenario.reference, scenario.probe)).toEqual([]);
			});
		}
	);
});

/**
 * Seen live: a guide put each topic's purpose in its card's description. The screen shows a
 * description under the card title; the export leaves it out, so the probe must not.
 */
const kestrelReference = guideReference(kestrelHandbook);
const guideCard = kestrelReference.layout.elements.guide;
if (!guideCard) throw new Error('The guide reference has a "guide" card');
const describedGuide: WidgetDraft = {
	...kestrelReference,
	layout: {
		...kestrelReference.layout,
		elements: {
			...kestrelReference.layout.elements,
			guide: {
				...guideCard,
				props: { ...guideCard.props, description: { $state: '/derived/topic/purpose' } },
				children: guideCard.children.filter((child) => child !== 'purpose')
			}
		}
	}
};

describe('a guide whose purpose is its card description', () => {
	it('is passed, because a person sees the description', () => {
		expect(findings(describedGuide, browseEveryTopic(kestrelHandbook.topics))).toEqual([]);
	});
});

describe.each(
	AUTHORING_EDITS.filter((edit) => edit.change === 'replace-topic').map(
		(edit) => [edit.id, edit] as const
	)
)('%s, which removes the topic the guide opens on', (_id, edit) => {
	// An edit that drops the record and its option but leaves the saved choice on it opens on
	// nothing; the case's integrity check must fail it.
	it('fails a guide left open on the removed topic', () => {
		const stale = widgetBuilder({
			...edit.after,
			data: { ...edit.after.data, focus: edit.seeded.data.focus ?? null }
		});
		expect(
			widgetIntegrity(stale, stale.data, {}).filter((finding) => finding.kind === 'off-options')
		).toContainEqual(expect.objectContaining({ element: 'picker' }));
	});
});

describe('authoring edits', () => {
	describe.each([...AUTHORING_EDITS, ...CANDIDATE_EDITS].map((edit) => [edit.id, edit] as const))(
		'%s',
		(_id, edit) => {
			it('starts from, and ends at, widgets the write path saves', () => {
				expect([saved(edit.seeded), saved(edit.after)]).toEqual(['applied', 'applied']);
			});

			it('is passed by the edited guide', () => {
				expect(findings(edit.after, edit.probe)).toEqual([]);
			});

			// An edit probe the untouched widget passes would grade "did nothing" as a success.
			it('is failed by the guide before the edit', () => {
				expect(findings(edit.seeded, edit.probe)).not.toEqual([]);
			});
		}
	);
});

/** The first finding of a probe: the step at which a person would notice the fault. */
const firstFinding = (draft: WidgetDraft, steps: readonly ProbeStep[]) => findings(draft, steps)[0];

describe('the guide probe on guides a person sees broken', () => {
	// Stored before write-time inspection (ADR 0043), which now refuses them; the probe must
	// still fail them, because stored widgets keep them.
	it.each([
		['the production defect', memberSyntaxGuide],
		['years kept as numbers', numericKeyGuide]
	])('refuses the guide with %s at write time', (_name, draft) => {
		expect(saved(draft)).toBe('invalid');
	});

	it.each([
		['a choice that drives nothing', fixedTopicGuide],
		['a record removed under a kept option', staleOptionGuide],
		['every topic at once', everyTopicGuide],
		['every topic copied into the layout', literalTopicsGuide],
		['options translated away from the note', translatedOptionsGuide]
	])('saves the guide with %s', (_name, draft) => {
		expect(saved(draft)).toBe('applied');
	});

	it('fails the production defect when the picked topic shows none of its content', () => {
		expect(firstFinding(memberSyntaxGuide, probeOf('widget-guide-handbook'))).toBe(
			'step 2 (see /Harrowgate/i): nothing shows /Harrowgate/i'
		);
	});

	it('fails a choice that drives nothing when the next topic never shows', () => {
		expect(firstFinding(fixedTopicGuide, probeOf('widget-guide-handbook'))).toBe(
			'step 2 (see /Harrowgate/i): nothing shows /Harrowgate/i'
		);
	});

	it('fails a removed record when its option still picks a blank', () => {
		expect(firstFinding(staleOptionGuide, probeOf('widget-guide-handbook'))).toBe(
			'step 35 (see /Highcombe/i): nothing shows /Highcombe/i'
		);
	});

	it('fails a guide that shows every topic and offers nothing to pick', () => {
		expect(firstFinding(everyTopicGuide, probeOf('widget-guide-handbook'))).toMatch(
			/^step 1 \(pick .*Warranty claims.*\): nothing offers .* to pick; choices: none$/
		);
	});

	it('fails a guide with no step count at the first count the request asked for', () => {
		expect(firstFinding(guideReference(kestrelHandbook), probeOf('widget-guide-handbook'))).toMatch(
			/^step \d+ \(read .* ≈ 6\): .* should read about 6; it reads "Check the order date/
		);
	});

	it('fails a guide that copied its topics into the layout when the data changes', () => {
		expect(firstFinding(literalTopicsGuide, probeOf('widget-guide-handbook'))).toMatch(
			/^step \d+ \(see \/Probewater\/i\): nothing shows \/Probewater\/i$/
		);
	});

	it('fails years kept as numbers when a picked year shows nothing', () => {
		expect(firstFinding(numericKeyGuide, probeOf('widget-guide-keyed-by-year'))).toBe(
			'step 2 (see /Harbourline/i): nothing shows /Harbourline/i'
		);
	});

	it('fails options translated away from the note when a topic cannot be found by its name', () => {
		expect(
			firstFinding(translatedOptionsGuide, probeOf('widget-guide-dutch-note-english-request'))
		).toMatch(/^step 1 \(pick .*Afzuiging.*\): nothing offers .* to pick; choices: "Table saw", /);
	});
});

describe('the numeric-key picker edit', () => {
	const edit = CANDIDATE_EDITS.find(
		(candidate) => candidate.id === 'widget-guide-edit-year-picker'
	);
	if (!edit) throw new Error('The year picker candidate is missing');
	// The trap: the picked "2023" never equals the stored 2023, so the table shows no rows. A
	// list with no rows refuses nothing, so the write path saves it and only the probe sees it.
	const trapped: WidgetDraft = {
		...edit.after,
		layout: { ...edit.after.layout, derived: { shown: 'filter(@/rows, item.key == @/picked)' } }
	};

	it('saves the trapped picker, which no write-time check can refuse', () => {
		expect(saved(trapped)).toBe('applied');
	});

	it('fails the trapped picker when a picked year shows none of its releases', () => {
		expect(firstFinding(trapped, edit.probe)).toBe('step 2 (see /cache/i): nothing shows /cache/i');
	});
});
