import { createRequire } from 'node:module';
import { ValidationError } from '$lib/errors';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import type { Mermaid } from 'mermaid';
import type { MermaidRenderConfig } from '$lib/models/diagrams/mermaid-theme';
import { DIAGRAM_ICON_TIMEOUT_MS } from '$lib/models/diagrams';
import type {
	DiagramSize,
	ExportDiagramSource,
	ExportDiagramRaster
} from '$lib/models/deliverables';
import type { DiagramPreviewOutcome, DiagramPreviewSource } from '$lib/models/previews';

const require = createRequire(import.meta.url);

/** The few names of draw.io's viewer this page calls. */
interface DrawioViewerGlobals {
	mxUtils: {
		parseXml(xml: string): XMLDocument;
		getXml(node: Element): string;
	};
	GraphViewer: new (
		container: HTMLElement,
		model: Element,
		config: {
			readonly highlight: string;
			readonly nav: boolean;
			readonly toolbar: null;
			readonly 'auto-fit': boolean;
		}
	) => { graph: { getSvg(background: string, scale: number, border: number): Element } };
}

declare global {
	interface Window extends DrawioViewerGlobals {
		mermaid: Mermaid;
	}
}

export interface DiagramRasterization {
	render(
		sources: readonly ExportDiagramSource[],
		config: MermaidRenderConfig
	): Promise<ReadonlyMap<string, ExportDiagramRaster>>;
}

/** Draws one source for a preview: its picture, or the renderer's own words for why not. */
export type DrawPreview = (source: DiagramPreviewSource) => Promise<DiagramPreviewOutcome>;

/** Draws one draw.io document to SVG, its pictures embedded, or throws the renderer's own words. */
export type DrawSvg = (xml: string) => Promise<string>;

export interface DrawioSvgRendering {
	/**
	 * Lends `work` a way to draw draw.io documents to the SVG a published diagram stores, each
	 * picture embedded as the editor's export embeds it. The page lives as `preview`'s does.
	 */
	drawioSvg<T>(signal: AbortSignal, work: (draw: DrawSvg) => Promise<T>): Promise<T>;
}

export interface DiagramPreviewRendering {
	/**
	 * Lends `work` a way to draw, one source at a time. A source that cannot be drawn is a
	 * failure value, so one broken diagram does not hide the others. No browser starts before
	 * the first drawing, and it closes once `work` settles or `signal` aborts.
	 */
	preview<T>(
		config: MermaidRenderConfig,
		signal: AbortSignal,
		work: (draw: DrawPreview) => Promise<T>
	): Promise<T>;
}

/**
 * Where a preview may fetch from. `icons` is where `search_icons` points; `drawio` is where
 * draw.io's viewer finds `img/lib/…` pictures and the stencil files of `mxgraph.*` shapes.
 */
export interface PreviewOrigins {
	readonly icons: string;
	readonly drawio: { readonly images: string; readonly stencils: string };
}

/**
 * What one page loads and may reach. `reachable` holds URL prefixes, not origins: draw.io's
 * stencil origin also serves an open proxy, and a diagram must not reach an address of its
 * author's choosing through it.
 */
interface CanvasSetup {
	readonly reachable: readonly string[];
	/** The viewer's own path settings, which it reads from the page before it loads. */
	readonly viewerPaths: { readonly DRAWIO_BASE_URL: string; readonly STENCIL_PATH: string };
}

/** How long one export or preview may draw, browser start included. */
const RENDER_BUDGET_MS = 30_000;

/**
 * draw.io's own offline viewer, vendored because embed.diagrams.net refuses headless browsers
 * (assets/drawio/README.md). It resolves from the working directory, as the PDF fonts do.
 */
const DRAWIO_VIEWER = () => resolve(process.cwd(), 'assets/drawio/viewer-static.min.js');

/**
 * What a page is asked to draw. draw.io XML is drawn to SVG first, and an SVG is drawn as an
 * image. Mermaid is set up with the theme it draws in.
 */
type Drawing =
	| { readonly kind: 'mermaid'; readonly config: MermaidRenderConfig }
	| { readonly kind: 'drawio' }
	| { readonly kind: 'svg' };

