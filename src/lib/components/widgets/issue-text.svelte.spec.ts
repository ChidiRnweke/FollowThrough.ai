import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import IssueText from './issue-text.svelte';

describe('A finding of the widget check, as a person reads it', () => {
	// An empty pair of backticks has no name in it, so it draws no empty code pill.
	it('shows each named span as code and skips an empty pair', async () => {
		const screen = render(IssueText, { text: 'Remove `` from `outer`' });
		expect([...screen.container.querySelectorAll('code')].map((code) => code.textContent)).toEqual([
			'outer'
		]);
	});
});
