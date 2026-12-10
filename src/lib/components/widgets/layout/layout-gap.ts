/**
 * The catalog's gaps, one rung of the design system's spacing ladder each, so the gap a layout
 * names says what its children are to each other: `sm` items of one group (8px), `md` fields or
 * rows (12px), `lg` separate blocks (24px), `xl` from the controls to the result they explain
 * (40px). A layout that names no gap gets `md`. `layout.css` sets each rung as `--widget-gap` on
 * `[data-gap]`, where the body rhythm rules read it to bind a heading or a caption closer.
 */
export type LayoutGap = 'sm' | 'md' | 'lg' | 'xl';
