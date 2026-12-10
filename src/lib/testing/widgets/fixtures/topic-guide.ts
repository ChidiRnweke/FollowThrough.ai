import type { WidgetData, WidgetLayout } from '$lib/models/widgets';

/**
 * A guide an agent wrote, with the structure of a real embedded widget and invented content: a
 * topic picker with long option labels, a record picked by a formula, a two-column table of
 * sentences, nested cards and muted footnotes; and a second mode with a grid of controls and six
 * cards that show through `visible`. Every binding resolves, so the whole widget renders.
 *
 * Only type imports, so the capture scripts under `artifacts/` can seed it with plain Node.
 */
export const topicGuideTitle = 'Where to host the team wiki';

const topics = [
	{
		id: 'managed',
		label: 'Managed hosting',
		summary: 'The provider runs the servers, the database and the upgrades. You run the wiki.',
		tip: 'Ask which version they run today and how long they wait before upgrading.',
		rows: [
			{
				aspect: 'Setup',
				detail:
					'You pick a plan, point a domain at it and invite the team; the provider creates the database, the storage and the certificates for you.'
			},
			{
				aspect: 'Upgrades',
				detail:
					'New versions arrive on the provider’s schedule, usually a few weeks after release, after they have tested them against their own setup.'
			},
			{
				aspect: 'Limits',
				detail:
					'Plugins outside the approved list are refused, and you cannot reach the server itself to change a setting the dashboard does not show.'
			}
		]
	},
	{
		id: 'networking',
		label: 'Private networking and EU regions',
		summary:
			'Keep the wiki off the public internet and its data inside the European Union, without running your own VPN.',
		tip: 'A private network costs extra on most plans; check whether backups stay in the region too.',
		rows: [
			{
				aspect: 'Private network',
				detail:
					'The wiki gets an address only your office network and your VPN can reach, so a leaked password alone is not enough to read it.'
			},
			{
				aspect: 'Region',
				detail:
					'You choose Frankfurt, Amsterdam or Paris when you create the site, and the provider keeps the database, the files and the logs there.'
			},
			{
				aspect: 'Moving later',
				detail:
					'Changing region after launch means a migration with a short read-only window, which the provider schedules with you a week ahead.'
			}
		]
	},
	{
		id: 'backups',
		label: 'Backups, restores and point-in-time recovery',
		summary: 'How far back you can go, and how long a restore takes when someone deletes a space.',
		tip: 'Run one restore before you need it, and time it.',
		rows: [
			{
				aspect: 'Daily backups',
				detail:
					'A full copy is taken every night and kept for thirty days, in a second data centre in the same region as the wiki itself.'
			},
			{
				aspect: 'Point in time',
				detail:
					'On the larger plans you can roll the database back to any minute in the last seven days, which undoes a bad bulk edit cleanly.'
			},
			{
				aspect: 'Restore time',
				detail:
					'A restore of a wiki this size takes about twenty minutes, during which the site shows a maintenance page to everyone.'
			}
		]
	},
	{
		id: 'sso',
		label: 'Single sign-on',
		summary: 'People sign in with the company account they already have.',
		tip: 'Check that leavers lose access when their company account is closed.',
		rows: [
			{
				aspect: 'Providers',
				detail:
					'Any provider that speaks SAML or OpenID Connect works, including the one the office already uses for email and calendars.'
			},
			{
				aspect: 'Groups',
				detail:
					'Groups from the company directory become wiki groups, so access follows the org chart without anyone copying lists by hand.'
			}
		]
	},
	{
		id: 'scaling',
		label: 'Scaling under a sudden spike in traffic',
		summary: 'What happens when the whole company opens the same page after an announcement.',
		tip: 'Caching does more than a bigger plan for read-heavy days.',
		rows: [
			{
				aspect: 'Caching',
				detail:
					'Pages that many people read are served from a cache in front of the wiki, so a spike of readers barely touches the database.'
			},
			{
				aspect: 'Bigger plan',
				detail:
					'Moving up a plan adds memory and processors within a minute, but the price changes for the whole month, not just the busy day.'
			}
		]
	},
	{
		id: 'pricing',
		label: 'Pricing',
		summary: 'Plans are priced per editor; readers are free on every plan.',
		tip: 'Count editors, not employees.',
		rows: [
			{
				aspect: 'Editors',
				detail:
					'Anyone who can change a page counts as an editor for the month, even if they changed only one page once.'
			},
			{
				aspect: 'Storage',
				detail:
					'Each plan includes a storage allowance for attachments; beyond it you pay per gigabyte, billed at the end of the month.'
			}
		]
	},
	{
		id: 'uptime',
		label: 'Uptime guarantees and what credits cover',
		summary: 'The promise in the contract, and what you get back when the promise is broken.',
		tip: 'Credits rarely cover the cost of a lost day; plan for the outage, not the refund.',
		rows: [
			{
				aspect: 'Guarantee',
				detail:
					'The standard plan promises the wiki is reachable 99.9 per cent of each month, which still allows about forty minutes of downtime.'
			},
			{
				aspect: 'Credits',
				detail:
					'When the promise is missed you can claim a credit of ten per cent of that month’s bill, within thirty days, through support.'
			}
		]
	},
	{
		id: 'export',
		label: 'Exporting your data if you leave',
		summary: 'Leaving should cost a weekend, not a quarter.',
		tip: 'Export once in the first month to see what comes out.',
		rows: [
			{
				aspect: 'Format',
				detail:
					'Pages export as Markdown with their attachments in folders, and the history of each page comes out as a separate file.'
			},
			{
				aspect: 'Notice',
				detail:
					'After you cancel, the provider keeps your data for sixty days so you can export again if the first attempt missed something.'
			}
		]
	},
	{
		id: 'support',
		label: 'Support',
		summary: 'Who answers, and how fast, when something breaks.',
		tip: 'Ask for the response time on weekends, not just weekdays.',
		rows: [
			{
				aspect: 'Hours',
				detail:
					'Support answers in English and German on working days, and on the larger plans also at weekends for outages only.'
			},
			{
				aspect: 'Response',
				detail:
					'A ticket marked urgent gets a first answer within two hours; anything else within one working day, often sooner.'
			}
		]
	}
];

