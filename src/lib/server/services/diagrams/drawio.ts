import { decodeHTMLStrict } from 'entities';
import createDOMPurify from 'dompurify';
import type { WindowLike } from 'dompurify';
import { JSDOM } from 'jsdom';
import { ValidationError } from '$lib/errors';
/** Read draw.io label attributes in document order without applying display/search policy. */
const drawioLabelValues = (document: Document): readonly string[] =>
	Array.from(document.querySelectorAll('mxCell, object, UserObject'))
		.flatMap((element) => [element.getAttribute('label'), element.getAttribute('value')])
		.filter((value): value is string => value !== null);

const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href']);
const REFERENCE_ATTRIBUTES = ['parent', 'source', 'target'] as const;
const GEOMETRY_ATTRIBUTES = ['x', 'y', 'width', 'height'] as const;

const elementChildren = (element: Element): Element[] => Array.from(element.children) as Element[];

const directChildrenNamed = (element: Element, name: string): Element[] =>
	elementChildren(element).filter((child) => child.nodeName === name);

const unsafeUrl = (value: string): boolean => {
	const normalized = Array.from(value.trim())
		.filter((character) => character.charCodeAt(0) > 32)
		.join('')
		.toLowerCase();
	if (!normalized || normalized.startsWith('#')) return false;
	return !normalized.startsWith('https://');
};

/**
 * A draw.io style is `key=value;key=value;`, and some of those values are URLs.
 *
 * `image=` is the one that matters: draw.io writes a pasted or imported picture
 * straight into the style as a data URI, and it spells it `data:image/png,<payload>`
 * rather than `data:image/png;base64,<payload>` precisely because the semicolon is
 * its own pair separator. Base64 has no semicolon either, so splitting on `;` is
 * safe against draw.io's own output.
 */
const styleValues = (style: string): readonly string[] =>
	style.split(';').flatMap((pair) => {
		const separator = pair.indexOf('=');
		return separator === -1 ? [] : [pair.slice(separator + 1).trim()];
	});

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * What a style value may point at.
 *
 * Raster only, deliberately. `data:image/svg+xml` is the other thing draw.io
 * writes here, and an SVG can carry script — so admitting it would rest the
 * guarantee on the document never being rendered anywhere but draw.io's own
 * sandboxed frame, which is a promise this file cannot keep on behalf of every
 * future reader of `source`. A pasted SVG is refused by name below, and the
 * message says to insert it as a shape instead.
 *
 * The subtype may end the fragment, because `styleValues` split on the `;` that
 * a `data:image/png;base64,…` spelling puts right after it. draw.io writes the
 * comma form to avoid exactly that collision, but a document that arrived from
 * anywhere else should still be judged on its media type rather than on which
 * of the two spellings it used.
 */
const SAFE_STYLE_URL = /^(?:https:\/\/|data:image\/(?:png|jpe?g|gif|webp)(?:[,;]|$))/i;
const EMBEDDED_SVG = /^data:image\/svg\+xml(?:[,;]|$)/i;

/** Which cell a reader has to go and find, for a message they can act on. */
const locate = (element: Element): string => {
	const id = element.closest('[id]')?.getAttribute('id')?.trim();
	return id ? `cell "${id}"` : `a ${element.nodeName} element`;
};

const excerpt = (value: string): string => (value.length > 60 ? `${value.slice(0, 60)}…` : value);

const decodeNamedEntity = (entity: string): string | undefined => {
	const decoded = decodeHTMLStrict(entity);
	return decoded === entity ? undefined : decoded;
};

/** The five references XML defines itself; everything else is an HTML name. */
const XML_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos']);

/**
 * Rewrite HTML named entities as numeric character references.
 *
 * draw.io labels come from a rich-text editor, so `&nbsp;` and friends appear in
 * ordinary diagrams — and an XML parser, which knows only the five XML entities,
 * rejects the whole document with "undefined entity". Rewriting to `&#160;` keeps
 * the character and makes the document parseable.
 *
 * Numeric references rather than the literal character on purpose: a numeric
 * reference can never re-introduce markup, so this cannot smuggle a `<` past the
 * checks that run after parsing. A name with no HTML meaning is left untouched
 * and still fails the parse, which is the honest answer for it.
 */
