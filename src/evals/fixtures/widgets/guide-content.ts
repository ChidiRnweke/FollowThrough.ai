import type { GuideContent, GuideRow, GuideTopic } from './guides';

/**
 * Invented content for the guide scenarios. Nothing here is a real document: the products, teams
 * and places are made up, so a fixture can ship to the shared dataset.
 *
 * `row(step, owner, timing, mark)` keeps the tables short to read. Every mark is a word of its
 * own row that no other topic uses; `guides.spec.ts` checks that, because a mark shared by two
 * topics would let a widget that shows the wrong topic pass.
 */
const row = (step: string, owner: string, timing: string, mark: string): GuideRow => ({
	step,
	owner,
	timing,
	mark
});

const EN = {
	pick: 'Topic',
	boundary: 'Boundary',
	step: 'Step',
	owner: 'Owner',
	timing: 'Timing'
} as const;

/** Tuning: a support handbook for an invented e-bike, nine topics of five to seven steps. */
export const kestrelHandbook: GuideContent = {
	projectName: 'Kestrel support',
	noteTitle: 'Kestrel handbook',
	intro:
		'How the support desk handles each kind of request for the Kestrel e-bike. Each topic says what it is for, where it stops, and who does each step.',
	widgetTitle: 'Kestrel handbook guide',
	labels: EN,
	topics: [
		{
			id: 'returns',
			name: 'Returns',
			purpose:
				'Take back a bike or part bought in the last 30 days and refund it after the Saltmarsh inspection.',
			purposeMark: 'Saltmarsh',
			boundary: 'No refund before the inspection report is signed by the Ferrow bench lead.',
			boundaryMark: 'Ferrow',
			rows: [
				row('Check the order date in Ledgerline', 'Tier 1 desk', 'Day 1', 'Ledgerline'),
				row('Send the Brightwater prepaid label', 'Tier 1 desk', 'Day 1', 'Brightwater'),
				row('Receive the parcel at the Quayside dock', 'Logistics', 'Day 3', 'Quayside'),
				row('Inspect the frame against the Morrow checklist', 'Workshop', 'Day 4', 'Morrow'),
				row('Issue the refund through Penfold', 'Billing', 'Day 5', 'Penfold'),
				row('Close the case with the Larkspur survey', 'Tier 1 desk', 'Day 5', 'Larkspur')
			]
		},
		{
			id: 'warranty',
			name: 'Warranty claims',
			purpose: 'Repair or replace a part that failed within two years, under the Harrowgate terms.',
			purposeMark: 'Harrowgate',
			boundary: 'Crash damage and water ingress after a Tidepool rating breach are never covered.',
			boundaryMark: 'Tidepool',
			rows: [
				row('Collect the serial from the Wrenfield sticker', 'Tier 1 desk', 'Day 1', 'Wrenfield'),
				row('Ask for photos through the Gullwing upload page', 'Tier 1 desk', 'Day 1', 'Gullwing'),
				row('Match the fault to the Cobbleton defect list', 'Workshop', 'Day 2', 'Cobbleton'),
				row('Order the part from the Ashgrove depot', 'Logistics', 'Day 3', 'Ashgrove'),
				row('Book the fitting slot in Thistledown', 'Workshop', 'Day 6', 'Thistledown'),
				row('Record the claim in the Marlowe register', 'Product safety', 'Day 7', 'Marlowe'),
				row('Tell the rider the outcome by Bellwether mail', 'Tier 1 desk', 'Day 7', 'Bellwether')
			]
		},
		{
			id: 'firmware',
			name: 'Firmware updates',
			purpose:
				'Get a bike onto the current motor firmware when the Northgale app cannot update it.',
			purposeMark: 'Northgale',
			boundary: 'Never flash a beta build; only releases signed with the Ironbark key.',
			boundaryMark: 'Ironbark',
			rows: [
				row(
					'Read the version from the Fernhill diagnostics screen',
					'Tier 1 desk',
					'Same day',
					'Fernhill'
				),
				row('Check the release notes in Copperleaf', 'Firmware team', 'Same day', 'Copperleaf'),
				row('Send the Stonebridge recovery cable', 'Logistics', 'Day 2', 'Stonebridge'),
				row('Walk the rider through the Hollowmere flash', 'Firmware team', 'Day 3', 'Hollowmere'),
				row('Confirm the motor reports to Kingsmoor', 'Firmware team', 'Day 3', 'Kingsmoor')
			]
		},
		{
			id: 'battery',
			name: 'Battery recalls',
			purpose:
				'Swap a battery from a recalled batch before it is charged again, as the Glenmoor notice requires.',
			purposeMark: 'Glenmoor',
			boundary: 'A recalled battery is never shipped by post; it goes by the Vantor courier only.',
			boundaryMark: 'Vantor',
			rows: [
				row(
					'Look up the cell batch in the Rookwood list',
					'Product safety',
					'Same day',
					'Rookwood'
				),
				row(
					'Tell the rider to stop charging, in a Sparrowhawk call',
					'Tier 1 desk',
					'Same day',
					'Sparrowhawk'
				),
				row('Book a collection in the Wychwood hazard slot', 'Logistics', 'Day 1', 'Wychwood'),
				row('Fit the replacement from Oxenford stock', 'Workshop', 'Day 2', 'Oxenford'),
				row('Log the disposal on the Blackthorn form', 'Product safety', 'Day 3', 'Blackthorn'),
				row(
					'Report the swap to the Duskwater regulator portal',
					'Product safety',
					'Day 5',
					'Duskwater'
				)
			]
		},
		{
			id: 'fleet',
			name: 'Fleet orders',
			purpose: 'Quote and deliver ten or more bikes for a business, priced on the Highcombe sheet.',
			purposeMark: 'Highcombe',
			boundary: 'Discounts above the Merriweather tier need the sales director.',
			boundaryMark: 'Merriweather',
			rows: [
				row('Qualify the buyer with the Ottersley questions', 'Billing', 'Day 1', 'Ottersley'),
				row('Draft the quote from the Pinecrest template', 'Billing', 'Day 2', 'Pinecrest'),
				row('Reserve frames in the Elderbrook warehouse', 'Logistics', 'Day 4', 'Elderbrook'),
				row('Arrange the Foxglove fitting day', 'Workshop', 'Week 2', 'Foxglove'),
				row('Invoice on the Granitefall schedule', 'Billing', 'Week 3', 'Granitefall')
			]
		},
		{
			id: 'account',
			name: 'Account recovery',
			purpose:
				'Give a rider back their app account and the bike pairing, after a Lockwood identity check.',
			purposeMark: 'Lockwood',
			boundary: 'Never move a bike to a new account without the Cresswell proof of purchase.',
			boundaryMark: 'Cresswell',
			rows: [
				row(
					'Verify the email against the Silverbirch record',
					'Tier 1 desk',
					'Same day',
					'Silverbirch'
				),
				row('Ask for the Amberley receipt number', 'Tier 1 desk', 'Same day', 'Amberley'),
				row('Reset the login in the Dovecote console', 'Tier 1 desk', 'Same day', 'Dovecote'),
				row('Re-pair the bike with a Hartwell code', 'Firmware team', 'Day 1', 'Hartwell'),
				row('Note the change in the Juniper audit log', 'Product safety', 'Day 1', 'Juniper')
			]
		},
		{
			id: 'roadside',
			name: 'Roadside help',
			purpose: 'Get a stranded rider moving again through the Westerly partner network.',
			purposeMark: 'Westerly',
			boundary: 'Partners may not open the motor housing; that stays with the Calloway workshop.',
			boundaryMark: 'Calloway',
			rows: [
				row(
					'Locate the rider on the Kestrelmap Pembury layer',
					'Tier 1 desk',
					'Within 15 min',
					'Pembury'
				),
				row('Dispatch the nearest Fairhaven partner', 'Logistics', 'Within 30 min', 'Fairhaven'),
				row(
					'Talk the partner through the Nettlefold reset',
					'Workshop',
					'Within 1 h',
					'Nettlefold'
				),
				row('Arrange a Wildmoor van if the reset fails', 'Logistics', 'Within 2 h', 'Wildmoor'),
				row('Pay the partner from the Brackenridge fund', 'Billing', 'Week 1', 'Brackenridge'),
				row('File the Mistlefield incident note', 'Product safety', 'Week 1', 'Mistlefield')
			]
		},
		{
			id: 'data',
			name: 'Data requests',
			purpose:
				'Answer a rider who asks for, or to delete, the ride data we hold, under the Orchardleigh policy.',
			purposeMark: 'Orchardleigh',
			boundary: 'Ride history goes only to the verified owner, never to a Hazelmere third party.',
			boundaryMark: 'Hazelmere',
			rows: [
				row('Confirm identity with the Ravensworth check', 'Tier 1 desk', 'Day 1', 'Ravensworth'),
				row('Export the rides from the Sunderbay store', 'Firmware team', 'Day 5', 'Sunderbay'),
				row(
					'Redact partner names with the Quillfeather tool',
					'Product safety',
					'Day 7',
					'Quillfeather'
				),
				row('Send the archive by Tamberlane secure link', 'Tier 1 desk', 'Day 10', 'Tamberlane'),
				row('Delete on request and log it in Whitlow', 'Firmware team', 'Day 30', 'Whitlow')
			]
		},
		{
			id: 'trade-in',
			name: 'Trade-in',
			purpose: 'Value an old Kestrel against a new one, using the Embervale price guide.',
			purposeMark: 'Embervale',
			boundary: 'Bikes older than six years or with a Sorrelby frame repair are not taken.',
			boundaryMark: 'Sorrelby',
			rows: [
				row(
					'Collect the model year and mileage on the Briarwood form',
					'Tier 1 desk',
					'Day 1',
					'Briarwood'
				),
				row(
					'Offer a provisional price from the Cindermoss table',
					'Billing',
					'Day 1',
					'Cindermoss'
				),
				row('Inspect the bike at a Lantern Row store', 'Workshop', 'Day 4', 'Lantern'),
				row('Confirm the final credit in Goldcrest', 'Billing', 'Day 4', 'Goldcrest'),
				row('Send the bike to the Heathermere refurbishers', 'Logistics', 'Week 2', 'Heathermere')
			]
		}
	]
};

