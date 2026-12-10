/**
 * The catalog's three gaps, one rung of the design system's spacing ladder each, so the gap a
 * layout names says what its children are to each other: `sm` items of one group (8px), `md`
 * rows or fields (12px), `lg` separate groups (24px). A layout that names no gap gets `md`.
 */
export const layoutGap = { sm: 'gap-item', md: 'gap-row', lg: 'gap-group' } as const;
