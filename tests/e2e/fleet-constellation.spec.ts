import { expect, test, type Page } from '@playwright/test';

const HEADER = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
const epoch = new Date().toISOString().slice(0, -1);
const fleetCsv = [HEADER, ...Array.from({ length: 24 }, (_, k) => `TEST ${k + 1},2026-001A,${epoch},2.0056,.0002,55,${Math.floor(k / 4) * 60},0,${(k % 4) * 90 + Math.floor(k / 4) * 15},0,U,${70001 + k},1,1,0,0,0`)].join('\n');

const open = async (page: Page) => {
  await page.goto('/');
  await page.locator('aside.sidebar').getByRole('button', { name: 'Fleet & Constellation', exact: true }).click();
  await expect(page.getByTestId('fleet-verdict')).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

test('finds a constellation that meets the mission revisit and shows the effect of a failure', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await open(page);
  const verdict = page.getByTestId('fleet-verdict');
  await expect(verdict).toContainText('Misses the goal');
  await page.getByRole('button', { name: 'Find the smallest constellation' }).click();
  // The search is real work: over 3 seconds on an idle computer, so a busy one needs more than the usual 5.
  await expect(verdict).toContainText('Meets the goal', { timeout: 20_000 });
  await expect(page.getByText('is the smallest size tried that meets the goal')).toBeVisible();

  await page.locator('.fleet-table').first().getByRole('button').first().click();
  await expect(verdict).toContainText('1 satellite switched off');
  await expect(verdict).toContainText('Misses the goal');
  await page.getByRole('button', { name: 'Restore all 1' }).click();
  await expect(verdict).toContainText('Meets the goal');
  expect(errors).toEqual([]);
});

test('explains inputs that cannot work and marks old results', async ({ page }) => {
  await open(page);
  await page.getByLabel('ORBITAL PLANES', { exact: true }).fill('3');
  await expect(page.getByRole('alert')).toContainText('cannot be shared equally');
  await expect(page.getByRole('button', { name: 'Check coverage' })).toBeDisabled();
  await page.getByLabel('SATELLITES', { exact: true }).fill('6');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('The settings have changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Check coverage' }).click();
  await expect(page.getByText('The settings have changed.')).toHaveCount(0);
  await page.getByLabel('PLACE TO SERVE', { exact: true }).first().fill('Atlantis');
  await expect(page.getByRole('alert')).toContainText('Enter latitude, longitude');
});

test('reads a real fleet, and a failed load never keeps the previous one', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Read a real fleet' }).click();
  await page.route(/celestrak\.org.*gps-ops/, route => route.fulfill({ contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: fleetCsv }));
  await page.getByRole('button', { name: 'Load fleet' }).click();
  await expect(page.getByTestId('fleet-summary')).toContainText('6 planes, about 60° apart');
  await page.getByRole('button', { name: 'Count for the next 24 hours' }).click();
  await expect(page.getByTestId('fleet-overhead')).toContainText('on average');

  await page.getByLabel('FLEET', { exact: true }).selectOption('galileo');
  await page.getByRole('button', { name: 'Load fleet' }).click();
  await expect(page.getByRole('alert')).toContainText('could not be reached');
  await expect(page.getByTestId('fleet-summary')).toHaveCount(0);

  await page.getByLabel('Open a CSV file').setInputFiles({ name: 'mine.csv', mimeType: 'text/csv', buffer: Buffer.from(fleetCsv) });
  await expect(page.getByTestId('fleet-summary')).toContainText('mine.csv');
});

test('finds real satellites that pass near the design, and keeps working while it searches', async ({ page }) => {
  // The first satellite flies the sample mission's own orbit, a little to one side. The second stays far above.
  const now = '2026-12-26T22:00:00.000', near = (id: number) => `NEAR ${id},2026-001A,${now},15.06,.001,97.6,.05,0,0,0,U,${id},1,1,0,0,0`;
  const requests: string[] = [];
  await page.clock.setFixedTime(new Date(`${now}Z`));
  await page.route(/celestrak\.org.*GROUP=/, route => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: [HEADER, near(80001), fleetCsv.split('\n')[1]].join('\n') });
  });
  await open(page);
  await page.getByRole('tab', { name: 'Close passes' }).click();
  await expect(page.getByText('For study, not for collision warnings.')).toBeVisible();
  await page.getByRole('button', { name: 'Find close passes' }).click();
  const results = page.getByTestId('close-passes');
  await expect(results).toContainText('NEAR 80001 passes on 26 Dec');
  await expect(results).toContainText('Satellites in the list2');
  await expect(results).toContainText('Reach your height1');
  await expect(page.getByRole('table').filter({ hasText: 'Data age then' }).getByRole('row')).toHaveCount(2);

  await page.getByLabel('SHOW PASSES WITHIN', { exact: true }).selectOption('10');
  await expect(page.getByText('The settings have changed. Find close passes again')).toBeVisible();
  await page.getByRole('button', { name: 'Find close passes' }).click();
  await expect(page.getByText('The settings have changed.')).toHaveCount(0);
  expect(requests).toHaveLength(1);

  // A long list keeps the search running, so it can be stopped, and the page still answers.
  const many = [HEADER, ...Array.from({ length: 20000 }, (_, k) => near(k + 1))].join('\n');
  await page.getByLabel('Use a saved list').setInputFiles({ name: 'many.csv', mimeType: 'text/csv', buffer: Buffer.from(many) });
  await expect(page.getByText('Using many.csv, with 20,000 satellites.')).toBeVisible();
  await page.getByLabel('TIME AHEAD', { exact: true }).selectOption('7');
  await page.getByRole('button', { name: 'Find close passes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Comparing with 20,000 satellites' })).toBeVisible();
  await page.getByRole('tab', { name: 'Design a constellation' }).click();
  await expect(page.getByTestId('fleet-verdict')).toBeVisible();
  await page.getByRole('tab', { name: 'Close passes' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('button', { name: 'Find close passes' })).toBeEnabled();
  await expect(results).toHaveCount(0);
});

test('says when the satellite list cannot be used', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Close passes' }).click();
  await page.getByRole('button', { name: 'Find close passes' }).click();
  await expect(page.getByRole('alert')).toContainText('could not be reached');
  const old = [HEADER, 'OLD,2020-001A,2020-01-01T00:00:00.000,15.06,.001,97.6,0,0,0,0,U,80001,1,1,0,0,0'].join('\n');
  await page.getByLabel('Use a saved list').setInputFiles({ name: 'old.csv', mimeType: 'text/csv', buffer: Buffer.from(old) });
  await page.getByRole('button', { name: 'Find close passes' }).click();
  await expect(page.getByRole('alert')).toContainText('more than 14 days old');
});