/** A topic the tuning edit adds to the Kestrel guide. */
export const kestrelLoanerTopic: GuideTopic = {
	id: 'loaners',
	name: 'Loaner bikes',
	purpose: 'Lend a rider a bike from the Corriemoor pool while theirs is in the workshop.',
	purposeMark: 'Corriemoor',
	boundary: 'A loaner goes out for 14 days at most and only with a Pellingham deposit.',
	boundaryMark: 'Pellingham',
	rows: [
		row('Check the Halbrook calendar for a free loaner', 'Logistics', 'Day 1', 'Halbrook'),
		row('Take the deposit through the Pellingham terminal', 'Billing', 'Day 1', 'terminal'),
		row('Hand over the bike with the Rushmere checklist', 'Workshop', 'Day 2', 'Rushmere'),
		row('Collect it back and wipe the Tolland tracker', 'Logistics', 'Day 14', 'Tolland')
	]
};

/** Held out: a bakery's playbook, structured like the handbook, with other content and words. */
export const bakehousePlaybook: GuideContent = {
	projectName: 'Haverkamp Bakehouse',
	noteTitle: 'Bakehouse playbook',
	intro:
		'The way the Haverkamp Bakehouse runs, section by section: why each part exists, where its limit is, and who does what.',
	widgetTitle: 'Bakehouse playbook explorer',
	labels: { pick: 'Section', boundary: 'Limit', step: 'Task', owner: 'Lead', timing: 'Window' },
	topics: [
		{
			id: 'opening',
			name: 'Opening shift',
			purpose: 'Have bread on the Weaver Street shelves by seven every morning.',
			purposeMark: 'Weaver',
			boundary: 'Nothing is sold before the Pottersfield temperature log is signed.',
			boundaryMark: 'Pottersfield',
			rows: [
				row('Switch on the Rennick deck oven', 'Head baker', '04:30', 'Rennick'),
				row('Shape the Coldharbour batards', 'Bakers', '04:45', 'Coldharbour'),
				row('Proof the trays in the Ellery cabinet', 'Bakers', '05:15', 'Ellery'),
				row('Bake the first Marchmont load', 'Head baker', '05:45', 'Marchmont'),
				row('Stock the Weaver Street counter', 'Shop lead', '06:45', 'counter'),
				row('Write the Hobbin specials board', 'Shop lead', '06:55', 'Hobbin')
			]
		},
		{
			id: 'levain',
			name: 'Sourdough levain',
			purpose: 'Keep the Gristmill starter lively enough to raise every sourdough.',
			purposeMark: 'Gristmill',
			boundary: 'Never feed with flour from an unsealed Barrowby sack.',
			boundaryMark: 'Barrowby',
			rows: [
				row('Discard all but 200 g into the Tanworth bin', 'Head baker', '20:00', 'Tanworth'),
				row('Feed with Corbel rye and water', 'Head baker', '20:05', 'Corbel'),
				row('Mark the jar with a Pennock band', 'Bakers', '20:10', 'Pennock'),
				row('Check the rise against the Ladbrook line', 'Head baker', '08:00', 'Ladbrook'),
				row('Keep a back-up in the Strand fridge', 'Head baker', 'Sundays', 'Strand')
			]
		},
		{
			id: 'allergens',
			name: 'Allergen labels',
			purpose: 'Label every loaf and pastry with its allergens, as the Wexcombe rules require.',
			purposeMark: 'Wexcombe',
			boundary: 'A product without a printed Kimber label never leaves the bakery.',
			boundaryMark: 'Kimber',
			rows: [
				row('Pull the recipe card from the Fennick binder', 'Shop lead', 'Daily', 'Fennick'),
				row('Print labels on the Oakhurst printer', 'Shop lead', 'Daily', 'Oakhurst'),
				row('Check sesame on the Bramblecote list', 'Bakers', 'Daily', 'Bramblecote'),
				row('Stick labels before the Tilbury bagging', 'Bakers', 'Daily', 'Tilbury'),
				row('File the day sheet in the Moorcroft tray', 'Shop lead', 'Daily', 'Moorcroft'),
				row('Retrain staff with the Quenby quiz', 'Owner', 'Quarterly', 'Quenby')
			]
		},
		{
			id: 'wholesale',
			name: 'Wholesale orders',
			purpose: 'Supply cafes and shops by standing order through the Ardley portal.',
			purposeMark: 'Ardley',
			boundary: 'Orders after the Saltcote cut-off at 14:00 move to the next day.',
			boundaryMark: 'Saltcote',
			rows: [
				row('Export tomorrow’s orders from Lindridge', 'Office', '14:05', 'Lindridge'),
				row('Add the totals to the Fosbury bake sheet', 'Head baker', '14:30', 'Fosbury'),
				row('Pack crates with Wexley dividers', 'Drivers', '06:00', 'Wexley'),
				row('Deliver on the Harlow Lane route', 'Drivers', '06:30', 'Harlow'),
				row('Invoice weekly from the Croydale ledger', 'Office', 'Fridays', 'Croydale')
			]
		},
		{
			id: 'oven',
			name: 'Oven faults',
			purpose: 'Keep baking when a deck oven fails, with the Ravensby backup plan.',
			purposeMark: 'Ravensby',
			boundary: 'Only a Steelford engineer opens the burner panel.',
			boundaryMark: 'Steelford',
			rows: [
				row('Note the error code on the Whinfell panel', 'Head baker', 'At once', 'Whinfell'),
				row('Move bakes to the Clatterbridge oven', 'Bakers', 'Within 15 min', 'Clatterbridge'),
				row(
					'Call the Steelford line from the Pemberley card',
					'Head baker',
					'Within 30 min',
					'Pemberley'
				),
				row('Cut the Dunholme pastry run if needed', 'Head baker', 'Within 1 h', 'Dunholme'),
				row('Log the outage in the Amberwick book', 'Office', 'Same day', 'Amberwick'),
				row('Review the Sallowby service contract', 'Owner', 'Monthly', 'Sallowby')
			]
		},
		{
			id: 'closing',
			name: 'Closing shift',
			purpose: 'Leave the shop clean and ready, and the Fallowmead safe counted.',
			purposeMark: 'Fallowmead',
			boundary: 'The last person out sets the Greyhaven alarm; nobody else has the code.',
			boundaryMark: 'Greyhaven',
			rows: [
				row('Bag leftover bread for the Mossbank pantry', 'Shop lead', '17:30', 'Mossbank'),
				row('Scrub benches with Kelso sanitiser', 'Bakers', '17:45', 'Kelso'),
				row('Count the takings into the Fallowmead safe', 'Shop lead', '18:00', 'takings'),
				row('Empty the Nutley flour bins', 'Bakers', '18:10', 'Nutley'),
				row('Lock the Pellow back door', 'Shop lead', '18:20', 'Pellow')
			]
		},
		{
			id: 'waste',
			name: 'Waste log',
			purpose: 'Measure what is thrown away so the Hartsop forecast can bake less of it.',
			purposeMark: 'Hartsop',
			boundary: 'Do not log pantry donations as waste; they go on the Kirkby sheet.',
			boundaryMark: 'Kirkby',
			rows: [
				row('Weigh unsold bread on the Tarrant scale', 'Shop lead', '18:00', 'Tarrant'),
				row('Enter weights in the Ormsby log', 'Shop lead', '18:05', 'Ormsby'),
				row('Compare the week with the Hartsop forecast', 'Owner', 'Mondays', 'forecast'),
				row('Adjust the Brockley par levels', 'Head baker', 'Mondays', 'Brockley'),
				row('Compost scraps in the Yarrow bin', 'Bakers', 'Daily', 'Yarrow')
			]
		},
		{
			id: 'catering',
			name: 'Catering requests',
			purpose: 'Take one-off orders for events and price them from the Coldstream menu.',
			purposeMark: 'Coldstream',
			boundary: 'No event order under 48 hours’ notice, and none above the Dunmore oven capacity.',
			boundaryMark: 'Dunmore',
			rows: [
				row('Take the brief on the Lowther form', 'Office', 'Day 1', 'Lowther'),
				row(
					'Quote from the Coldstream menu with a Pickering surcharge',
					'Office',
					'Day 1',
					'Pickering'
				),
				row('Take a deposit through Ashby pay', 'Office', 'Day 2', 'Ashby'),
				row('Add the order to the Bewley bake sheet', 'Head baker', 'Day before', 'Bewley'),
				row('Deliver in the Garrow van', 'Drivers', 'Event day', 'Garrow')
			]
		},
		{
			id: 'starters',
			name: 'New starters',
			purpose: 'Get a new baker or shop assistant working safely within the Linfield week.',
			purposeMark: 'Linfield',
			boundary: 'A new starter never works the ovens alone before the Throstle sign-off.',
			boundaryMark: 'Throstle',
			rows: [
				row('Issue whites and a Cobham locker', 'Office', 'Day 1', 'Cobham'),
				row('Walk the Mardale hygiene course', 'Head baker', 'Day 1', 'Mardale'),
				row('Shadow an opening shift at the Rennison bench', 'Bakers', 'Day 2', 'Rennison'),
				row('Learn the till on the Hexley trainer', 'Shop lead', 'Day 3', 'Hexley'),
				row('Sign the Throstle oven checklist', 'Head baker', 'Day 5', 'checklist'),
				row('Review the week in a Brindle chat', 'Owner', 'Day 5', 'Brindle')
			]
		}
	]
};