/** What a page loads before it first draws a kind. */
const loadRenderer = async (page: Page, drawing: Drawing, setup: CanvasSetup): Promise<void> => {
	switch (drawing.kind) {
		case 'mermaid':
			await page.addScriptTag({ path: require.resolve('mermaid/dist/mermaid.js') });
			await page.evaluate(
				(configuration) => window.mermaid.initialize(configuration),
				drawing.config
			);
			return;
		case 'drawio':
			await page.evaluate((paths) => Object.assign(window, paths), setup.viewerPaths);
			await page.addScriptTag({ path: DRAWIO_VIEWER() });
			return;
		case 'svg':
			return;
	}
};

/** The page ready to draw `drawing`. Its failures are this server's, never a source's. */
type Canvas = (drawing: Drawing) => Promise<Page>;

interface OpenPage {
	readonly browser: Browser;
	readonly page: Page;
}

/**
 * What the renderer said was wrong with a source. Playwright prefixes the call it made and
 * appends the page's stack frames, which name this server's files and help no author.
 */
const sourceFault = (message: string): string =>
	(message.replace(/^page\.evaluate: (?:Error: )?/, '').split(/\n\s+at /)[0] ?? '').trim();

/** Rejects once `signal` aborts, so a race with it stops whatever it races. */
const stopped = (signal: AbortSignal) =>
	new Promise<never>((_resolve, reject) =>
		signal.addEventListener(
			'abort',
			() => reject(new Error('Diagram rendering stopped', { cause: signal.reason })),
			{ once: true }
		)
	);

/**
 * A disposable page with no account session. It may GET what starts with a `reachable` prefix
 * and nothing else.
 */
