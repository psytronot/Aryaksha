import { expect, test, type Page } from '@playwright/test';

const open = async (page: Page) => {
  await page.goto('/');
  await page.locator('aside.sidebar').getByRole('button', { name: 'Design Search', exact: true }).click();
};

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

test('finds a better design, uses it and puts the old one back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await page.getByRole('button', { name: 'Search designs' }).click();
  await expect(page.getByTestId('search-verdict')).toContainText('designs pass all 10 checks', { timeout: 60_000 });
  await expect(page.locator('.search-pick').first()).toContainText('What it gives up');

  await page.getByRole('button', { name: 'Use this design' }).first().click();
  await expect(page.getByText('Your mission now uses the closest to yours design.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'In use now' })).toBeDisabled();
  await page.getByRole('button', { name: 'Open Verification' }).click();
  await expect(page.locator('main')).not.toContainText('FAIL');

  await page.locator('aside.sidebar').getByRole('button', { name: 'Design Search', exact: true }).click();
  await expect(page.getByTestId('search-verdict')).toBeVisible();
  await page.getByRole('button', { name: 'Put mine back' }).click();
  await expect(page.getByRole('button', { name: 'In use now' })).toHaveCount(0);
  await page.locator('aside.sidebar').getByRole('button', { name: 'Orbit & Maneuver', exact: true }).click();
  await expect(page.getByLabel('Altitude', { exact: true })).toHaveValue('550');
  expect(errors).toEqual([]);
});

test('the page stays responsive during a search, which can be stopped', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const state = { last: performance.now(), longest: 0 };
    (window as unknown as { frames: typeof state }).frames = state;
    const tick = () => { const now = performance.now(); state.longest = Math.max(state.longest, now - state.last); state.last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await page.getByRole('button', { name: 'Search designs' }).click();
  await expect(page.getByTestId('search-verdict')).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as { frames: { longest: number } }).frames.longest)).toBeLessThan(500);

  await page.getByRole('button', { name: 'Search designs' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Search designs' })).toBeEnabled();
});

test('says why a search cannot start and marks old results', async ({ page }) => {
  await open(page);
  for (const name of [/^Orbit Altitude/, /^Camera/, /^Time spent imaging/, /^Battery/]) await page.getByRole('checkbox', { name }).uncheck();
  await page.getByRole('button', { name: 'Search designs' }).click();
  await expect(page.getByTestId('search-verdict')).toContainText('pass', { timeout: 60_000 });
  await page.getByRole('checkbox', { name: /^Radio/ }).uncheck();
  await expect(page.getByRole('alert')).toContainText('Choose at least one part');
  await expect(page.getByRole('button', { name: 'Search designs' })).toBeDisabled();
  await page.getByRole('checkbox', { name: /^Camera/ }).check();
  await expect(page.getByRole('status')).toContainText('Search again to update');
});