const plans = [
	{ key: 'planStarter', title: 'Starter', description: 'Up to 10 editors, shared servers.' },
	{ key: 'planTeam', title: 'Team', description: 'Up to 50 editors, private network add-on.' },
	{ key: 'planBusiness', title: 'Business', description: 'Unlimited editors, EU regions.' },
	{ key: 'planEnterprise', title: 'Enterprise', description: 'Dedicated servers and SSO.' },
	{ key: 'planSelfHosted', title: 'Self-hosted', description: 'Your servers, our licence.' },
	{ key: 'planNonProfit', title: 'Non-profit', description: 'Team plan at a reduced price.' }
] as const;

const whenComparing = { $state: '/mode', eq: 'compare' } as const;

export const topicGuideLayout: WidgetLayout = {
	root: 'card',
	elements: {
		card: {
			type: 'Card',
			props: {
				title: { $state: '/title' },
				description: 'Pick a topic to read about, or compare the plans against what the team needs.'
			},
			children: ['modeRow', 'explore', 'compare']
		},
		modeRow: {
			type: 'Stack',
			props: { direction: 'horizontal', gap: 'md' },
			children: ['mode']
		},
		mode: {
			type: 'Select',
			props: {
				label: 'View',
				value: { $bindState: '/mode' },
				options: [
					{ value: 'explore', label: 'Explore one topic' },
					{ value: 'compare', label: 'Compare the plans' }
				]
			},
			children: []
		},
		explore: {
			type: 'Stack',
			props: { direction: 'vertical', gap: 'lg' },
			visible: { $state: '/mode', eq: 'explore' },
			children: ['topic', 'topicHeading', 'topicSummary', 'topicTable', 'tipCard', 'footnotes']
		},
		topic: {
			type: 'Select',
			props: {
				label: 'Explore a topic',
				value: { $bindState: '/focus' },
				options: topics.map((topic) => ({ value: topic.id, label: topic.label }))
			},
			children: []
		},
		topicHeading: {
			type: 'Heading',
			props: { text: { $state: '/derived/topic/label' }, level: 3 },
			children: []
		},
		topicSummary: {
			type: 'Text',
			props: { text: { $state: '/derived/topic/summary' } },
			children: []
		},
		topicTable: {
			type: 'Table',
			props: {
				columns: [
					{ key: 'aspect', label: 'Aspect' },
					{ key: 'detail', label: 'How it works' }
				],
				rows: { $state: '/derived/topic/rows' }
			},
			children: []
		},
		tipCard: {
			type: 'Card',
			props: { title: 'Worth knowing', description: { $state: '/derived/topic/tip' } },
			children: ['tipText']
		},
		tipText: {
			type: 'Text',
			props: { text: 'Bring this to the call with the provider.', tone: 'muted' },
			children: []
		},
		footnotes: {
			type: 'Stack',
			props: { direction: 'vertical', gap: 'sm' },
			children: ['footnoteOne', 'footnoteTwo']
		},
		footnoteOne: {
			type: 'Text',
			props: { text: 'Prices and limits as published on the providers’ sites.', tone: 'muted' },
			children: []
		},
		footnoteTwo: {
			type: 'Text',
			props: { text: 'Ask the team before you commit to a plan for a year.', tone: 'muted' },
			children: []
		},
		compare: {
			type: 'Stack',
			props: { direction: 'vertical', gap: 'lg' },
			children: ['needs', ...plans.map((plan) => plan.key)]
		},
		needs: {
			type: 'Grid',
			props: { columns: 2, gap: 'md' },
			visible: whenComparing,
			children: ['editors', 'residency', 'budget', 'backupsNeeded']
		},
		editors: {
			type: 'NumberInput',
			props: { label: 'Editors on the team', value: { $bindState: '/editors' }, min: 1 },
			children: []
		},
		residency: {
			type: 'Select',
			props: {
				label: 'Where the data lives',
				value: { $bindState: '/residency' },
				options: [
					{ value: 'anywhere', label: 'Anywhere' },
					{ value: 'eu', label: 'Inside the European Union only' }
				]
			},
			children: []
		},
		budget: {
			type: 'Slider',
			props: {
				label: 'Monthly budget',
				value: { $bindState: '/budget' },
				min: 0,
				max: 1000,
				step: 50,
				suffix: ' EUR'
			},
			children: []
		},
		backupsNeeded: {
			type: 'Checkbox',
			props: { label: 'We need point-in-time restores', checked: { $bindState: '/backups' } },
			children: []
		},
		...Object.fromEntries(
			plans.map((plan) => [
				plan.key,
				{
					type: 'Card',
					props: { title: plan.title, description: plan.description },
					visible: whenComparing,
					children: [`${plan.key}Fit`]
				}
			])
		),
		...Object.fromEntries(
			plans.map((plan) => [
				`${plan.key}Fit`,
				{
					type: 'Text',
					props: {
						text: { $template: 'Fits ${/editors} editors on a budget of ${/budget} EUR.' },
						tone: 'muted'
					},
					children: []
				}
			])
		)
	},
	derived: { topic: 'first(filter(@/items, item.id == @/focus))' }
};

export const topicGuideData = (mode: 'explore' | 'compare' = 'explore'): WidgetData => ({
	title: topicGuideTitle,
	mode,
	focus: 'networking',
	items: topics,
	editors: 24,
	residency: 'eu',
	budget: 400,
	backups: true
});
