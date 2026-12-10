import type { WidgetData, WidgetLayout } from '$lib/models/widgets';

/**
 * A guide an agent wrote, with the structure of a real embedded widget and invented content: a
 * root Card with a description, a topic picker with nine options (some 30-45 characters), a
 * record picked by a formula, a heading and its lead, a two-column table of sentences, a callout
 * and caption footnotes. Its first option switches to a second mode: two short choices (four
 * options too long to fit on one row, and three that fit), an on-off option, a route line, six
 * numbered steps and a muted note, then a table, a callout and footnotes. Every binding
 * resolves, so the whole widget renders.
 *
 * Only type imports, so the capture scripts under `artifacts/` can seed it with plain Node.
 */
export const topicGuideTitle = 'Where to host the team wiki';
export const topicGuideDescription =
	'Read how hosting works topic by topic, or follow one request from the browser to the database.';

const topics = [
	{
		id: 'request',
		label: 'Follow a request, step by step',
		summary:
			'Choose how the request arrives and how large the plan is. The steps update to show what changes and what stays the same.',
		tip: 'Failing over moves the reads, not the data: writes wait until the main region is back.',
		rows: [
			{
				aspect: 'Reads and writes',
				detail:
					'Reads can come from a copy in the second region; every write goes to the main region and is copied out within a minute.'
			},
			{
				aspect: 'One way in',
				detail:
					'Every request passes the same gateway, which checks the session and the plan before the wiki sees it.'
			},
			{
				aspect: 'Two checks',
				detail:
					'The network decides what can reach the wiki; the sign-in and the space permissions decide what a person may read.'
			}
		]
	},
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

const steps = [
	{
		title: 'Arrive at the gateway',
		text: 'The request reaches the gateway in front of the wiki, over the office network or the VPN.'
	},
	{
		title: 'Check the session',
		text: 'The gateway reads the sign-in cookie and asks the identity provider whether it is still valid.'
	},
	{
		title: 'Apply the plan',
		text: 'The plan decides how many requests a minute the team may send and which features answer.'
	},
	{
		title: 'Read the page',
		text: 'The wiki reads the page from the database in the main region, or from the copy when it fails.'
	},
	{ title: 'Render the answer', text: 'The page is rendered and cached for the next reader.' },
	{
		title: 'Record the visit',
		text: 'The visit is counted for the usage report, without the page content or the reader’s name.'
	}
];

const whenRequest = { $state: '/focus', eq: 'request' } as const;

/** The parts both modes show, keyed per mode: an element has one parent. */
const topicParts = (mode: 'explore' | 'request') => ({
	[`${mode}Heading`]: {
		type: 'Heading',
		props: { text: { $state: '/derived/topic/label' }, level: 3 },
		children: []
	},
	[`${mode}Lead`]: {
		type: 'Text',
		props: { text: { $state: '/derived/topic/summary' } },
		children: []
	},
	[`${mode}Table`]: {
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
	[`${mode}Callout`]: {
		type: 'Callout',
		props: { title: 'Worth knowing', text: { $state: '/derived/topic/tip' } },
		children: []
	},
	[`${mode}Footnotes`]: {
		type: 'Stack',
		props: { gap: 'sm' },
		children: [`${mode}Source`, `${mode}Caveat`]
	},
	[`${mode}Source`]: {
		type: 'Text',
		props: { text: 'Prices and limits as published on the providers’ sites.', tone: 'caption' },
		children: []
	},
	[`${mode}Caveat`]: {
		type: 'Text',
		props: { text: 'Ask the team before you commit to a plan for a year.', tone: 'caption' },
		children: []
	}
});

export const topicGuideLayout: WidgetLayout = {
	root: 'card',
	elements: {
		card: {
			type: 'Card',
			props: { title: { $state: '/title' }, description: topicGuideDescription },
			children: ['body']
		},
		body: { type: 'Stack', props: { gap: 'xl' }, children: ['topic', 'explore', 'request'] },
		topic: {
			type: 'Select',
			props: {
				label: 'Explore a topic',
				value: { $bindState: '/focus' },
				options: topics.map((topic) => ({ value: topic.id, label: topic.label }))
			},
			children: []
		},
		explore: {
			type: 'Stack',
			props: { gap: 'lg' },
			visible: { $state: '/focus', neq: 'request' },
			children: [
				'exploreHeading',
				'exploreLead',
				'exploreTable',
				'exploreCallout',
				'exploreFootnotes'
			]
		},
		request: {
			type: 'Stack',
			props: { gap: 'xl' },
			visible: whenRequest,
			children: ['scenario', 'summary']
		},
		scenario: {
			type: 'Stack',
			props: { gap: 'lg' },
			children: ['requestHeading', 'requestLead', 'controls', 'flow']
		},
		controls: {
			type: 'Stack',
			props: { gap: 'md' },
			children: ['arrival', 'plan', 'failover']
		},
		arrival: {
			type: 'Select',
			props: {
				label: 'How does the request arrive?',
				value: { $bindState: '/arrival' },
				options: [
					{ value: 'chat', label: 'Chat in the team workspace' },
					{ value: 'api', label: 'Existing software through the API' },
					{ value: 'browser', label: 'Browser and a purpose-built page' },
					{ value: 'schedule', label: 'Event, queue or schedule' }
				]
			},
			children: []
		},
		plan: {
			type: 'Select',
			props: {
				label: 'The team’s plan',
				value: { $bindState: '/plan' },
				options: [
					{ value: 'starter', label: 'Starter' },
					{ value: 'team', label: 'Team' },
					{ value: 'business', label: 'Business' }
				]
			},
			children: []
		},
		failover: {
			type: 'Checkbox',
			props: {
				label: 'Simulate the main region failing',
				checked: { $bindState: '/failover' },
				role: 'option'
			},
			children: []
		},
		flow: { type: 'Stack', props: { gap: 'md' }, children: ['route', 'steps', 'simulation'] },
		route: {
			type: 'Text',
			props: { text: { $template: 'Browser → gateway → ${/derived/region} → database' } },
			children: []
		},
		steps: { type: 'Steps', props: { items: steps }, children: [] },
		simulation: {
			type: 'Text',
			props: {
				text: 'These controls change the explanation only: nothing is deployed and no region fails.',
				tone: 'muted'
			},
			children: []
		},
		summary: {
			type: 'Stack',
			props: { gap: 'lg' },
			children: ['requestTable', 'requestCallout', 'requestFootnotes']
		},
		...topicParts('explore'),
		...topicParts('request')
	},
	derived: {
		topic: 'first(filter(@/items, item.id == @/focus))',
		region: 'if(@/failover, "the second region", "the main region")'
	}
};

/** The guide's saved data, open on one topic or on the request it follows. */
export const topicGuideData = (mode: 'explore' | 'request' = 'explore'): WidgetData => ({
	title: topicGuideTitle,
	focus: mode === 'request' ? 'request' : 'networking',
	items: topics,
	arrival: 'api',
	plan: 'team',
	failover: true
});