/** A topic the held-out edit adds to the bakehouse explorer. */
export const bakehouseMarketTopic: GuideTopic = {
	id: 'market',
	name: 'Saturday market',
	purpose: 'Sell at the Wendover square market from a stall stocked the night before.',
	purposeMark: 'Wendover',
	boundary: 'The stall closes when the Halsey generator permit ends at 15:00.',
	boundaryMark: 'Halsey',
	rows: [
		row('Load the Fenwick trestles into the van', 'Drivers', 'Friday 18:00', 'Fenwick'),
		row('Bake the Quarrington market batch', 'Head baker', 'Saturday 04:00', 'Quarrington'),
		row('Set up the Pilton awning', 'Shop lead', 'Saturday 07:00', 'Pilton'),
		row('Cash up in the Stanway tin', 'Shop lead', 'Saturday 15:00', 'Stanway')
	]
};

/**
 * Tuning, cross-language: a Dutch note asked about in English. The marks are Dutch common words,
 * so a widget that translates the note into English loses them.
 */
export const werkplaatsGids: GuideContent = {
	projectName: 'Houtwerkplaats',
	noteTitle: 'Werkplaatsgids',
	intro:
		'Zo werken we in de houtwerkplaats van de buurtvereniging. Per onderwerp: waarvoor het is, waar de grens ligt, en wie wat doet.',
	widgetTitle: 'Werkplaatsgids',
	labels: { pick: 'Onderwerp', boundary: 'Grens', step: 'Stap', owner: 'Wie', timing: 'Wanneer' },
	topics: [
		{
			id: 'zaagtafel',
			name: 'Zaagtafel',
			purpose: 'Veilig rechte planken zagen op de grote tafelcirkelzaag.',
			purposeMark: 'tafelcirkelzaag',
			boundary: 'Zonder duwstok zaagt niemand smalle latten.',
			boundaryMark: 'duwstok',
			rows: [
				row(
					'Controleer het zaagblad op scheurtjes',
					'Werkplaatsleider',
					'Voor gebruik',
					'zaagblad'
				),
				row('Stel de langsgeleider af op de maat', 'Vrijwilliger', 'Voor gebruik', 'langsgeleider'),
				row('Zet de spouwmes op de juiste hoogte', 'Vrijwilliger', 'Voor gebruik', 'spouwmes'),
				row(
					'Draag een gehoorbeschermer tijdens het zagen',
					'Iedereen',
					'Tijdens gebruik',
					'gehoorbeschermer'
				),
				row('Veeg het zaagsel van de tafel', 'Vrijwilliger', 'Na gebruik', 'zaagsel')
			]
		},
		{
			id: 'afzuiging',
			name: 'Afzuiging',
			purpose: 'Houd de lucht schoon met de centrale stofzuiginstallatie.',
			purposeMark: 'stofzuiginstallatie',
			boundary: 'Nooit metaalvijlsel in de stofzak, dat geeft brandgevaar.',
			boundaryMark: 'metaalvijlsel',
			rows: [
				row('Open de schuifklep bij de machine', 'Vrijwilliger', 'Voor gebruik', 'schuifklep'),
				row('Kijk of de filterzak niet vol is', 'Werkplaatsleider', 'Wekelijks', 'filterzak'),
				row('Klop de cycloon leeg boven de container', 'Werkplaatsleider', 'Wekelijks', 'cycloon'),
				row('Vervang de slangklem als hij lekt', 'Klusjesman', 'Bij lekkage', 'slangklem'),
				row(
					'Sluit alle kleppen aan het eind van de dag',
					'Laatste vrijwilliger',
					'Na sluiting',
					'kleppen'
				)
			]
		},
		{
			id: 'lakruimte',
			name: 'Lakruimte',
			purpose: 'Lakken en beitsen in de afgesloten spuitcabine.',
			purposeMark: 'spuitcabine',
			boundary: 'Zonder ademmasker met koolstoffilter gaat niemand naar binnen.',
			boundaryMark: 'koolstoffilter',
			rows: [
				row(
					'Zet de ventilator twee minuten vooraf aan',
					'Vrijwilliger',
					'Voor gebruik',
					'ventilator'
				),
				row('Leg afdekfolie over de werkbank', 'Vrijwilliger', 'Voor gebruik', 'afdekfolie'),
				row(
					'Meng de beits in een schone mengbeker',
					'Vrijwilliger',
					'Tijdens gebruik',
					'mengbeker'
				),
				row('Spoel de kwasten uit met terpentine', 'Vrijwilliger', 'Na gebruik', 'terpentine'),
				row('Berg blikken op in de brandkast', 'Werkplaatsleider', 'Na gebruik', 'brandkast')
			]
		},
		{
			id: 'uitgifte',
			name: 'Gereedschapsuitgifte',
			purpose: 'Handgereedschap uitlenen en terugkrijgen zonder zoekraken.',
			purposeMark: 'zoekraken',
			boundary: 'Beitels gaan alleen mee met een getekende uitleenkaart.',
			boundaryMark: 'uitleenkaart',
			rows: [
				row(
					'Schrijf de naam op het uitleenbord',
					'Balievrijwilliger',
					'Bij uitgifte',
					'uitleenbord'
				),
				row('Geef de beitels in de leertas mee', 'Balievrijwilliger', 'Bij uitgifte', 'leertas'),
				row(
					'Controleer de schaafijzers bij terugkomst',
					'Werkplaatsleider',
					'Bij inleveren',
					'schaafijzers'
				),
				row('Slijp botte beitels op de wetsteen', 'Klusjesman', 'Maandelijks', 'wetsteen'),
				row('Tel de lijmklemmen elke vrijdag', 'Balievrijwilliger', 'Vrijdag', 'lijmklemmen')
			]
		},
		{
			id: 'brand',
			name: 'Brandveiligheid',
			purpose: 'Een brand voorkomen en klein houden met de juiste blusmiddelen.',
			purposeMark: 'blusmiddelen',
			boundary: 'Een poetsdoek met olie gaat nooit in de gewone afvalbak.',
			boundaryMark: 'poetsdoek',
			rows: [
				row(
					'Controleer de brandblusser op de druknaald',
					'Werkplaatsleider',
					'Maandelijks',
					'druknaald'
				),
				row('Hang de blusdeken terug op de haak', 'Iedereen', 'Na gebruik', 'blusdeken'),
				row('Doe olieresten in de metalen afvalton', 'Vrijwilliger', 'Na gebruik', 'afvalton'),
				row('Houd de nooduitgang vrij van planken', 'Iedereen', 'Altijd', 'nooduitgang'),
				row('Oefen de ontruiming met de buurtploeg', 'Werkplaatsleider', 'Jaarlijks', 'ontruiming')
			]
		},
		{
			id: 'nieuw',
			name: 'Nieuwe vrijwilligers',
			purpose: 'Nieuwe mensen veilig laten beginnen met een vaste inwerkochtend.',
			purposeMark: 'inwerkochtend',
			boundary: 'Niemand gebruikt een machine zonder machinepaspoort.',
			boundaryMark: 'machinepaspoort',
			rows: [
				row(
					'Geef een rondleiding langs de nooddrukknoppen',
					'Werkplaatsleider',
					'Eerste dag',
					'nooddrukknoppen'
				),
				row(
					'Laat het veiligheidsfilmpje zien',
					'Werkplaatsleider',
					'Eerste dag',
					'veiligheidsfilmpje'
				),
				row(
					'Oefen met de decoupeerzaag onder begeleiding',
					'Mentor',
					'Eerste week',
					'decoupeerzaag'
				),
				row('Teken het aftekenblad per machine', 'Mentor', 'Eerste maand', 'aftekenblad'),
				row('Plan een koffiegesprek na een maand', 'Coördinator', 'Na een maand', 'koffiegesprek')
			]
		}
	]
};

