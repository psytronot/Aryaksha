import { expect, test, type Page } from '@playwright/test';
import { sampleTelemetryCsv } from '../../src/faultSampleData';

async function open(page: Page, width = 1280, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  if (width <= 800) await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Fault Diagnosis', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Fault Diagnosis' })).toBeVisible();
}

test('Fault Diagnosis isolates a simulated fault and reports healthy telemetry as healthy', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await open(page);
  const diagnose = page.getByRole('button', { name: 'Diagnose', exact: true });
  await expect(diagnose).toBeDisabled();
  await page.getByLabel('Simulated spacecraft').selectOption('gyro');
  await diagnose.click();
  await expect(page.getByText('Fault isolated: Gyro')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Subsystem status' }).getByRole('listitem').filter({ hasText: 'ATTITUDE' })).toContainText('Fault');
  await expect(page.getByRole('img', { name: /Rate sensor agreement/ })).toBeVisible();

  await page.getByLabel('Simulated spacecraft').selectOption('healthy');
  await expect(page.getByText('Fault isolated: Gyro')).toHaveCount(0);
  await diagnose.click();
  await expect(page.getByText('No fault found')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('Fault Diagnosis reads an uploaded CSV, explains bad input and exports a report', async ({ page }) => {
  await open(page);
  const upload = (text: string) => page.getByLabel('Telemetry CSV file').setInputFiles({ name: 'flight.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  const diagnose = page.getByRole('button', { name: 'Diagnose', exact: true });
  await upload('timestamp,foo\n2026-12-01T00:00:00Z,1');
  await diagnose.click();
  await expect(page.getByRole('alert')).toContainText('No known channel');

  await upload(sampleTelemetryCsv(['battery-cell']));
  await diagnose.click();
  await expect(page.getByText('Narrowed to 2 possible faults')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  expect((await download).suggestedFilename()).toBe('aryaksha-fault-diagnosis.json');
});

test('Fault Diagnosis fits a phone screen', async ({ page }) => {
  await open(page, 390, 844);
  await page.getByLabel('Simulated spacecraft').selectOption('propellant-leak');
  await page.getByRole('button', { name: 'Diagnose', exact: true }).click();
  await expect(page.getByText('Fault isolated: Propellant or pressurant leak')).toBeVisible();
  await page.getByText('Columns your CSV can contain').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const overflowing = await page.locator('.page *').evaluateAll(nodes => nodes.filter(n => n.getBoundingClientRect().right > window.innerWidth + 1).length);
  expect(overflowing).toBe(0);
});
