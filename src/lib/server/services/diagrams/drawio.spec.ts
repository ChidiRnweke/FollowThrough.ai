import { describe, expect, it } from 'vitest';
import { DrawioDocumentService } from './drawio';
import { VALID_DRAWIO_XML } from '$lib/testing/diagrams/fixtures/drawio';

describe('Untrusted draw.io XML invariants', () => {
	it('accepts uncompressed mxfile graph XML', () => {
		expect(new DrawioDocumentService().validate(VALID_DRAWIO_XML)).toBe(VALID_DRAWIO_XML);
	});

	it('accepts the HTML entities draw.io puts in rich-text labels', () => {
		expect(
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace('</root>', '<mxCell id="e" parent="1" value="A&nbsp;B"/></root>')
			)
		).toContain('&nbsp;');
	});

	it('rejects an entity name with no HTML meaning', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="e" parent="1" value="&bogusname;"/></root>'
				)
			)
		).toThrow('malformed');
	});

	it('rejects malformed XML', () => {
		expect(() => new DrawioDocumentService().validate('<mxfile>')).toThrow('malformed');
	});

	// The failure this check exists for: a model that escapes its own output sends
	// a document that is one long text node, and the parser could only answer
	// "text data outside of root node" at 1:1 — true, and no help to anyone.
	it('says so when the whole document arrived HTML-escaped', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replaceAll('<', '&lt;').replaceAll('>', '&gt;')
			)
		).toThrow('HTML-escaped');
	});

	it('still accepts escaped markup inside a label', () => {
		expect(
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="e" parent="1" value="&lt;b&gt;A&lt;/b&gt;"/></root>'
				)
			)
		).toContain('&lt;b&gt;');
	});

	it('rejects document type declarations', () => {
		expect(() =>
			new DrawioDocumentService().validate(`<!DOCTYPE mxfile>${VALID_DRAWIO_XML}`)
		).toThrow('declarations');
	});

	it('rejects script elements', () => {
		expect(() =>
			new DrawioDocumentService().validate(VALID_DRAWIO_XML.replace('</root>', '<script/></root>'))
		).toThrow('scripts');
	});

	it('rejects event handlers', () => {
		expect(() =>
			new DrawioDocumentService().validate(VALID_DRAWIO_XML.replace('id="2"', 'id="2" onclick="x"'))
		).toThrow('event handlers');
	});

	it('rejects encoded scripts in cell values', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace('API &amp; worker', '&lt;script&gt;alert(1)&lt;/script&gt;')
			)
		).toThrow('scripts');
	});

	it('rejects encoded event handlers in cell values', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace('API &amp; worker', '&lt;img onerror=&quot;x&quot;&gt;')
			)
		).toThrow('event handlers');
	});

	it('rejects unsafe URLs', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace('id="2"', 'id="2" href="javascript:alert(1)"')
			)
		).toThrow('unsafe URL');

		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace('id="2"', 'id="2" href="javascript:alert(1)"')
			)
		).toThrow('cell "2"');
	});

	it('accepts the raster image draw.io writes into a style when a picture is pasted', () => {
		expect(
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="p" parent="1" style="shape=image;image=data:image/png,iVBORw0KGgo="/></root>'
				)
			)
		).toContain('data:image/png');
	});

	it('accepts a raster image spelled with the base64 marker the style separator splits on', () => {
		expect(
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="b" parent="1" style="image=data:image/png;base64,iVBORw0KGgo="/></root>'
				)
			)
		).toContain('base64');
	});

	it('accepts a label that merely reads like a scheme', () => {
		expect(
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="d" parent="1" value="Data: user records"/></root>'
				)
			)
		).toContain('Data: user records');
	});

	it('rejects a document scheme smuggled into a style', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="h" parent="1" style="image=data:text/html,PGltZyBzcmM9eD4="/></root>'
				)
			)
		).toThrow('unsafe URL');
	});

	it('refuses a pasted SVG by name, because an SVG can carry script', () => {
		expect(() =>
			new DrawioDocumentService().validate(
				VALID_DRAWIO_XML.replace(
					'</root>',
					'<mxCell id="s" parent="1" style="shape=image;image=data:image/svg+xml,PHN2Zy8+"/></root>'
				)
			)
		).toThrow('Insert it as a shape');
	});

	it('rejects missing cell references', () => {
		expect(() =>
			new DrawioDocumentService().validate(VALID_DRAWIO_XML.replace('target="2"', 'target="99"'))
		).toThrow('invalid target');
	});

	it('rejects non-finite geometry', () => {
		expect(() =>
			new DrawioDocumentService().validate(VALID_DRAWIO_XML.replace('width="120"', 'width="NaN"'))
		).toThrow('must be finite');
	});
});