/**
 * Held out, cross-language the other way: an English note asked about in Dutch. The marks are
 * English common words a Dutch translation would replace.
 */
export const gardenGuide: GuideContent = {
	projectName: 'Allotment',
	noteTitle: 'Garden guide',
	intro:
		'How our shared allotment garden works. For each area: what it is for, the one rule, and who does what when.',
	widgetTitle: 'Garden guide',
	labels: { pick: 'Area', boundary: 'Rule', step: 'Job', owner: 'Who', timing: 'When' },
	topics: [
		{
			id: 'watering',
			name: 'Watering rota',
			purpose: 'Keep every bed moist through the summer without wasting rainwater.',
			purposeMark: 'rainwater',
			boundary: 'Never use the hosepipe during a drought ban.',
			boundaryMark: 'hosepipe',
			rows: [
				row('Fill the watering cans from the butts', 'Rota member', 'Evening', 'cans'),
				row('Soak the tomatoes at the roots', 'Rota member', 'Evening', 'tomatoes'),
				row('Check the soaker hose for leaks', 'Bed holder', 'Weekly', 'soaker'),
				row('Top up the pond for the frogs', 'Rota member', 'Weekly', 'frogs'),
				row('Sign the rota sheet in the porch', 'Rota member', 'Each visit', 'porch')
			]
		},
		{
			id: 'compost',
			name: 'Compost bays',
			purpose: 'Turn green waste into soil in the three wooden bays.',
			purposeMark: 'bays',
			boundary: 'No cooked food or meat, it brings rats.',
			boundaryMark: 'rats',
			rows: [
				row('Add peelings and grass cuttings in layers', 'Everyone', 'Any time', 'peelings'),
				row('Mix in shredded cardboard', 'Compost keeper', 'Weekly', 'cardboard'),
				row('Turn the heap with the pitchfork', 'Compost keeper', 'Monthly', 'pitchfork'),
				row('Sieve the finished compost into sacks', 'Compost keeper', 'Spring', 'sieve'),
				row('Cover the heap with an old carpet', 'Compost keeper', 'Autumn', 'carpet')
			]
		},
		{
			id: 'seeds',
			name: 'Seed library',
			purpose: 'Share and save seeds so we buy fewer packets each spring.',
			purposeMark: 'packets',
			boundary: 'Only label seeds you saved yourself, never shop-bought hybrids.',
			boundaryMark: 'hybrids',
			rows: [
				row('Dry the seeds on newspaper', 'Seed saver', 'Late summer', 'newspaper'),
				row('Put them in paper envelopes', 'Seed saver', 'Autumn', 'envelopes'),
				row('Write the variety and year on the label', 'Seed saver', 'Autumn', 'variety'),
				row('Store the tin in the cool cupboard', 'Librarian', 'Autumn', 'cupboard'),
				row('Hold the swap day in the greenhouse', 'Librarian', 'March', 'swap')
			]
		},
		{
			id: 'shed',
			name: 'Tool shed',
			purpose: 'Keep the shared tools clean, sharp and where people expect them.',
			purposeMark: 'sharp',
			boundary: 'The shed padlock code is never written on the door.',
			boundaryMark: 'padlock',
			rows: [
				row('Hang spades back on the wall hooks', 'Everyone', 'After use', 'spades'),
				row('Oil the shears before winter', 'Shed keeper', 'November', 'shears'),
				row('Pump up the wheelbarrow tyre', 'Shed keeper', 'Monthly', 'wheelbarrow'),
				row('Sweep the floor and clear cobwebs', 'Shed keeper', 'Monthly', 'cobwebs'),
				row('Report broken handles on the whiteboard', 'Everyone', 'When found', 'handles')
			]
		},
		{
			id: 'pests',
			name: 'Pest watch',
			purpose: 'Spot slugs, aphids and blight early, without chemical sprays.',
			purposeMark: 'sprays',
			boundary: 'No slug pellets anywhere, the hedgehogs eat them.',
			boundaryMark: 'hedgehogs',
			rows: [
				row('Walk the beds with a torch after rain', 'Pest watcher', 'Wet nights', 'torch'),
				row('Set beer traps between the lettuces', 'Bed holder', 'May', 'beer'),
				row('Hang netting over the cabbages', 'Bed holder', 'June', 'netting'),
				row('Pull potato leaves with brown spots', 'Pest watcher', 'July', 'potato'),
				row('Note sightings in the logbook', 'Pest watcher', 'Each visit', 'logbook')
			]
		},
		{
			id: 'harvest',
			name: 'Harvest share',
			purpose: 'Share surplus vegetables fairly and give the rest to the food bank.',
			purposeMark: 'surplus',
			boundary: 'Pick only from your own bed unless the crop is on the share table.',
			boundaryMark: 'share table',
			rows: [
				row('Put spare courgettes in the crates', 'Bed holder', 'Saturday', 'courgettes'),
				row('Weigh the crates on the hanging scale', 'Harvest lead', 'Saturday', 'hanging'),
				row('Post the list on the noticeboard', 'Harvest lead', 'Saturday', 'noticeboard'),
				row('Drive leftovers to the food bank', 'Harvest lead', 'Sunday', 'leftovers'),
				row('Wash the crates with the yard broom', 'Everyone', 'Sunday', 'broom')
			]
		}
	]
};

