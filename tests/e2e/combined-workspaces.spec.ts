import { expect, test, type Page } from '@playwright/test';

/** Follows one mission through the workspaces that were built separately, as a person would. */
const open = (page: Page, workspace: string) => page.locator('aside.sidebar').getByRole('button', { name: workspace, exact: true }).click();
const linkMargin = async (page: Page) => {
  await open(page, 'Result Confidence');
  await page.getByLabel('Versions').selectOption('200');
  await page.getByRole('button', { name: 'Run 200 versions' }).click();
  const link = page.getByTestId('confidence-results').getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Communications/data capacity', exact: true }) });
  await expect(link).toBeVisible({ timeout: 60_000 });
  const text = (await link.textContent())!.split('Radio link margin')[1];
  return Number(/Your design\s*([−\-\d.]+)/.exec(text)![1].replace('−', '-'));
};

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

test('radio settings reach every page and survive a share link', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  const before = await linkMargin(page);
  await open(page, 'Spacecraft');
  await page.getByLabel('CODING GAIN', { exact: true }).fill('7');
  await page.getByLabel('POINTING LOSS', { exact: true }).fill('2');
  expect(await linkMargin(page)).toBeCloseTo(before + 5, 1);

  await open(page, 'Design Search');
  for (const name of [/^Orbit Altitude/, /^Camera/, /^Time spent imaging/, /^Battery/]) await page.getByRole('checkbox', { name }).uncheck();
  await page.getByRole('button', { name: 'Search designs' }).click();
  await expect(page.getByTestId('search-verdict')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Use this design' }).first().click();
  await open(page, 'Spacecraft');
  await expect(page.getByLabel('CODING GAIN', { exact: true })).toHaveValue('7');
  await expect(page.getByLabel('POINTING LOSS', { exact: true })).toHaveValue('2');

  await open(page, 'Saved Missions');
  const link = await page.getByLabel('Link to this mission').inputValue();
  const other = await (await browser.newContext({ baseURL })).newPage();
  await other.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await other.goto(link);
  await expect(other.locator('.report-row').filter({ hasText: 'Coding gain' }).first()).toContainText('7 dB');
  await expect(other.locator('.report-row').filter({ hasText: 'Pointing loss' }).first()).toContainText('2 dB');
  await other.context().close();
});

test('names in an opened satellite list are shown as plain text', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T22:00:00Z'));
  const dialogs: string[] = [];
  page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss(); });
  await page.goto('/');
  await open(page, 'Fleet & Constellation');
  await page.getByRole('tab', { name: 'Close passes' }).click();
  const header = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
  const name = '<img src=x onerror=alert(1)>';
  const list = [header, `${name},2026-001A,2026-12-26T22:00:00.000,15.06,.001,97.6,.05,0,0,0,U,80001,1,1,0,0,0`].join('\n');
  await page.getByLabel('Use a saved list').setInputFiles({ name: `${name}.csv`, mimeType: 'text/csv', buffer: Buffer.from(list) });
  await page.getByRole('button', { name: 'Find close passes' }).click();
  await expect(page.getByTestId('close-passes')).toContainText(name);
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  expect(dialogs).toEqual([]);
});
