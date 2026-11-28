import { createRequire } from 'node:module';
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

/** How long one export or preview may draw, browser start included. */
const RENDER_BUDGET_MS = 30_000;

/**
 * draw.io's own offline viewer, vendored because embed.diagrams.net refuses headless browsers
 * (assets/drawio/README.md). It resolves from the working directory, as the PDF fonts do.
 */
const DRAWIO_VIEWER = () => resolve(process.cwd(), 'assets/drawio/viewer-static.min.js');

/** What a page can draw. draw.io XML is drawn to SVG first, and an SVG is drawn as an image. */
type DrawingKind = 'mermaid' | 'drawio' | 'svg';

/** What a page loads, once, before it first draws each kind. */
const RENDERERS: Readonly<
	Record<DrawingKind, (page: Page, config: MermaidRenderConfig) => Promise<void>>
> = {
	mermaid: async (page, config) => {
		await page.addScriptTag({ path: require.resolve('mermaid/dist/mermaid.js') });
		await page.evaluate((configuration) => window.mermaid.initialize(configuration), config);
	},
	drawio: async (page) => {
		await page.addScriptTag({ path: DRAWIO_VIEWER() });
	},
	svg: () => Promise.resolve()
};

/** The page ready to draw `kind`. Its failures are this server's, never a source's. */
type Canvas = (kind: DrawingKind) => Promise<Page>;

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
 * A disposable page with no account session. It may GET from the `reachable` origins and
 * nothing else.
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
			return request.method() === 'GET' && reachable.includes(new URL(request.url()).origin)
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
 * An `<img>` never loads what an SVG refers to, so each icon from the icon origin becomes a
 * data URI first, within the time icon search allows that origin. A picture from anywhere else
 * stays undrawn: this server fetches only from the one origin its own icon search names.
 */
const drawioSvg = (page: Page, xml: string, iconOrigin: string): Promise<string> =>
	page.evaluate(
		async ({ xml, iconOrigin, iconTimeout }) => {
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
						return href?.startsWith(`${iconOrigin}/`) ? [inline(image, href)] : [];
					})
				);
				return window.mxUtils.getXml(svg);
			} finally {
				scratch.remove();
			}
		},
		{ xml, iconOrigin, iconTimeout: DIAGRAM_ICON_TIMEOUT_MS }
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
export class DiagramRenderingService implements DiagramRasterization, DiagramPreviewRendering {
	/** `iconOrigin` is where diagram icons are served: the one origin a preview may fetch from. */
	constructor(private readonly iconOrigin: string) {}

	async render(
		sources: readonly ExportDiagramSource[],
		config: MermaidRenderConfig
	): Promise<ReadonlyMap<string, ExportDiagramRaster>> {
		try {
			// An export draws Mermaid and saved SVG, which name nothing to fetch, so it reaches no network.
			return await this.withCanvas(
				config,
				[],
				AbortSignal.timeout(RENDER_BUDGET_MS),
				async (canvas) => {
					const rasters = new Map<string, ExportDiagramRaster>();
					for (const source of sources) {
						const { png, size } = await draw(await canvas(source.kind), source);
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
		// draw.io XML names its icons by URL, so a preview may fetch them from the icon origin.
		return this.withCanvas(
			config,
			[this.iconOrigin],
			AbortSignal.any([signal, AbortSignal.timeout(RENDER_BUDGET_MS)]),
			(canvas) =>
				work(async (source) => {
					const page = await canvas(source.kind);
					try {
						const { png, size } = await draw(
							page,
							source.kind === 'mermaid'
								? source
								: { kind: 'svg', source: await drawioSvg(page, source.xml, this.iconOrigin) }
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

	/**
	 * Lends `work` a canvas for one operation and closes it once `work` settles or `stop` aborts.
	 * The page opens on the first drawing, so an operation with nothing to draw starts no browser.
	 */
	private async withCanvas<T>(
		config: MermaidRenderConfig,
		reachable: readonly string[],
		stop: AbortSignal,
		work: (canvas: Canvas) => Promise<T>
	): Promise<T> {
		stop.throwIfAborted();
		const session: { opened?: Promise<OpenPage> } = {};
		const loaded = new Map<DrawingKind, Promise<void>>();
		const canvas: Canvas = async (kind) => {
			const { page } = await (session.opened ??= openPage(reachable));
			const loading = loaded.get(kind) ?? RENDERERS[kind](page, config);
			loaded.set(kind, loading);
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
