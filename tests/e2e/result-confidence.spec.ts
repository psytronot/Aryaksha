import { expect, test, type Page } from '@playwright/test';

const open = async (page: Page) => {
  await page.goto('/');
  await page.locator('aside.sidebar').getByRole('button', { name: 'Result Confidence', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('See how sure each result is.');
};
const results = (page: Page) => page.getByTestId('confidence-results');
const check = (page: Page, name: string) => results(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

test('shows a range and a chance for every check, and says what they leave out', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  await expect(page.getByText('They do not cover errors in the calculations.')).toBeVisible();
  await page.getByLabel('Versions').selectOption('200');
  await page.getByRole('button', { name: 'Run 200 versions' }).click();
  await expect(results(page)).toBeVisible({ timeout: 60_000 });
  await expect(results(page).getByRole('listitem')).toHaveCount(10);
  await expect(check(page, 'Spacecraft mass limit')).toContainText('Over 98%');
  await expect(check(page, 'Communications/data capacity')).toContainText('Under 2%');
  // The sample camera meets its 5 m requirement by a hair, so its height decides.
  await expect(check(page, 'Payload GSD')).toContainText(/[3-6]\d%/);
  await expect(check(page, 'Payload GSD')).toContainText('Your design: PASS');
  expect(errors).toEqual([]);
});

test('uses the spreads a person enters, marks old results and keeps the spreads', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await page.getByLabel('Versions').selectOption('200');
  for (const label of ['Altitude', 'Focal length']) await page.getByLabel(label, { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Run with these spreads' }).click();
  await expect(check(page, 'Payload GSD')).toContainText('Over 98%', { timeout: 60_000 });

  await page.getByLabel('Dry mass', { exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('cannot be negative');
  await expect(page.getByRole('button', { name: 'Run 200 versions' })).toBeDisabled();
  await page.getByLabel('Dry mass', { exact: true }).fill('20');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('The inputs have changed.')).toBeVisible();

  await page.locator('aside.sidebar').getByRole('button', { name: 'Payload', exact: true }).click();
  await page.locator('aside.sidebar').getByRole('button', { name: 'Result Confidence', exact: true }).click();
  await expect(page.getByLabel('Dry mass', { exact: true })).toHaveValue('20');
  await page.getByRole('button', { name: 'Use the starting spreads' }).click();
  await expect(page.getByLabel('Dry mass', { exact: true })).toHaveValue('10');
});

test('the page keeps answering while the versions run, and the run can be stopped', async ({ page }) => {
  await open(page);
  await page.getByLabel('Versions').selectOption('2000');
  await page.getByRole('button', { name: 'Run 2,000 versions' }).click();
  await expect(page.getByRole('status')).toContainText(/Calculating… [1-9]/);
  const longest = await page.evaluate(() => new Promise<number>(resolve => {
    let last = performance.now(), worst = 0;
    const began = last, tick = () => {
      const now = performance.now();
      worst = Math.max(worst, now - last); last = now;
      if (now - began > 1000) resolve(worst); else setTimeout(tick, 0);
    };
    tick();
  }));
  expect(longest).toBeLessThan(250);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Run 2,000 versions' })).toBeEnabled();
  await expect(results(page)).toHaveCount(0);
});
