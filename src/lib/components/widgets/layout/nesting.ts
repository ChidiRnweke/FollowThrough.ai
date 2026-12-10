import { getContext, setContext, type Snippet } from 'svelte';

const NESTED = Symbol('widget-nested');
const FIX = Symbol('widget-fix');

/**
 * Called by an element that lays out children: what it renders sits inside the widget's body. The
 * element no container encloses is the widget's root, and a root Card is the frame itself, so it
 * draws no box of its own.
 */
export const enclose = (): void => void setContext(NESTED, true);

/** Whether the calling element is the widget's root element. */
export const atRoot = (): boolean => getContext<boolean | undefined>(NESTED) !== true;

/** The way to fix a part the widget cannot show, where the widget can be changed. */
export const offerFix = (fix: Snippet | undefined): void => void setContext(FIX, { fix });

export const fixOffered = (): Snippet | undefined =>
	getContext<{ fix: Snippet | undefined } | undefined>(FIX)?.fix;
