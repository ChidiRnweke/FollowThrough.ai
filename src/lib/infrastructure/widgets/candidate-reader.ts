import type { WidgetCatalogReader, WidgetCatalogDescription } from '$lib/models/widgets';
import { validateSpec } from '@json-render/core';
import { z } from 'zod';
import {
	widgetComputedRoots,
	widgetDataSchema,
	widgetLayoutSchema,
	type WidgetCandidate,
	type WidgetCandidateReader,
	type WidgetCandidateRead,
	type WidgetCatalog,
	type WidgetIssue
} from '$lib/models/widgets';
const zodIssues = (base: string, error: z.ZodError): readonly WidgetIssue[] =>
	error.issues.map((issue) => ({
		path: [base, ...issue.path.map(String)].join('/'),
		message: issue.message
	}));

/**
 * Reads a widget candidate against the catalog, and describes the catalog for prompts.
 *
 * Accepted workaround, like the note Markdown codec: this wraps the vendored widget renderer
 * (`@json-render/core`), whose spec validation the browser editor and the server write paths
 * must apply identically. Several services receive it, which the service rules (no
 * service-to-service calls) cannot express, so it lives in infrastructure deliberately. Keep it
 * a pure format library with no application decisions.
 */
export class CatalogWidgetCandidateReader implements WidgetCandidateReader, WidgetCatalogReader {
	readCatalog(catalog: WidgetCatalog): WidgetCatalogDescription {
		return {
			version: catalog.version,
			components: Object.fromEntries(
				Object.entries(catalog.components).map(([name, definition]) => [
					name,
					{
						description: definition.description,
						slots: definition.slots,
						propsSchema: JSON.stringify(
							z.toJSONSchema(definition.props, { io: 'input', unrepresentable: 'any' })
						)
					}
				])
			)
		};
	}
	read(candidate: WidgetCandidate, catalog: WidgetCatalog): WidgetCandidateRead {
		const parsedData = widgetDataSchema.safeParse(candidate.data);
		if (!parsedData.success)
			return { kind: 'invalid', issues: zodIssues('/data', parsedData.error) };
		const parsedLayout = widgetLayoutSchema.safeParse(candidate.layout);
		if (!parsedLayout.success)
			return { kind: 'invalid', issues: zodIssues('/layout', parsedLayout.error) };
		const data = parsedData.data;
		const layout = parsedLayout.data;
		// A repeat over a formula's list or a source has no value in the data, which is all this
		// check sees; write-time inspection reads it from the worked-out state instead.
		const computed = (key: string | undefined) => {
			const statePath = key === undefined ? undefined : layout.elements[key]?.repeat?.statePath;
			return (
				statePath !== undefined &&
				widgetComputedRoots.some(
					(root) => statePath === `/${root}` || statePath.startsWith(`/${root}/`)
				)
			);
		};
		const structure = validateSpec({ ...layout, state: data }, { checkOrphans: true })
			.issues.filter(
				(issue) =>
					issue.severity === 'error' &&
					!(issue.code === 'repeat_state_mismatch' && computed(issue.elementKey))
			)
			.map((issue) => ({
				path: issue.elementKey ? `/layout/elements/${issue.elementKey}` : '/layout',
				message: issue.message
			}));
		const elements = Object.entries(layout.elements).flatMap(([key, element]) => {
			const base = `/layout/elements/${key}`;
			const definition = catalog.components[element.type];
			if (!definition)
				return [{ path: `${base}/type`, message: `${element.type} is not in the widget catalog` }];
			const props = definition.props.safeParse(element.props);
			const childIssues =
				definition.slots.length === 0 && element.children.length > 0
					? [{ path: `${base}/children`, message: `${element.type} cannot have children` }]
					: [];
			return [...(props.success ? [] : zodIssues(`${base}/props`, props.error)), ...childIssues];
		});
		return {
			kind: 'read',
			widget: { ...candidate, layout, data },
			issues: [...structure, ...elements]
		};
	}
}