const openPage = async (reachable: readonly string[]): Promise<OpenPage> => {
	const browser = await chromium.launch({
		headless: true,
		env: { PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' }
	});
	try {
		const fontData = (
			await readFile(
				require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
			)
		).toString('base64');
		const page = await browser.newPage({ deviceScaleFactor: 2, serviceWorkers: 'block' });
		await page.route('**/*', (route) => {
			const request = route.request();
			return request.method() === 'GET' &&
				reachable.some((prefix) => request.url().startsWith(prefix))
				? route.continue()
				: route.abort('blockedbyclient');
		});
		await page.setContent(
			'<!doctype html><html><body style="margin:0;background:white"><div id="drawing"></div></body></html>'
		);
		await page.addStyleTag({
			content: `@font-face {font-family: 'Inter Variable'; font-style: normal; font-weight: 100 900; src: url(data:font/woff2;base64,${fontData}) format('woff2');}`
		});
		await page.evaluate(() => document.fonts.load('14px "Inter Variable"'));
		return { browser, page };
	} catch (error) {
		await browser.close();
		throw error;
	}
};

/**
 * Draws stored mxfile XML to SVG with draw.io's own viewer, the way the app's embed would.
 * An `<img>` never loads what an SVG refers to, so each picture the page may reach becomes a
 * data URI first, within the time icon search allows the icon origin. A picture from anywhere
 * else stays undrawn: this server fetches only what icon search and draw.io itself name.
 */
const drawioSvg = (page: Page, xml: string, reachable: readonly string[]): Promise<string> =>
	page.evaluate(
		async ({ xml, reachable, iconTimeout }) => {
			const model = window.mxUtils.parseXml(xml).getElementsByTagName('mxGraphModel')[0];
			if (!model) throw new Error('The draw.io XML has no mxGraphModel to draw');
			const scratch = document.createElement('div');
			document.body.appendChild(scratch);
			try {
				const viewer = new window.GraphViewer(scratch, model, {
					highlight: 'none',
					nav: false,
					toolbar: null,
					'auto-fit': false
				});
				const svg = viewer.graph.getSvg('#ffffff', 1, 8);
				const xlink = 'http://www.w3.org/1999/xlink';
				const inline = async (image: Element, href: string) => {
					const response = await fetch(href, { signal: AbortSignal.timeout(iconTimeout) }).catch(
						(cause) => {
							throw new Error(`The icon at ${href} could not be reached`, { cause });
						}
					);
					if (!response.ok) throw new Error(`The icon at ${href} could not be loaded`);
					const blob = await response.blob();
					const data = await new Promise<string>((resolve, reject) => {
						const reader = new FileReader();
						reader.onload = () => resolve(String(reader.result));
						reader.onerror = () => reject(reader.error);
						reader.readAsDataURL(blob);
					});
					image.setAttributeNS(xlink, 'xlink:href', data);
					image.removeAttribute('href');
				};
				await Promise.all(
					Array.from(svg.getElementsByTagName('image')).flatMap((image) => {
						const href = image.getAttributeNS(xlink, 'href') ?? image.getAttribute('href');
						return href && reachable.some((prefix) => href.startsWith(prefix))
							? [inline(image, href)]
							: [];
					})
				);
				return window.mxUtils.getXml(svg);
			} finally {
				scratch.remove();
			}
		},
		{ xml, reachable, iconTimeout: DIAGRAM_ICON_TIMEOUT_MS }
	);

/** Draws one Mermaid or SVG source into the page and captures it at the page's device scale. */
const draw = async (
	page: Page,
	source: { readonly kind: 'mermaid' | 'svg'; readonly source: string }
): Promise<{ png: Buffer; size: DiagramSize }> => {
	const size = await page.evaluate(
		async ({ source, id }) => {
			const host = document.getElementById('drawing');
			if (!host) throw new Error('Diagram render host is missing');
			host.replaceChildren();
			if (source.kind === 'mermaid') {
				const { svg } = await window.mermaid.render(id, source.source);
				host.innerHTML = svg;
			} else {
				// SVG-as-image disables active SVG content, including scripts and event handlers.
				const image = document.createElement('img');
				const imageUrl = URL.createObjectURL(new Blob([source.source], { type: 'image/svg+xml' }));
				try {
					image.src = imageUrl;
					await image.decode();
				} finally {
					URL.revokeObjectURL(imageUrl);
				}
				host.appendChild(image);
				if (!image.naturalWidth || !image.naturalHeight)
					throw new Error('Diagram image has no usable size');
				const root = new DOMParser().parseFromString(
					source.source,
					'image/svg+xml'
				).documentElement;
				if (!(root instanceof SVGSVGElement)) throw new Error('Diagram preview is not an SVG');
				const viewBox = root.viewBox.baseVal;
				const size =
					viewBox.width > 0 && viewBox.height > 0
						? { width: viewBox.width, height: viewBox.height }
						: { width: image.naturalWidth, height: image.naturalHeight };
				image.style.width = `${size.width}px`;
				image.style.height = `${size.height}px`;
				return size;
			}
			const svg = host.querySelector('svg');
			if (!svg) throw new Error('Diagram rendering produced no SVG');
			const viewBox = svg.viewBox.baseVal;
			const width = viewBox.width || svg.getBoundingClientRect().width;
			const height = viewBox.height || svg.getBoundingClientRect().height;
			if (!(width > 0 && height > 0)) throw new Error('Diagram image has no usable size');
			svg.style.width = `${width}px`;
			svg.style.height = `${height}px`;
			svg.style.maxWidth = 'none';
			return { width, height };
		},
		// Mermaid renders through a temporary element with this id, so each drawing gets its own.
		{ source, id: `diagram-${crypto.randomUUID()}` }
	);
	await page.setViewportSize({ width: Math.ceil(size.width), height: Math.ceil(size.height) });
	const png = await page
		.locator('#drawing > :first-child')
		.screenshot({ type: 'png', animations: 'disabled' });
	return { png, size };
};

/** Renders diagram sources in a disposable browser with no account session. */
export class DiagramRenderingService
	implements DiagramRasterization, DiagramPreviewRendering, DrawioSvgRendering
{
	constructor(private readonly origins: PreviewOrigins) {}

	async render(
		sources: readonly ExportDiagramSource[],
		config: MermaidRenderConfig
	): Promise<ReadonlyMap<string, ExportDiagramRaster>> {
		try {
			// An export draws Mermaid and saved SVG, which name nothing to fetch, so it reaches no network.
			return await this.withCanvas(
				this.setup([]),
				AbortSignal.timeout(RENDER_BUDGET_MS),
				async (canvas) => {
					const rasters = new Map<string, ExportDiagramRaster>();
					for (const source of sources) {
						const drawing: Drawing =
							source.kind === 'mermaid' ? { kind: 'mermaid', config } : { kind: 'svg' };
						const { png, size } = await draw(await canvas(drawing), source);
						rasters.set(source.key, {
							png: `data:image/png;base64,${png.toString('base64')}`,
							size
						});
					}
					return rasters;
				}
			);
		} catch (error) {
			throw new Error('A diagram could not be rendered for export', { cause: error });
		}
	}

	preview<T>(
		config: MermaidRenderConfig,
		signal: AbortSignal,
		work: (draw: DrawPreview) => Promise<T>
	): Promise<T> {
		const setup = this.drawioSetup();
		return this.withCanvas(
			setup,
			AbortSignal.any([signal, AbortSignal.timeout(RENDER_BUDGET_MS)]),
			(canvas) =>
				work(async (source) => {
					const page = await canvas(
						source.kind === 'mermaid' ? { kind: 'mermaid', config } : { kind: 'drawio' }
					);
					try {
						const { png, size } = await draw(
							page,
							source.kind === 'mermaid'
								? source
								: { kind: 'svg', source: await drawioSvg(page, source.xml, setup.reachable) }
						);
						return { kind: 'rendered', image: { pngBase64: png.toString('base64'), ...size } };
					} catch (error) {
						// The source's own fault, as the renderer worded it, for whoever wrote it to fix.
						return {
							kind: 'failure',
							message: sourceFault(error instanceof Error ? error.message : String(error))
						};
					}
				})
		);
	}

	drawioSvg<T>(signal: AbortSignal, work: (draw: DrawSvg) => Promise<T>): Promise<T> {
		const setup = this.drawioSetup();
		return this.withCanvas(
			setup,
			AbortSignal.any([signal, AbortSignal.timeout(RENDER_BUDGET_MS)]),
			(canvas) =>
				work(async (xml) => {
					const page = await canvas({ kind: 'drawio' });
					try {
						return await drawioSvg(page, xml, setup.reachable);
					} catch (error) {
						throw new ValidationError(
							`draw.io could not draw the diagram: ${sourceFault(error instanceof Error ? error.message : String(error))}`
						);
					}
				})
		);
	}

	/** draw.io XML names its icons and stencils, so a page that draws it may fetch exactly those. */
	private drawioSetup(): CanvasSetup {
		return this.setup([
			`${this.origins.icons}/`,
			`${this.origins.drawio.images}/img/lib/`,
			`${this.origins.drawio.stencils}/stencils/`
		]);
	}

	/** A page that may reach `reachable`, with the viewer pointed at the configured draw.io origins. */
	private setup(reachable: readonly string[]): CanvasSetup {
		return {
			reachable,
			viewerPaths: {
				DRAWIO_BASE_URL: this.origins.drawio.images,
				STENCIL_PATH: `${this.origins.drawio.stencils}/stencils`
			}
		};
	}

	/**
	 * Lends `work` a canvas for one operation and closes it once `work` settles or `stop` aborts.
	 * The page opens on the first drawing, so an operation with nothing to draw starts no browser.
	 */
	private async withCanvas<T>(
		setup: CanvasSetup,
		stop: AbortSignal,
		work: (canvas: Canvas) => Promise<T>
	): Promise<T> {
		stop.throwIfAborted();
		const session: { opened?: Promise<OpenPage> } = {};
		const loaded = new Map<Drawing['kind'], Promise<void>>();
		const canvas: Canvas = async (drawing) => {
			const { page } = await (session.opened ??= openPage(setup.reachable));
			const loading = loaded.get(drawing.kind) ?? loadRenderer(page, drawing, setup);
			loaded.set(drawing.kind, loading);
			await loading;
			return page;
		};
		try {
			return await Promise.race([work(canvas), stopped(stop)]);
		} finally {
			await session.opened?.then(({ browser }) => browser.close());
		}
	}
}