describe('Draw.io preview and retrieval invariants', () => {
	it('removes scripts from exported SVG previews', () => {
		const result = new DrawioDocumentService().sanitize(
			'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><a href="https://tracker.example"><text>Safe</text></a><rect fill="url(https://tracker.example/pixel)" /></svg>'
		);
		expect(result).not.toContain('<script');
		expect(result).not.toContain('tracker.example');
	});

	it('keeps the pictures an exported preview embeds, and no address to fetch', () => {
		const png = 'data:image/png;base64,iVBORw0KGgo=';
		const svg = 'data:image/svg+xml;base64,PHN2Zy8+';
		const result = new DrawioDocumentService().sanitize(
			[
				'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
				`<image href="${png}"/>`,
				`<image xlink:href="${svg}"/>`,
				'<image href="https://app.diagrams.net/img/lib/azure2/networking/Virtual_Networks.svg"/>',
				'<image href="data:text/html;base64,PHNjcmlwdD4="/>',
				'<image href="javascript:alert(1)"/>',
				`<a href="${png}"><text>Link</text></a>`,
				'</svg>'
			].join('')
		);
		expect({
			png: result.includes(png),
			svg: result.includes(svg),
			outside: result.includes('app.diagrams.net'),
			html: result.includes('data:text/html'),
			script: result.includes('javascript:'),
			link: (result.match(new RegExp(png.replace(/[+/]/g, '\\$&'), 'g')) ?? []).length
		}).toEqual({ png: true, svg: true, outside: false, html: false, script: false, link: 1 });
	});

	// draw.io writes a picture a diagram shows more than once as one `symbol`, and draws it with a
	// `use` at each place. Without the `use` the picture is stored and never drawn.
	it('keeps each place a preview draws a shared picture', () => {
		const picture = 'data:image/svg+xml;base64,PHN2Zy8+';
		const result = new DrawioDocumentService().sanitize(
			[
				'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
				`<defs><symbol id="mx-image-a" viewBox="0 0 20 20"><image width="20" height="20" xlink:href="${picture}"/></symbol></defs>`,
				'<use href="#mx-image-a" xlink:href="#mx-image-a" x="10" y="10" width="20" height="20"/>',
				'<use href="#mx-image-a" xlink:href="#mx-image-a" x="60" y="10" width="20" height="20"/>',
				'</svg>'
			].join('')
		);
		expect(result.match(/<use [^>]*href="#mx-image-a"[^>]*x="\d+"/g)).toHaveLength(2);
	});

	// The editor's export shares one picture between two symbols that scale it differently: each
	// symbol holds a `use` of the picture itself.
	it('keeps a shared picture that its symbol draws by reference', () => {
		const picture = 'data:image/png;base64,iVBORw0KGgo=';
		const result = new DrawioDocumentService().sanitize(
			[
				'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
				`<defs><image id="mx-data-a" width="20" height="20" xlink:href="${picture}"/>`,
				'<symbol id="mx-image-a" viewBox="0 0 20 20"><use href="#mx-data-a" xlink:href="#mx-data-a"/></symbol></defs>',
				'<use href="#mx-image-a" xlink:href="#mx-image-a" x="10" y="10" width="20" height="20"/>',
				'</svg>'
			].join('')
		);
		expect(result.match(/<use /g)).toHaveLength(2);
	});

	// The editor can also write an SVG picture's own shapes into the symbol, and a picture may
	// reuse a shape of its own.
	it('keeps a shared picture whose symbol holds its shapes', () => {
		const result = new DrawioDocumentService().sanitize(
			[
				'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
				'<defs><symbol id="mx-symbol-a" viewBox="0 0 20 20"><path id="mx-symbol-a-dot" d="M0 0h4v4z"/>',
				'<use href="#mx-symbol-a-dot" y="8"/></symbol></defs>',
				'<use href="#mx-symbol-a" xlink:href="#mx-symbol-a" x="10" y="10" width="20" height="20"/>',
				'</svg>'
			].join('')
		);
		expect(result.match(/<use /g)).toHaveLength(2);
	});

	const references = (page: string, shared: string): string[] =>
		Array.from(
			new DrawioDocumentService()
				.sanitize(
					`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs>${shared}</defs>${page}</svg>`
				)
				.matchAll(/<use [^>]*\bx="(\d+)"/g),
			(match) => match[1] ?? ''
		);

	// A chain of references may be no longer than draw.io writes. A browser draws every nested
	// reference again at each place, and Chromium took 6.7 s to draw ten references nested six deep.
	it('removes a reference that names nothing, loops or nests deeper than draw.io writes', () => {
		expect(
			references(
				[
					'<use href="#missing" x="1"/>',
					'<use href="#loop" x="2"/>',
					'<use href="#outer" x="3"/>',
					'<use href="#middle" x="4"/>',
					'<use href="#inner" x="5"/>',
					'<use href="#shape" x="6"/>'
				].join(''),
				[
					'<g id="shape"><rect width="4" height="4"/></g>',
					'<symbol id="loop"><use href="#loop"/></symbol>',
					'<symbol id="outer"><use href="#middle"/></symbol>',
					'<symbol id="middle"><use href="#inner"/></symbol>',
					'<symbol id="inner"><use href="#shape"/></symbol>'
				].join('')
			)
		).toEqual(['5', '6']);
	});

	// A browser decodes an address before it looks the element up, so `#%62` draws the element
	// `b`. Read as written, it would name a harmless decoy and hide a chain of any length.
	it('removes a reference whose address is not a plain id or leaves the document', () => {
		expect(
			references(
				[
					'<use href="https://tracker.example/sprite.svg#a" x="1"/>',
					'<use href="#%62" x="2"/>',
					'<use href="# b" x="3"/>',
					'<use href="#b\\" x="4"/>',
					'<use href="#b" xlink:href="#a" x="5"/>',
					'<use href="#b" xlink:href="#b" x="6"/>'
				].join(''),
				'<rect id="a" width="4" height="4"/><rect id="b" width="4" height="4"/><rect id="%62" width="4" height="4"/>'
			)
		).toEqual(['6']);
	});

	// The check reads which element an id names, so nothing it removes may carry an id away. A
	// `use` that names nothing could hold a harmless first `b`; once removed, `#b` would draw the
	// second `b`, which was never checked.
	it('removes a long chain whose first target hides inside a reference', () => {
		expect(
			references(
				'<use href="#b" x="1"/>',
				[
					'<use href="#nothing"><rect id="b" width="4" height="4"/></use>',
					'<g id="b"><use href="#c"/></g>',
					'<g id="c"><use href="#d"/></g>',
					'<rect id="d" width="4" height="4"/>'
				].join('')
			)
		).toEqual([]);
	});

	// Checking a reference must not cost more as other references are added. A 36 KB preview of
	// this shape took 12 s to check when every reference walked its own target again, and the
	// check runs on the request that publishes a diagram.
	it('checks a preview with many nested references in the time a request has', () => {
		const many = Array.from({ length: 600 }, (_, index) => index);
		expect(
			references(
				many.map((index) => `<use href="#all" x="${index}"/>`).join(''),
				`<symbol id="all">${many.map(() => '<use href="#dots"/>').join('')}</symbol><g id="dots">${many
					.map(() => '<rect width="1" height="1"/>')
					.join('')}</g>`
			)
		).toHaveLength(600);
		// The limit is stated because it is the assertion: the check that walked every target again
		// needed 12 s here, and this one needs about 0.1 s.
	}, 5_000);

	it('extracts searchable labels from draw.io cells', () => {
		expect(new DrawioDocumentService().read(VALID_DRAWIO_XML)).toEqual(['API & worker']);
	});

	it('counts what a document draws: shapes, edges and labelled objects on every page, not roots or layers', () => {
		const page = (cells: string) =>
			`<diagram id="${cells.length}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="layer" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
		const geometry = '<mxGeometry x="0" y="0" width="80" height="40" as="geometry"/>';
		const documents = {
			blank: `<mxfile>${page('')}</mxfile>`,
			drawn: `<mxfile>${page(
				`<mxCell id="a" vertex="1" parent="1">${geometry}</mxCell><mxCell id="b" vertex="1" parent="layer">${geometry}</mxCell><mxCell id="e" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>`
			)}${page(`<object id="o" label="Gateway"><mxCell vertex="1" parent="1">${geometry}</mxCell></object>`)}</mxfile>`
		};
		const service = new DrawioDocumentService();
		expect({
			blank: service.drawnCells(documents.blank),
			drawn: service.drawnCells(documents.drawn)
		}).toEqual({ blank: 0, drawn: 4 });
	});
});

it('validates complete diagram XML beyond two million characters', () => {
	const source = VALID_DRAWIO_XML.replace(
		'</root>',
		`<mxCell id="long-label" parent="1" value="${'a'.repeat(2_000_001)}"/></root>`
	);
	expect(new DrawioDocumentService().validate(source)).toBe(source);
});
