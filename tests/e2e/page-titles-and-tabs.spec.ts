import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
});

test('every page is titled with its name in the menu', async ({ page }) => {
  const menu = page.locator('.sidebar .nav-item');
  const names = (await menu.allTextContents()).map(name => name.trim());
  expect(names.length).toBeGreaterThan(20);
  for (const name of names.filter(item => item !== 'Simulation')) {
    await menu.filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).click();
    await expect(page.locator('main h1')).toHaveText(name, { timeout: 15_000 });
  }
  await menu.filter({ hasText: /^\s*Simulation\s*$/ }).click();
  await expect(page.locator('main h1')).toHaveText('Simulation', { timeout: 15_000 });
});

test('arrow keys, Home and End move between the Fleet tabs', async ({ page }) => {
  await page.locator('.sidebar').getByRole('button', { name: 'Fleet & Constellation', exact: true }).click();
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  await tab('Design a constellation').focus();
  for (const [key, name] of [['ArrowRight', 'Read a real fleet'], ['End', 'Close passes'], ['ArrowRight', 'Design a constellation'], ['ArrowLeft', 'Close passes'], ['Home', 'Design a constellation']]) {
    await page.keyboard.press(key);
    await expect(tab(name)).toBeFocused();
    await expect(tab(name)).toHaveAttribute('aria-selected', 'true');
  }
  await expect(page.getByRole('tab').and(page.locator('[tabindex="0"]'))).toHaveCount(1);
});

test('the Simulation title bar does not cover the panels beside the globe', async ({ page }) => {
  await page.locator('.sidebar').getByRole('button', { name: 'Simulation', exact: true }).click();
  const bar = (await page.locator('.earth3d-topbar').boundingBox())!;
  for (const id of ['#earth3d-left-hud', '#earth3d-right-hud']) {
    expect((await page.locator(id).boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
  await page.getByRole('tab', { name: 'Quick presets' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Custom orbit' })).toBeFocused();
  await expect(page.getByLabel('Mission setup RAAN')).toBeVisible();
});
