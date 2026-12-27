import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Orbit Determination', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Orbit Determination' })).toBeVisible();
}
const solved = { timeout: 30_000 };

test('estimates a simulated orbit and shows how well it is known', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await open(page);
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText(/^Position known to/)).toBeVisible(solved);
  await expect(page.getByText('Actual position error')).toBeVisible();
  await expect(page.getByRole('img', { name: /Difference between each measurement/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /Filter position uncertainty/ })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('warns when the estimator leaves out a force', async ({ page }) => {
  await open(page);
  await page.getByRole('group', { name: 'The estimator models' }).getByLabel(/J2/).uncheck();
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText('The orbit does not explain the data')).toBeVisible(solved);
});

test('finds station biases and drag it was not told about', async ({ page }) => {
  await open(page);
  await page.getByLabel('Altitude (km)').fill('350');
  await page.getByLabel('Station range bias, up to (m)').fill('500');
  await expect(page.getByLabel(/^Drag coefficient \(needs/)).toBeDisabled();
  await page.getByRole('group', { name: 'The satellite feels' }).getByLabel('Air drag').check();
  await page.getByRole('group', { name: 'The estimator models' }).getByLabel('Air drag').check();
  await page.getByLabel('Satellite’s drag coefficient').fill('3');
  const also = page.getByRole('group', { name: 'Also estimate' });
  await also.getByLabel('Station biases').check();
  await also.getByLabel('Drag coefficient').check();
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText(/^Position known to/)).toBeVisible(solved);
  await expect(page.getByRole('row', { name: /^Drag coefficient (2\.9|3\.0)/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Svalbard, range -?\d/ })).toBeVisible();
});

test('sizes a manoeuvre from its time alone', async ({ page }) => {
  await open(page);
  await page.getByLabel(/Manoeuvres the satellite makes/).fill('2026-01-01T06:07:00Z, 0.5, 2, -1');
  await page.getByLabel(/Manoeuvres the estimator knows about/).fill('2026-01-01T06:07:00');
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByRole('alert')).toContainText('the time must be UTC');
  await page.getByLabel(/Manoeuvres the estimator knows about/).fill('2026-01-01T06:07:00Z');
  await expect(page.getByLabel('Manoeuvre size')).toBeChecked();
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText(/^Position known to/)).toBeVisible(solved);
  await expect(page.getByRole('row', { name: /^Manoeuvre at 2026-01-01 06:07:00 UTC, along the motion (1\.99|2\.0)/ })).toBeVisible();
});

test('finds a manoeuvre nobody entered', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.getByLabel(/Manoeuvres the satellite makes/).fill('2026-01-01T06:07:00Z, 0.5, 2, -1');
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText('The orbit does not explain the data')).toBeVisible(solved);
  await expect(page.getByText(/turn on “An unplanned manoeuvre”/)).toBeVisible();
  await page.getByLabel(/^An unplanned manoeuvre/).check();
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByRole('heading', { name: 'Unplanned manoeuvre found' })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('row', { name: /^Speed along the motion (1\.99|2\.0)/ })).toBeVisible();
  await expect(page.getByText(/^Position known to/)).toBeVisible();

  await page.getByLabel(/Manoeuvres the satellite makes/).fill('');
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText('No unplanned manoeuvre found')).toBeVisible(solved);
});

test('reads a tracking file and explains bad input', async ({ page }) => {
  await open(page);
  await page.getByLabel('My tracking file').check();
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose a tracking file first.');

  const input = page.getByLabel('Tracking file (CSV)');
  await input.setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('timestamp,station,range_km\n2026-12-23 10:00,Bengaluru,900') });
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByRole('alert')).toContainText('Row 2: the timestamp must be UTC');

  // This file was made with straight-line geometry.
  await page.getByLabel('Include travel time and the effect of the air').uncheck();
  await input.setInputFiles({ name: 'tracking.csv', mimeType: 'text/csv', buffer: readFileSync('tests/fixtures/orbit-determination-observations.csv') });
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText(/^Position known to/)).toBeVisible(solved);
  await expect(page.getByText('Actual position error')).toHaveCount(0);
});

test('fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Orbit Determination', exact: true }).click();
  await page.getByRole('button', { name: 'Estimate orbit' }).click();
  await expect(page.getByText(/^Position known to/)).toBeVisible(solved);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