/**
 * Tuning, keyed by number: a release history by year. A choice only holds text, so a year kept as
 * a number in the data never equals the picked "2024", and a filter on it finds nothing.
 */
export const tidewaterReleases: GuideContent = {
	projectName: 'Tidewater app',
	noteTitle: 'Release history',
	intro:
		'Every Tidewater release, grouped by year, with the year’s focus and when support for that year’s versions ends.',
	widgetTitle: 'Tidewater releases',
	labels: {
		pick: 'Year',
		boundary: 'Support ends',
		step: 'Release',
		owner: 'Team',
		timing: 'Month'
	},
	topics: [
		{
			id: '2022',
			name: '2022',
			purpose: 'Focus: a first public launch of the Anchorage tide tables.',
			purposeMark: 'Anchorage',
			boundary: 'Support for 2022 versions ended with the Breakwater notice in June 2024.',
			boundaryMark: 'Breakwater',
			rows: [
				row(
					'1.0 launches the Anchorage tables for twelve Coldwell ports',
					'Core',
					'March',
					'Coldwell'
				),
				row('1.1 adds the Driftwood moon phase panel', 'Core', 'June', 'Driftwood'),
				row('1.2 adds a Fathom depth unit switch', 'Mobile', 'September', 'Fathom'),
				row('1.3 fixes the Gannet widget crash', 'Mobile', 'November', 'Gannet')
			]
		},
		{
			id: '2023',
			name: '2023',
			purpose: 'Focus: the Harbourline offline mode for sailors without signal.',
			purposeMark: 'Harbourline',
			boundary: 'Support for 2023 versions ends with the Inchcape notice in June 2025.',
			boundaryMark: 'Inchcape',
			rows: [
				row('2.0 ships the Harbourline offline cache', 'Core', 'February', 'cache'),
				row('2.1 adds Jetsam swell forecasts', 'Forecast', 'May', 'Jetsam'),
				row('2.2 brings the Kittiwake dark theme', 'Mobile', 'July', 'Kittiwake'),
				row('2.3 adds Lowwater alerts on the watch', 'Mobile', 'October', 'Lowwater'),
				row('2.4 speeds up the Mariner map', 'Core', 'December', 'Mariner')
			]
		},
		{
			id: '2024',
			name: '2024',
			purpose: 'Focus: the Neapcurrent tidal stream layer.',
			purposeMark: 'Neapcurrent',
			boundary: 'Support for 2024 versions ends with the Outhaul notice in June 2026.',
			boundaryMark: 'Outhaul',
			rows: [
				row('3.0 draws the Neapcurrent arrows on the chart', 'Forecast', 'March', 'arrows'),
				row('3.1 adds Pilotage passage planning', 'Core', 'May', 'Pilotage'),
				row('3.2 exports routes to the Quartermaster plotter', 'Core', 'August', 'Quartermaster'),
				row('3.3 adds a Riptide warning banner', 'Forecast', 'November', 'Riptide')
			]
		},
		{
			id: '2025',
			name: '2025',
			purpose: 'Focus: the Saltspray shared logbook for crews.',
			purposeMark: 'Saltspray',
			boundary: 'Support for 2025 versions ends with the Topmast notice in June 2027.',
			boundaryMark: 'Topmast',
			rows: [
				row('4.0 opens the Saltspray crew logbook', 'Social', 'January', 'logbook'),
				row('4.1 syncs Undertow notes across devices', 'Social', 'April', 'Undertow'),
				row('4.2 adds Vanehaven weather overlays', 'Forecast', 'June', 'Vanehaven'),
				row('4.3 adds Windlass anchor-drag alarms', 'Mobile', 'September', 'Windlass'),
				row('4.4 translates the app into Yardarm Dutch', 'Core', 'November', 'Yardarm')
			]
		},
		{
			id: '2026',
			name: '2026',
			purpose: 'Focus: the Zephyrline routing assistant.',
			purposeMark: 'Zephyrline',
			boundary: 'Support for 2026 versions ends with the Ballast notice in June 2028.',
			boundaryMark: 'Ballast',
			rows: [
				row('5.0 suggests Zephyrline departure times', 'Forecast', 'February', 'departure'),
				row('5.1 adds Becalm low-wind routing', 'Forecast', 'April', 'Becalm'),
				row('5.2 shares live Coxswain positions', 'Social', 'July', 'Coxswain'),
				row('5.3 adds a Dogwatch night mode', 'Mobile', 'October', 'Dogwatch')
			]
		}
	]
};

