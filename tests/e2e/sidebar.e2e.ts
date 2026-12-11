import { expect, test, type Page } from '@playwright/test';

type SidebarLayoutProbeWindow = Window & {
	__sidebarHydrationOvershoot?: Promise<number>;
};

async function installSidebarHydrationProbe(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const probeWindow = window as SidebarLayoutProbeWindow;
		probeWindow.__sidebarHydrationOvershoot = new Promise<number>((resolve) => {
			window.addEventListener(
				'DOMContentLoaded',
				() => {
					let frame = 0;
					let maximumOvershoot = 0;

					const sample = (): void => {
						for (const collapse of document.querySelectorAll<HTMLElement>('.tree-collapse')) {
							const content = collapse.firstElementChild as HTMLElement | null;
							if (!content) continue;
							maximumOvershoot = Math.max(
								maximumOvershoot,
								collapse.getBoundingClientRect().height - content.scrollHeight
							);
						}

						frame += 1;
						if (frame < 30) requestAnimationFrame(sample);
						else resolve(maximumOvershoot);
					};

					requestAnimationFrame(sample);
				},
				{ once: true }
			);
		});
	});
}

test('project branches cannot exceed their content height while hydration restores expansion', async ({
	page
}) => {
	await installSidebarHydrationProbe(page);
	await page.goto('/today');
	const overshoot = await page.evaluate(
		() => (window as SidebarLayoutProbeWindow).__sidebarHydrationOvershoot
	);
	expect(overshoot).toBeLessThan(2);
});

test('the workspace shell hydrates without runtime failures', async ({ page }) => {
	const hydrationFailures: string[] = [];
	page.on('console', (message) => {
		if (message.text().includes('Failed to hydrate')) hydrationFailures.push(message.text());
	});

	await page.goto('/today');
	await page.waitForLoadState('networkidle');

	expect(hydrationFailures).toEqual([]);
});

test('the workspace shell cannot create document-level scrolling', async ({ page }) => {
	await page.goto('/today');
	const documentFitsViewport = await page.evaluate(
		() =>
			document.documentElement.scrollWidth === document.documentElement.clientWidth &&
			document.documentElement.scrollHeight === document.documentElement.clientHeight
	);
	expect(documentFitsViewport).toBe(true);
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('server-rendered shell elements stay inside the viewport wrapper', async ({ page }) => {
		await page.goto('/today');
		const shellFitsViewport = await page.evaluate(() => {
			const wrapper = document.querySelector('[data-slot="sidebar-wrapper"]');
			const inset = document.querySelector('[data-slot="sidebar-inset"]');
			const rail = document.querySelector('[data-slot="sidebar-icon-rail"]');

			return (
				wrapper !== null &&
				inset !== null &&
				rail !== null &&
				wrapper.contains(inset) &&
				wrapper.contains(rail) &&
				document.documentElement.scrollWidth === document.documentElement.clientWidth &&
				document.documentElement.scrollHeight === document.documentElement.clientHeight
			);
		});

		expect(shellFitsViewport).toBe(true);
	});
});

/**
 * Below `md` a note or folder row shows no actions: they appear on hover, which a phone does not
 * have, so they are not rendered there. A long press on the row opens the same menu instead.
 */
test.describe('on a touch phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	/** Hold a finger on the row past the context menu's long-press delay (700ms), then lift it. */
	const longPress = async (page: Page, name: string, role: 'link' | 'button') => {
		const row = page.getByRole(role, { name, exact: true });
		const box = await row.boundingBox();
		if (!box) throw new Error(`The row "${name}" is not on screen`);
		const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		const touch = await page.context().newCDPSession(page);
		await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
		await page.waitForTimeout(900);
		await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	};

	/** Make an entry in the inbox through its "+" action, as a person on a phone would. */
	const create = async (page: Page, kind: 'note' | 'folder', name: string) => {
		await page.goto('/today');
		await page.getByRole('button', { name: 'Toggle Sidebar' }).first().tap();
		await page.getByRole('button', { name: 'Create in Inbox' }).tap();
		await page.getByRole('menuitem', { name: kind === 'note' ? 'New note' : 'New folder' }).tap();
		await page
			.getByRole('textbox', { name: kind === 'note' ? 'Note title…' : 'Folder name…' })
			.fill(name);
		await page.keyboard.press('Enter');
		const sheet = page.getByRole('dialog', { name: 'Sidebar' });
		if (!(await sheet.isVisible()))
			await page.getByRole('button', { name: 'Toggle Sidebar' }).first().tap();
		await expect(
			sheet.getByRole(kind === 'note' ? 'link' : 'button', { name, exact: true })
		).toBeVisible();
	};

	test('a long press on a note row offers its actions', async ({ page }) => {
		const name = `Rota ${Date.now()}`;
		await create(page, 'note', name);
		await expect(page.getByRole('button', { name: `Actions for ${name}` })).toHaveCount(0);
		await longPress(page, name, 'link');
		await expect(page.getByRole('menuitem')).toHaveText([
			'Open in background tab',
			'Open side-by-side',
			'Rename',
			'Move to',
			'Move to trash'
		]);
	});

	test('a long press on a folder row offers its actions', async ({ page }) => {
		const name = `Minutes ${Date.now()}`;
		await create(page, 'folder', name);
		await expect(page.getByRole('button', { name: `Actions for ${name}` })).toHaveCount(0);
		await longPress(page, name, 'button');
		await expect(page.getByRole('menuitem')).toHaveText([
			'New note',
			'New folder',
			'New skill',
			'Rename',
			'Move to',
			'Move to trash'
		]);
	});
});
