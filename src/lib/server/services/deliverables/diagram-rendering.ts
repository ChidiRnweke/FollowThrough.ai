import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright';
import type { Mermaid } from 'mermaid';
import type { MermaidRenderConfig } from '$lib/models/diagrams/mermaid-theme';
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

export interface DiagramPreviewRendering {
	/**
	 * Draws each source to a PNG, in order. A source that cannot be drawn is a failure value in
	 * its own place, so one broken diagram does not hide the others.
	 */
	preview(
		sources: readonly DiagramPreviewSource[],
		config: MermaidRenderConfig
	): Promise<readonly DiagramPreviewOutcome[]>;
}

/**
 * draw.io's own offline viewer, vendored because embed.diagrams.net refuses headless browsers
 * (assets/drawio/README.md). It resolves from the working directory, as the PDF fonts do.
 */
const DRAWIO_VIEWER = () => resolve(process.cwd(), 'assets/drawio/viewer-static.min.js');

/**
 * What the renderer said was wrong with a source. Playwright prefixes the call it made and
 * appends the page's stack frames, which name this server's files and help no author.
 */
const sourceFault = (message: string): string =>
	(message.replace(/^page\.evaluate: (?:Error: )?/, '').split(/\n\s+at /)[0] ?? '').trim();

/** Renders local diagram sources in a disposable browser with no account session, whose only network is the icon origin. */
export class DiagramRenderingService implements DiagramRasterization, DiagramPreviewRendering {
	/** `iconOrigin` is the one place a page may fetch from: where diagram icons are served. */
	constructor(private readonly iconOrigin: string) {}

	async render(
		sources: readonly ExportDiagramSource[],
		config: MermaidRenderConfig
	): Promise<ReadonlyMap<string, ExportDiagramRaster>> {
		const result = new Map<string, ExportDiagramRaster>();
		if (!sources.length) return result;
		try {
			return await this.withPage(
				{ mermaid: sources.some((source) => source.kind === 'mermaid'), drawio: false },
				config,
				async (page) => {
					for (const [index, source] of sources.entries()) {
						const { png, size } = await this.draw(page, source, index);
						result.set(source.key, {
							png: `data:image/png;base64,${png.toString('base64')}`,
							size
						});
					}
					return result;
				}
			);
		} catch (error) {
			throw new Error('A diagram could not be rendered for export', { cause: error });
		}
	}

	async preview(
		sources: readonly DiagramPreviewSource[],
		config: MermaidRenderConfig
	): Promise<readonly DiagramPreviewOutcome[]> {
		if (!sources.length) return [];
		return this.withPage(
			{
				mermaid: sources.some((source) => source.kind === 'mermaid'),
				drawio: sources.some((source) => source.kind === 'drawio')
			},
			config,
			async (page) => {
				const outcomes: DiagramPreviewOutcome[] = [];
				for (const [index, source] of sources.entries())
					outcomes.push(await this.previewOne(page, source, index));
				return outcomes;
			}
		);
	}

	private async previewOne(
		page: Page,
		source: DiagramPreviewSource,
		index: number
	): Promise<DiagramPreviewOutcome> {
		try {
			const drawable: ExportDiagramSource =
				source.kind === 'mermaid'
					? { kind: 'mermaid', key: String(index), source: source.source }
					: { kind: 'svg', key: String(index), source: await this.drawioSvg(page, source.xml) };
			const { png, size } = await this.draw(page, drawable, index);
			return {
				kind: 'rendered',
				image: { pngBase64: png.toString('base64'), width: size.width, height: size.height }
			};
		} catch (error) {
			// The source's own fault, as the renderer worded it, for whoever wrote it to fix.
			return {
				kind: 'failure',
				message: sourceFault(error instanceof Error ? error.message : String(error))
			};
		}
	}

	/**
	 * Draws stored mxfile XML to SVG with draw.io's own viewer, the way the app's embed would.
	 * An `<img>` never loads what an SVG refers to, so each icon from the icon origin becomes a
	 * data URI first. A picture from anywhere else stays undrawn: this server fetches only from
	 * the one origin its own icon search names.
	 */
	private drawioSvg(page: Page, xml: string): Promise<string> {
		return page.evaluate(
			async ({ xml, iconOrigin }) => {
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
					for (const image of Array.from(svg.getElementsByTagName('image'))) {
						const href = image.getAttributeNS(xlink, 'href') ?? image.getAttribute('href');
						if (!href?.startsWith(`${iconOrigin}/`)) continue;
						const response = await fetch(href);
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
					}
					return window.mxUtils.getXml(svg);
				} finally {
					scratch.remove();
				}
			},
			{ xml, iconOrigin: this.iconOrigin }
		);
	}

	/** Draws one source into the page and captures it at the page's device scale. */
	private async draw(
		page: Page,
		source: ExportDiagramSource,
		index: number
	): Promise<{ png: Buffer; size: DiagramSize }> {
		const size = await page.evaluate(
			async ({ source, index }) => {
				const host = document.getElementById('drawing');
				if (!host) throw new Error('Diagram render host is missing');
				host.replaceChildren();
				if (source.kind === 'mermaid') {
					const { svg } = await window.mermaid.render(`export-diagram-${index}`, source.source);
					host.innerHTML = svg;
				} else {
					// SVG-as-image disables active SVG content, including scripts and event handlers.
					const image = document.createElement('img');
					const imageUrl = URL.createObjectURL(
						new Blob([source.source], { type: 'image/svg+xml' })
					);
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
			{ source, index }
		);
		await page.setViewportSize({ width: Math.ceil(size.width), height: Math.ceil(size.height) });
		const png = await page
			.locator('#drawing > :first-child')
			.screenshot({ type: 'png', animations: 'disabled' });
		return { png, size };
	}

	/** One disposable page that may only fetch icons, closed whatever `work` does. */
	private async withPage<T>(
		scripts: { readonly mermaid: boolean; readonly drawio: boolean },
		config: MermaidRenderConfig,
		work: (page: Page) => Promise<T>
	): Promise<T> {
		const browser = await chromium.launch({
			headless: true,
			env: { PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' }
		});
		const timeout = AbortSignal.timeout(30_000);
		try {
			const fontData = (
				await readFile(
					require.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
				)
			).toString('base64');
			const page = await browser.newPage({ deviceScaleFactor: 2, serviceWorkers: 'block' });
			await page.route('**/*', (route) => {
				const request = route.request();
				return request.method() === 'GET' && new URL(request.url()).origin === this.iconOrigin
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
			if (scripts.mermaid) {
				await page.addScriptTag({ path: require.resolve('mermaid/dist/mermaid.js') });
				await page.evaluate((configuration) => window.mermaid.initialize(configuration), config);
			}
			if (scripts.drawio) await page.addScriptTag({ path: DRAWIO_VIEWER() });
			timeout.throwIfAborted();
			return await Promise.race([
				work(page),
				new Promise<never>((_resolve, reject) =>
					timeout.addEventListener(
						'abort',
						() => reject(new Error('Diagram rendering timed out')),
						{ once: true }
					)
				)
			]);
		} finally {
			await browser.close();
		}
	}
}
