import { expect, test, type Page } from '@playwright/test';

const answer = (page: Page, status: number, body: unknown) => page.route('**/api/live/space-weather', route => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }));
const reading = { date: '2026-12-25', f107: 95.6, f107Average: 105.5, ap: 13, apAverage: 10, source: 'CelesTrak', stale: false };
const open = async (page: Page, name: string) => { await page.goto('/'); await page.getByRole('button', { name, exact: true }).click(); };

test('the propellant budget follows live space weather, and can be set to medium activity', async ({ page }) => {
  await answer(page, 200, reading);
  await open(page, 'Operations & Resources');
  const card = page.getByRole('region', { name: 'Propellant for the whole mission' });
  const drag = async () => Number.parseFloat(await card.locator('.stat-row').filter({ hasText: 'against drag' }).locator('b').innerText());
  await expect(card.getByRole('status')).toContainText('81-day averages to 25 December 2026');
  const live = await drag();
  await card.getByLabel('AIR DENSITY').selectOption('medium');
  await expect(card.getByRole('status')).toContainText('not today’s conditions');
  expect(await drag()).toBeGreaterThan(live * 1.5);
});

test('the drag simulation says which conditions it used', async ({ page }) => {
  await answer(page, 200, reading);
  await open(page, 'Advanced Orbital Dynamics');
  await page.getByLabel('Atmospheric drag').check();
  await expect(page.getByRole('status')).toContainText('measured 25 December 2026');
  await page.getByRole('button', { name: 'Propagate and compare' }).click();
  await expect(page.getByText(/^Air density: Live space weather/)).toBeVisible();
});

test('without the feed, both pages say they use medium solar activity', async ({ page }) => {
  await answer(page, 502, { error: 'unavailable' });
  await open(page, 'Operations & Resources');
  const text = 'Live space weather is unavailable, so this uses medium solar activity';
  await expect(page.getByRole('region', { name: 'Propellant for the whole mission' }).getByRole('status')).toContainText(text);
  await page.getByRole('button', { name: 'Advanced Orbital Dynamics', exact: true }).click();
  await page.getByLabel('Atmospheric drag').check();
  await expect(page.getByRole('status')).toContainText(text);
});
