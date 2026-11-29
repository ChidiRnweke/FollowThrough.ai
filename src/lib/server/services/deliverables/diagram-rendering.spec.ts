import { DIAGRAM_ICON_ORIGIN, DRAWIO_ASSET_ORIGINS } from '$lib/models/diagrams';
import type { DiagramPreviewOutcome, DiagramPreviewSource } from '$lib/models/previews';
import { describe, expect, it } from 'vitest';
import { DiagramRenderingService } from './diagram-rendering';
import { MermaidThemeService } from '$lib/services/diagrams/mermaid-theme';
const themes = new MermaidThemeService();
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

describe('server diagram rasterization', () => {
	it('does not fetch external resources embedded in a saved SVG', async () => {
		const requests: string[] = [];
		const server = createServer((request, response) => {
			requests.push(request.url ?? '');
			response.end();
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		try {
			const port = (server.address() as AddressInfo).port;
			await rasterize(
				[
					{
						kind: 'svg',
						key: 'external-image',
						source: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/><image href="http://127.0.0.1:${port}/private" width="20" height="20"/></svg>`
					}
				],
				themes.resolve(false).config
			);
			expect(requests).toEqual([]);
		} finally {
			await new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve()))
			);
		}
	}, 30_000);
	it('renders Mermaid source as a PNG with its diagram dimensions', async () => {
		const result = await rasterize(
			[{ kind: 'mermaid', key: 'flow', source: 'flowchart LR\n A[Source] --> B[Document]' }],
			themes.resolve(false).config
		);
		const raster = result.get('flow');
		if (!raster) throw new Error('Diagram was not rendered');
		const bytes = Buffer.from(raster.png.split(',')[1]!, 'base64');
		expect({
			signature: bytes.subarray(1, 4).toString(),
			width: bytes.readUInt32BE(16),
			height: bytes.readUInt32BE(20)
		}).toEqual({
			signature: 'PNG',
			width: Math.ceil(raster.size.width) * 2,
			height: Math.ceil(raster.size.height) * 2
		});
	}, 30_000);
	it('renders saved SVG diagrams without requiring a browser-supplied PNG', async () => {
		const result = await rasterize(
			[
				{
					kind: 'svg',
					key: 'drawio',
					source:
						'<svg xmlns="http://www.w3.org/2000/svg" width="180" height="80"><rect width="180" height="80" fill="red"/></svg>'
				}
			],
			themes.resolve(false).config
		);
		expect(result.get('drawio')?.size).toEqual({ width: 180, height: 80 });
	}, 30_000);
	it('fails explicitly for invalid Mermaid source', async () => {
		await expect(
			rasterize(
				[{ kind: 'mermaid', key: 'invalid', source: 'this is not a Mermaid diagram' }],
				themes.resolve(false).config
			)
		).rejects.toThrow('A diagram could not be rendered for export');
	}, 30_000);
});

/** Previews each source in turn on one canvas, as a note preview does. */
function previewEach(service: DiagramRenderingService, sources: readonly DiagramPreviewSource[]) {
	return service.preview(
		themes.resolve(false).config,
		new AbortController().signal,
		async (draw) => {
			const outcomes: DiagramPreviewOutcome[] = [];
			for (const source of sources) outcomes.push(await draw(source));
			return outcomes;
		}
	);
}

function rasterize(
	sources: readonly import('$lib/models/deliverables').ExportDiagramSource[],
	config: import('$lib/models/diagrams/mermaid-theme').MermaidRenderConfig
) {
	return new DiagramRenderingService({
		icons: DIAGRAM_ICON_ORIGIN,
		drawio: DRAWIO_ASSET_ORIGINS
	}).render(sources, config);
}

describe('server diagram previews', () => {
	const styledDrawio = `<mxfile><diagram id="a" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Gateway" style="rounded=1;fillColor=#F28C28;fontColor=#ffffff;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="160" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;

	it('draws stored draw.io XML offline, at the size its shapes span', async () => {
		const [outcome] = await previewEach(
			new DiagramRenderingService({ icons: DIAGRAM_ICON_ORIGIN, drawio: DRAWIO_ASSET_ORIGINS }),
			[{ kind: 'drawio', xml: styledDrawio }]
		);
		if (outcome?.kind !== 'rendered') throw new Error(`Not rendered: ${JSON.stringify(outcome)}`);
		const bytes = Buffer.from(outcome.image.pngBase64, 'base64');
		// The shape is 160 × 60; draw.io adds its 1px stroke and the 8px border asked for on each
		// side, and the page captures at twice the scale.
		expect({
			signature: bytes.subarray(1, 4).toString(),
			width: bytes.readUInt32BE(16),
			height: bytes.readUInt32BE(20)
		}).toEqual({ signature: 'PNG', width: (160 + 2 + 16) * 2, height: (60 + 2 + 16) * 2 });
	}, 30_000);

	it("reports a source it cannot draw in its own place, in the renderer's words alone, and still draws the rest", async () => {
		const outcomes = await previewEach(
			new DiagramRenderingService({ icons: DIAGRAM_ICON_ORIGIN, drawio: DRAWIO_ASSET_ORIGINS }),
			[
				{ kind: 'mermaid', source: 'this is not a Mermaid diagram' },
				{ kind: 'drawio', xml: '<mxfile><diagram id="a"></diagram></mxfile>' },
				{ kind: 'mermaid', source: 'flowchart LR\n A --> B' }
			]
		);
		expect(
			outcomes.map((outcome) =>
				outcome.kind === 'failure'
					? {
							kind: outcome.kind,
							local: /\s+at |page\.evaluate|node_modules/.test(outcome.message)
						}
					: { kind: outcome.kind }
			)
		).toEqual([
			{ kind: 'failure', local: false },
			{ kind: 'failure', local: false },
			{ kind: 'rendered' }
		]);
	}, 30_000);

	it('stops drawing once its caller stops waiting', async () => {
		const caller = new AbortController();
		const flow = { kind: 'mermaid', source: 'flowchart LR\n A --> B' } as const;
		await expect(
			new DiagramRenderingService({
				icons: DIAGRAM_ICON_ORIGIN,
				drawio: DRAWIO_ASSET_ORIGINS
			}).preview(themes.resolve(false).config, caller.signal, async (draw) => {
				await draw(flow);
				caller.abort();
				return draw(flow);
			})
		).rejects.toThrow('Diagram rendering stopped');
	}, 30_000);

	it("draws draw.io's library pictures and stencils, and reaches nothing else of draw.io's", async () => {
		const asked: string[] = [];
		const drawio = createServer((request, response) => {
			asked.push(request.url ?? '');
			response.setHeader('access-control-allow-origin', '*');
			if (request.url === '/stencils/test.xml') {
				response.setHeader('content-type', 'application/xml');
				response.end(
					'<shapes name="mxgraph.test"><shape name="Thing" w="10" h="10" aspect="variable"><background><rect x="0" y="0" w="10" h="10"/></background><foreground><fillstroke/></foreground></shape></shapes>'
				);
				return;
			}
			response.setHeader('content-type', 'image/svg+xml');
			response.end(
				'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="blue"/></svg>'
			);
		});
		await new Promise<void>((resolve) => drawio.listen(0, '127.0.0.1', resolve));
		const origin = `http://127.0.0.1:${(drawio.address() as AddressInfo).port}`;
		const cell = (id: string, style: string, x: number) =>
			`<mxCell id="${id}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="48" height="48" as="geometry"/></mxCell>`;
		try {
			const [outcome] = await previewEach(
				new DiagramRenderingService({
					icons: DIAGRAM_ICON_ORIGIN,
					drawio: { images: origin, stencils: origin }
				}),
				[
					{
						kind: 'drawio',
						xml: `<mxfile><diagram id="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cell('2', 'shape=image;image=img/lib/test/box.svg;', 0)}${cell('3', 'shape=mxgraph.test.thing;', 80)}${cell('4', `shape=image;image=${origin}/proxy?url=private;`, 160)}</root></mxGraphModel></diagram></mxfile>`
					}
				]
			);
			expect({ outcome: outcome?.kind, asked: [...new Set(asked)].sort() }).toEqual({
				outcome: 'rendered',
				asked: ['/img/lib/test/box.svg', '/stencils/test.xml']
			});
		} finally {
			await new Promise<void>((resolve, reject) =>
				drawio.close((error) => (error ? reject(error) : resolve()))
			);
		}
	}, 30_000);

	it('fetches icons from the icon origin and nothing from anywhere else', async () => {
		const requests: { readonly server: string; readonly path: string }[] = [];
		const serve = (name: string) =>
			createServer((request, response) => {
				requests.push({ server: name, path: request.url ?? '' });
				response.setHeader('access-control-allow-origin', '*');
				response.setHeader('content-type', 'image/svg+xml');
				response.end(
					'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="red"/></svg>'
				);
			});
		const icons = serve('icons');
		const elsewhere = serve('elsewhere');
		await Promise.all(
			[icons, elsewhere].map(
				(server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
			)
		);
		const origin = (server: typeof icons) =>
			`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		const pictured = (id: string, url: string, x: number) =>
			`<mxCell id="${id}" style="shape=image;image=${url};" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="48" height="48" as="geometry"/></mxCell>`;
		try {
			const [outcome] = await previewEach(
				new DiagramRenderingService({ icons: origin(icons), drawio: DRAWIO_ASSET_ORIGINS }),
				[
					{
						kind: 'drawio',
						xml: `<mxfile><diagram id="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${pictured('2', `${origin(icons)}/logos/postgres.svg`, 0)}${pictured('3', `${origin(elsewhere)}/private.svg`, 80)}</root></mxGraphModel></diagram></mxfile>`
					}
				]
			);
			// The viewer's own drawing and the inlining step may each ask for the icon.
			expect({
				outcome: outcome?.kind,
				asked: [...new Set(requests.map((request) => `${request.server}${request.path}`))]
			}).toEqual({ outcome: 'rendered', asked: ['icons/logos/postgres.svg'] });
		} finally {
			await Promise.all(
				[icons, elsewhere].map(
					(server) =>
						new Promise<void>((resolve, reject) =>
							server.close((error) => (error ? reject(error) : resolve()))
						)
				)
			);
		}
	}, 30_000);
});

describe('server-drawn draw.io SVG for publication', () => {
	it('draws the SVG a published diagram stores, its icon embedded, and refuses XML it cannot draw', async () => {
		const icons = createServer((_request, response) => {
			response.setHeader('access-control-allow-origin', '*');
			response.setHeader('content-type', 'image/svg+xml');
			response.end('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>');
		});
		await new Promise<void>((resolve) => icons.listen(0, '127.0.0.1', resolve));
		const origin = `http://127.0.0.1:${(icons.address() as AddressInfo).port}`;
		const service = new DiagramRenderingService({ icons: origin, drawio: DRAWIO_ASSET_ORIGINS });
		const xml = `<mxfile><diagram id="a"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" style="shape=image;image=${origin}/logos/postgres.svg;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="48" height="48" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;
		try {
			const drawn = await service.drawioSvg(new AbortController().signal, async (draw) => ({
				svg: await draw(xml),
				refusal: await draw('<mxfile><diagram id="a"></diagram></mxfile>').then(
					() => 'drawn',
					(error: Error) => error.name
				)
			}));
			expect({
				svg: drawn.svg.startsWith('<svg'),
				embedded: drawn.svg.includes('data:image/svg+xml;base64,'),
				linked: drawn.svg.includes(`${origin}/logos`),
				refusal: drawn.refusal
			}).toEqual({ svg: true, embedded: true, linked: false, refusal: 'ValidationError' });
		} finally {
			await new Promise<void>((resolve, reject) =>
				icons.close((error) => (error ? reject(error) : resolve()))
			);
		}
	}, 30_000);
});