const normalizeEntities = (source: string): string =>
	source.replace(/&([A-Za-z][A-Za-z0-9]{1,31});/g, (match, name: string) => {
		if (XML_ENTITIES.has(name.toLowerCase())) return match;
		const decoded = decodeNamedEntity(match);
		if (decoded === undefined) return match;
		return Array.from(decoded)
			.map((character) => `&#${character.codePointAt(0)};`)
			.join('');
	});

/**
 * A document whose markup arrived as character references rather than markup.
 *
 * A model that HTML-escapes its own output sends `&lt;mxfile&gt;…`, which is a
 * well-formed *text node* and nothing else, so the parser answers
 * "text data outside of root node" at 1:1 — true, and useless to whoever has to
 * fix it. `normalizeEntities` cannot help: `lt` is one of the five references
 * XML defines, so it is deliberately left alone.
 *
 * Detected by absence: real draw.io XML opens with a literal `<`, and no amount
 * of escaped content inside labels changes that.
 */
const isEscapedMarkup = (source: string): boolean =>
	!source.includes('<') && /&(?:lt|#0*60|#x0*3c);/i.test(source);

const parseXml = (source: string, label: string): JSDOM => {
	try {
		return new JSDOM(normalizeEntities(source), { contentType: 'text/xml' });
	} catch (error) {
		throw new ValidationError(
			`${label} is malformed: ${error instanceof Error ? error.message : String(error)}`
		);
	}
};

/** One attribute, lowercased once so no check has to remember to. */
interface NamedAttribute {
	readonly name: string;
	readonly value: string;
}

/**
 * A check answers with what is wrong, or with nothing.
 *
 * A returned sentence rather than a thrown error, so each check is a plain
 * function of its input: the loop below owns the raising, and a reader can see
 * all three rules side by side instead of tracing which `continue` skips what.
 */
type AttributeCheck = (attribute: NamedAttribute, where: string) => string | undefined;

/**
 * Escaped markup, wherever it lands.
 *
 * Global on purpose, unlike the URL rules: a draw.io label is HTML from a
 * rich-text editor, so a handler or a `<script` can arrive in any attribute,
 * and it is a real vector in all of them.
 */
const noSmuggledMarkup: AttributeCheck = ({ name, value }) => {
	if (name.startsWith('on')) return 'draw.io XML cannot contain event handlers.';
	if (/<\s*script\b/i.test(value)) return 'draw.io XML cannot contain scripts.';
	if (/\bon[a-z]+\s*=/i.test(value)) return 'draw.io XML cannot contain event handlers.';
	return undefined;
};

/**
 * The attributes something will actually follow.
 *
 * `unsafeUrl` admits only `https://` and a `#` fragment, so it already covers
 * every scheme a separate `javascript:|vbscript:|data:` test would have listed.
 */
const safeUrlAttribute: AttributeCheck = ({ name, value }, where) =>
	URL_ATTRIBUTES.has(name) && unsafeUrl(value)
		? `draw.io XML contains an unsafe URL in the ${name} of ${where}: ${excerpt(value)}`
		: undefined;

const styleUrlComplaint = (styled: string, where: string): string | undefined => {
	if (!HAS_SCHEME.test(styled) || SAFE_STYLE_URL.test(styled)) return undefined;
	if (EMBEDDED_SVG.test(styled))
		return `draw.io XML embeds an SVG image in the style of ${where}. Insert it as a shape rather than pasting the image.`;
	return `draw.io XML contains an unsafe URL in the style of ${where}: ${excerpt(styled)}`;
};

/**
 * The URL-valued halves of a style, and the CSS functions a style may not use.
 *
 * Both of these used to run over every attribute of every element, and that
 * refused two ordinary documents. A label reading "Data: user records" matched
 * the scheme test, and so did the `image=` draw.io writes into a style for any
 * pasted picture — so an ordinary edit made a diagram permanently unsavable,
 * with a message that named nothing the author could go and fix.
 */
const safeStyle: AttributeCheck = ({ name, value }, where) => {
	if (name !== 'style') return undefined;
	const url = styleValues(value)
		.map((styled) => styleUrlComplaint(styled, where))
		.find((complaint) => complaint !== undefined);
	if (url) return url;
	return /(?:url\s*\(|@import|expression\s*\()/i.test(value)
		? `draw.io XML contains an unsafe style on ${where}: ${excerpt(value)}`
		: undefined;
};

const ATTRIBUTE_CHECKS: readonly AttributeCheck[] = [noSmuggledMarkup, safeUrlAttribute, safeStyle];

const assertSafeAttributes = (document: Document): void => {
	for (const element of Array.from(document.querySelectorAll('*'))) {
		if (element.nodeName.toLowerCase() === 'script')
			throw new ValidationError('draw.io XML cannot contain scripts.');
		const where = locate(element);
		for (const attribute of Array.from(element.attributes)) {
			const named = { name: attribute.name.toLowerCase(), value: attribute.value };
			for (const check of ATTRIBUTE_CHECKS) {
				const complaint = check(named, where);
				if (complaint) throw new ValidationError(complaint);
			}
		}
	}
};

const assertGraphReferences = (model: Element): void => {
	const cells = Array.from(model.querySelectorAll('mxCell'));
	const ids = new Set<string>();
	for (const cell of cells) {
		const id = cell.getAttribute('id')?.trim();
		if (!id) throw new ValidationError('Every draw.io cell requires an id.');
		if (ids.has(id)) throw new ValidationError(`Duplicate draw.io cell id: ${id}`);
		ids.add(id);
	}
	if (!ids.has('0') || !ids.has('1'))
		throw new ValidationError('draw.io XML requires root cells 0 and 1.');
	for (const cell of cells) {
		for (const attribute of REFERENCE_ATTRIBUTES) {
			const reference = cell.getAttribute(attribute)?.trim();
			if (reference && !ids.has(reference))
				throw new ValidationError(`draw.io cell has an invalid ${attribute} reference.`);
		}
	}
};

const assertFiniteGeometry = (model: Element): void => {
	for (const geometry of Array.from(model.querySelectorAll('mxGeometry, mxPoint, mxRectangle'))) {
		for (const attribute of GEOMETRY_ATTRIBUTES) {
			const raw = geometry.getAttribute(attribute);
			if (raw === null) continue;
			if (!raw.trim() || !Number.isFinite(Number(raw)))
				throw new ValidationError(`draw.io geometry ${attribute} must be finite.`);
		}
	}
};

const validateDrawioXml = (source: string): string => {
	const normalized = source.trim();
	if (!normalized) throw new ValidationError('draw.io XML is required.');
	// Checked before parsing so the answer names the mistake. Deliberately not
	// unescaped and retried: that would repair a document nobody verified, and
	// `assertSafeAttributes` below relies on escaped values staying escaped.
	if (isEscapedMarkup(normalized))
		throw new ValidationError(
			'draw.io XML is HTML-escaped: the source begins with "&lt;" rather than "<". Send the raw XML, escaping only inside attribute values.'
		);
	if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(normalized))
		throw new ValidationError('draw.io XML cannot contain declarations or entities.');

	const dom = parseXml(normalized, 'draw.io XML');
	try {
		const document = dom.window.document;
		const mxfile = document.documentElement;
		if (mxfile.nodeName !== 'mxfile')
			throw new ValidationError('draw.io XML must have an mxfile root.');
		const diagrams = directChildrenNamed(mxfile, 'diagram');
		if (!diagrams.length) throw new ValidationError('draw.io XML requires a diagram.');
		for (const diagram of diagrams) {
			const models = directChildrenNamed(diagram, 'mxGraphModel');
			if (models.length !== 1)
				throw new ValidationError('Each draw.io diagram requires one uncompressed mxGraphModel.');
			const roots = directChildrenNamed(models[0]!, 'root');
			if (roots.length !== 1) throw new ValidationError('draw.io XML requires a graph root.');
			assertGraphReferences(models[0]!);
			assertFiniteGeometry(models[0]!);
		}
		assertSafeAttributes(document);
		return normalized;
	} finally {
		dom.window.close();
	}
};

/**
 * A picture an `<image>` carries inline, as draw.io's export writes it when it embeds images.
 * Even an embedded SVG cannot run script here: a stored preview is only ever shown through an
 * `<img>` (`safe-svg-preview.svelte`) or rasterized through one (`diagram-rendering.ts`), and an
 * SVG drawn as an image runs no script and loads nothing.
 */
const EMBEDDED_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]*$/i;

/**
 * Whether a preview may keep an attribute. A reference may point inside the SVG, or be the
 * picture an `<image>` embeds; it never names anything to fetch. No other value may carry a
 * script, a `data:` payload or an outside address.
 */
const safeSvgAttribute = (element: Element, name: string, value: string): boolean => {
	if (name.startsWith('on')) return false;
	if (URL_ATTRIBUTES.has(name))
		return (
			value.trim().startsWith('#') ||
			(element.nodeName.toLowerCase() === 'image' &&
				name !== 'src' &&
				EMBEDDED_IMAGE.test(value.trim()))
		);
	return !(
		/\b(?:javascript|vbscript|data)\s*:/i.test(value) ||
		/url\s*\(\s*['"]?(?!#)/i.test(value) ||
		/@import|expression\s*\(/i.test(value)
	);
};

/**
 * How many references may follow one another: a `use` that draws an element that holds a `use`.
 *
 * Two is what draw.io 32.7.7 (vendored in `assets/drawio`) writes for a picture. `getImageDef`
 * writes one: a place on the page draws the `symbol` that holds the picture. The editor's image
 * embedding writes two: the `symbol` draws a picture it shares with another `symbol`.
 * `createSvgImageSymbol` copies an SVG icon's own markup into the `symbol`, so there the icon
 * decides; an icon that nests its own references deeper is not drawn, as before `use` was kept.
 *
 * A browser draws a nested reference again at every place, so the work multiplies with each
 * level: Chromium took 0.6 s to draw ten references nested five deep, and 6.7 s nested six deep.
 * This limits what `use` adds. It is not a limit on what a preview costs to draw: the picture
 * inside an embedded SVG `image` is not read here.
 */
const LONGEST_REFERENCE_CHAIN = 2;

/**
 * The address of an element of the same document, as draw.io writes its own ids. A browser
 * decodes an address before it looks the element up, so `#%62` draws the element `b`; only an
 * address that reads the same before and after decoding is followed.
 */
const PLAIN_REFERENCE = /^#[\w.:-]+$/;

/**
 * The element a `use` draws. draw.io writes the address twice, as `href` and as `xlink:href`;
 * two that disagree name no one element.
 */
const referenced = (use: Element, named: ReadonlyMap<string, Element>): Element | undefined => {
	const addresses = new Set(
		['href', 'xlink:href'].flatMap((name) => use.getAttribute(name)?.trim() ?? [])
	);
	const [address] = addresses;
	return addresses.size === 1 && address && PLAIN_REFERENCE.test(address)
		? named.get(address.slice(1))
		: undefined;
};

/** Each given element and everything that holds it. An element already seen ends the climb. */
const withAncestors = (elements: readonly Element[]): ReadonlySet<Element> => {
	const seen = new Set<Element>();
	for (const element of elements)
		for (let at: Element | null = element; at && !seen.has(at); at = at.parentElement) seen.add(at);
	return seen;
};

/**
 * Every `use` a preview may not keep: one that names nothing, loops, or starts a chain longer
 * than `LONGEST_REFERENCE_CHAIN`.
 *
 * Each round finds the references that end one step later than the round before: those whose
 * target holds no reference that is still unsettled. A reference in a loop never settles. Every
 * round reads the document once, so the check costs the same however the references nest.
 *
 * Removing these is the only change after the ids are read, and a removed `use` holds nothing
 * and is named by no kept `use`: a `use` that names an unsettled one stays unsettled itself.
 */
const unboundedReferences = (document: Document): Element[] => {
	const uses = Array.from(document.querySelectorAll('use'));
	// A `use` draws only what it names, and draw.io writes none that holds anything. Emptied, a
	// `use` that is removed takes no id with it, so each id still names the element read here.
	for (const use of uses) use.replaceChildren();
	// A browser draws the first element that carries an id.
	const named = new Map<string, Element>();
	for (const element of Array.from(document.querySelectorAll('[id]'))) {
		const id = element.getAttribute('id') ?? '';
		if (!named.has(id)) named.set(id, element);
	}
	const targets = new Map(
		uses.filter((use) => use.isConnected).map((use) => [use, referenced(use, named)] as const)
	);
	let unsettled = Array.from(targets.keys());
	for (let step = 0; step < LONGEST_REFERENCE_CHAIN; step += 1) {
		const holdsUnsettled = withAncestors(unsettled);
		unsettled = unsettled.filter((use) => {
			const target = targets.get(use);
			return !target || holdsUnsettled.has(target);
		});
	}
	return unsettled;
};

const purifierWindow = (window: JSDOM['window']): WindowLike => ({
	DocumentFragment: window.DocumentFragment,
	HTMLTemplateElement: window.HTMLTemplateElement,
	Node: window.Node,
	Element: window.Element,
	NodeFilter: window.NodeFilter,
	NamedNodeMap: window.NamedNodeMap,
	HTMLFormElement: window.HTMLFormElement,
	DOMParser: window.DOMParser,
	document: window.document,
	trustedTypes: window.trustedTypes
});

const sanitizeDrawioSvg = (source: string): string => {
	const normalized = source.trim();
	if (!normalized) throw new ValidationError('A draw.io SVG preview is required.');

	const window = new JSDOM('').window;
	try {
		const purifier = createDOMPurify(purifierWindow(window));
		const sanitized = purifier.sanitize(normalized, {
			USE_PROFILES: { svg: true, svgFilters: true },
			// draw.io draws a picture a diagram shows more than once with a `use` at each place.
			// DOMPurify drops `use` because it can name another file; `safeSvgAttribute` and
			// `unboundedReferences` below keep only one that stays inside this document.
			ADD_TAGS: ['use'],
			FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed', 'style'],
			FORBID_ATTR: ['onload', 'onclick', 'onerror', 'onbegin', 'onend']
		});
		const svgDom = parseXml(String(sanitized), 'SVG preview');
		try {
			const document = svgDom.window.document;
			if (document.documentElement.nodeName.toLowerCase() !== 'svg')
				throw new ValidationError('The preview must be an SVG document.');
			for (const element of Array.from(document.querySelectorAll('*'))) {
				for (const attribute of Array.from(element.attributes))
					if (!safeSvgAttribute(element, attribute.name.toLowerCase(), attribute.value))
						element.removeAttribute(attribute.name);
			}
			for (const use of unboundedReferences(document)) use.remove();
			return document.documentElement.outerHTML;
		} finally {
			svgDom.window.close();
		}
	} finally {
		window.close();
	}
};

/**
 * Every cell but the root and its layers draws something. The root has no parent and each layer's
 * parent is the root, `0`; a shape, an edge or the cell inside a labelled `object` has another.
 */
const countDrawnCells = (source: string): number => {
	const dom = parseXml(source, 'draw.io XML');
	try {
		return dom.window.document.querySelectorAll('mxCell[parent]:not([parent="0"])').length;
	} finally {
		dom.window.close();
	}
};

export interface DrawioLabels {
	read(source: string): readonly string[];
}
/** Decode XML attributes and rich HTML labels; callers apply label policy. */
const readDrawioLabels = (source: string): readonly string[] => {
	const xmlDom = parseXml(source, 'draw.io XML');
	const htmlDom = new JSDOM('');
	try {
		const body = htmlDom.window.document.body;
		// draw.io labels come from a rich-text editor, so the value is HTML. The
		// walk is shared with the browser; only this decoding differs.
		return drawioLabelValues(xmlDom.window.document).map((html) => {
			body.textContent = '';
			body.innerHTML = html;
			return body.textContent ?? '';
		});
	} finally {
		xmlDom.window.close();
		htmlDom.window.close();
	}
};

export interface DrawioXmlContentValidator {
	validate(source: string): string;
}

export interface DrawioSvgPreviewSanitizer {
	sanitize(source: string): string;
}

export interface DrawioCellCounter {
	/** How many cells a validated draw.io document draws, across all its pages. */
	drawnCells(source: string): number;
}

/** Every draw.io document check, for a controller that validates, previews and reads labels. */
export interface DrawioDocuments
	extends DrawioXmlContentValidator, DrawioSvgPreviewSanitizer, DrawioLabels, DrawioCellCounter {}

/** draw.io documents: structural validation, safe SVG previews and label reading. */
export class DrawioDocumentService implements DrawioDocuments {
	validate(source: string): string {
		return validateDrawioXml(source);
	}
	sanitize(source: string): string {
		return sanitizeDrawioSvg(source);
	}
	read(source: string): readonly string[] {
		return readDrawioLabels(source);
	}
	drawnCells(source: string): number {
		return countDrawnCells(source);
	}
}
