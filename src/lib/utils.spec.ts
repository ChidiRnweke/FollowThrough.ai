import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
	it('keeps a label size beside a text colour, and lets a later size replace an earlier one', () => {
		expect([cn('text-label text-muted-foreground'), cn('text-sm text-label')]).toEqual([
			'text-label text-muted-foreground',
			'text-label'
		]);
	});
});