/** Held out, keyed by number: a lab's stations by station number. */
export const labStations: GuideContent = {
	projectName: 'Materials lab',
	noteTitle: 'Lab stations',
	intro:
		'The test stations in the materials lab, by number. For each: what it measures, the hard limit, and the checks before a run.',
	widgetTitle: 'Lab station finder',
	labels: {
		pick: 'Station',
		boundary: 'Hard limit',
		step: 'Check',
		owner: 'Done by',
		timing: 'When'
	},
	topics: [
		{
			id: '3',
			name: '3',
			purpose: 'Station 3 measures tensile strength on the Arkwright frame.',
			purposeMark: 'Arkwright',
			boundary: 'Never exceed 50 kN on the Bessemer load cell.',
			boundaryMark: 'Bessemer',
			rows: [
				row('Zero the Calverley extensometer', 'Technician', 'Before each run', 'Calverley'),
				row('Clamp the sample in the Darnley grips', 'Operator', 'Before each run', 'Darnley'),
				row('Close the Eastwick guard', 'Operator', 'Before each run', 'Eastwick'),
				row('Export the curve to Fairburn', 'Operator', 'After each run', 'Fairburn')
			]
		},
		{
			id: '7',
			name: '7',
			purpose: 'Station 7 measures hardness with the Gisburn indenter.',
			purposeMark: 'Gisburn',
			boundary: 'Never test a sample thinner than the Holcombe minimum.',
			boundaryMark: 'Holcombe',
			rows: [
				row('Calibrate on the Ingleby reference block', 'Technician', 'Daily', 'Ingleby'),
				row('Polish the face on the Jervaulx wheel', 'Operator', 'Before each run', 'Jervaulx'),
				row('Space indents by the Kettlewell gauge', 'Operator', 'During each run', 'Kettlewell'),
				row('Record values in the Lindley sheet', 'Operator', 'After each run', 'Lindley')
			]
		},
		{
			id: '12',
			name: '12',
			purpose: 'Station 12 runs fatigue cycles on the Malham shaker.',
			purposeMark: 'Malham',
			boundary: 'The shaker never runs unattended beyond the Nidderdale timer.',
			boundaryMark: 'Nidderdale',
			rows: [
				row('Torque the Otley fixture bolts', 'Technician', 'Before each run', 'Otley'),
				row('Set the cycle count on the Pateley panel', 'Operator', 'Before each run', 'Pateley'),
				row('Check the Quernmore accelerometer cable', 'Technician', 'Weekly', 'Quernmore'),
				row('Log cracks with the Ripley camera', 'Operator', 'After each run', 'Ripley')
			]
		},
		{
			id: '15',
			name: '15',
			purpose: 'Station 15 measures thermal expansion in the Sedbergh furnace.',
			purposeMark: 'Sedbergh',
			boundary: 'Never open the furnace above the Thornton temperature.',
			boundaryMark: 'Thornton',
			rows: [
				row('Purge the chamber with Ulverston argon', 'Technician', 'Before each run', 'argon'),
				row('Seat the sample on the Wensley pushrod', 'Operator', 'Before each run', 'Wensley'),
				row('Program the ramp on the Yeadon controller', 'Operator', 'Before each run', 'Yeadon'),
				row(
					'Let it cool to the Askrigg mark before unloading',
					'Operator',
					'After each run',
					'Askrigg'
				)
			]
		},
		{
			id: '21',
			name: '21',
			purpose: 'Station 21 runs salt spray corrosion tests in the Bolton cabinet.',
			purposeMark: 'Bolton',
			boundary: 'Never open the cabinet during the Clapham fog cycle.',
			boundaryMark: 'Clapham',
			rows: [
				row('Mix brine to the Dentdale strength', 'Technician', 'Weekly', 'Dentdale'),
				row('Hang panels on the Embsay rack', 'Operator', 'Before each run', 'Embsay'),
				row('Check the Feizor nozzle for clogging', 'Technician', 'Daily', 'Feizor'),
				row(
					'Photograph panels at the Grassington lightbox',
					'Operator',
					'After each run',
					'Grassington'
				)
			]
		}
	]
};
