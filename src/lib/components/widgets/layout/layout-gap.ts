/**
 * The catalog's gaps, one rung of the design system's spacing ladder each, so the gap a layout
 * names says what its children are to each other: `sm` items of one group (8px), `md` fields or
 * rows (12px), `lg` separate blocks (24px), `xl` from the controls to the result they explain
 * (40px). A layout that names no gap gets `md`. The rung is a custom property, which the body
 * rhythm rules in `layout.css` read to bind a heading or a caption closer than the gap.
 */
export const layoutGap = {
	sm: '--widget-gap: var(--spacing-item)',
	md: '--widget-gap: var(--spacing-row)',
	lg: '--widget-gap: var(--spacing-group)',
	xl: '--widget-gap: var(--spacing-section)'
} as const;

export type LayoutGap = keyof typeof layoutGap;
