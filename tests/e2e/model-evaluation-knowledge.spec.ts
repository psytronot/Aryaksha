import { expect, test } from '@playwright/test';

for (const width of [390, 1440]) {
  test(`Model Evaluation and Engineering Knowledge work at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const open = async (name: string) => {
      if (width < 800) {
        await page.getByRole('button', { name: 'Open navigation' }).click();
        await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name, exact: true }).click();
      } else await page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
    };
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await open('Model Evaluation');
    await expect(page.getByRole('heading', { name: 'How far can you trust the numbers?' })).toBeVisible();
    await expect(page.getByTestId('MAN-HOHMANN')).toContainText('AGREES');
    await expect(page.getByTestId('LNK-CONTACT')).toContainText('AGREES');
    await expect(page.getByTestId('ATM-800')).toContainText('AGREES');
    await expect(page.getByRole('region', { name: 'Detector results by threshold' }).getByRole('rowheader', { name: '4.5 (in use)' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Detector results on real telemetry by threshold' }).getByRole('row', { name: /in use/ })).toContainText('77%');
    await expect(page.getByRole('region', { name: 'Faults added to real recordings' }).getByRole('row', { name: 'Array A current sensor reads zero' })).toContainText('15 of 16');
    await fits();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export results' }).click();
    expect((await download).suggestedFilename()).toBe('aryaksha-model-evaluation.json');

    await open('Engineering Knowledge');
    await page.getByLabel('Search models').fill('rocket');
    await page.getByRole('button', { name: /^Rocket equation/ }).click();
    const card = page.getByRole('region', { name: 'Rocket equation' });
    await expect(card).toContainText('327.5 m/s');
    await expect(card.getByText('Agrees')).toBeVisible();
    await fits();
    await card.getByRole('button', { name: 'Open Spacecraft' }).click();
    await expect(page.getByRole('heading', { name: 'Build the vehicle around the mission.' })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
