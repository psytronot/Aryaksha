import { expect, test } from '@playwright/test';

test('Operations & Resources plans the sample mission and finds a workable orbit plane', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Operations & Resources', exact: true })).toBeVisible();

  const imaging = page.locator('.ops-checks .verification-row').filter({ hasText: 'OPS-IMAGING' });
  await expect(imaging).toContainText('FAIL');
  await page.getByRole('button', { name: 'Find a better orbit plane' }).click();
  await page.getByRole('button', { name: /^Use RAAN/ }).click();
  await expect(page.getByText('No image is possible in this plan.')).toHaveCount(0);
  await expect(imaging).toContainText('PASS');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export plan (CSV)' }).click();
  expect((await download).suggestedFilename()).toBe('AgriWatch-01-operations-plan.csv');
  expect(pageErrors).toEqual([]);
});

test('Operations & Resources explains bad input and recovers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  const tilt = page.getByLabel('Maximum tilt');
  await tilt.fill('');
  await expect(page.getByRole('alert')).toContainText('Maximum tilt must be');
  await tilt.fill('45');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Activity schedule' })).toBeVisible();
});

test('Operations & Resources fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  await expect(page.locator('.ops-timeline svg')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('Operations & Resources uses the drag area entered on the Spacecraft page', async ({ page }) => {
  await page.goto('/');
  const open = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await open('Operations & Resources');
  await expect(page.getByText(/^Drag area: 0\.40 m², worked out from/)).toBeVisible();
  await expect(page.getByLabel('Solar panels in the wind')).toBeVisible();
  await open('Spacecraft');
  await page.getByLabel('Known drag area', { exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('The drag area must be a positive number');
  await page.getByLabel('Known drag area', { exact: true }).fill('0.25');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Solar losses', { exact: true }).fill('14');
  await open('Operations & Resources');
  await expect(page.getByText('Drag area: 0.25 m², as you entered it on the Spacecraft page.')).toBeVisible();
  await expect(page.getByLabel('Solar panels in the wind')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Coming back to Earth' })).toContainText('keeps the drag area you entered, 0.25 m²');
});

test('Operations & Resources says when the satellite comes down', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  const card = page.getByRole('region', { name: 'Coming back to Earth' });
  await expect(card).toContainText('Mission endsJan 2028');
  await expect(card.locator('.pass-text')).toHaveText('PASS');
  await page.getByLabel('Disposal perigee').fill('600');
  await expect(card.locator('.fail-text')).toHaveText('FAIL');
});
