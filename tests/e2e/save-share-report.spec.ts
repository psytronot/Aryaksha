import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const open = (page: Page, workspace: string) => page.locator('aside.sidebar').getByRole('button', { name: workspace, exact: true }).click();
const strip = (page: Page) => page.locator('.mission-strip');
const linkField = (page: Page) => page.getByLabel('Link to this mission');
/** Rewrites the values inside a link, as someone tampering with one would. */
const tamper = (link: string, change: (values: any[]) => void) => {
  const [address, code] = link.split('#mission=');
  const values = JSON.parse(Buffer.from(code, 'base64url').toString());
  change(values);
  return `${address}#mission=${Buffer.from(JSON.stringify(values)).toString('base64url')}`;
};

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

test('a mission can be saved, reopened after a reload, copied and deleted', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('MISSION NAME').fill('Monsoon Watch');
  await page.getByLabel('REVISIT REQUIREMENT').fill('3');
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  await expect(page.getByText('Monsoon Watch saved in this browser.')).toBeVisible();

  await page.reload();
  await expect(strip(page)).toContainText('AgriWatch-01');
  await open(page, 'Saved Missions');
  await page.getByRole('button', { name: 'Open Monsoon Watch' }).click();
  await expect(page.locator('.report-hero')).toContainText('Monsoon Watch');
  await expect(page.locator('.report-row').filter({ hasText: 'Revisit requirement' }).first()).toContainText('3 days');

  await open(page, 'Saved Missions');
  await expect(page.getByText('Saved in this browser.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save as a copy' }).click();
  await expect(page.locator('.saved-list li')).toHaveCount(2);
  const first = page.locator('.saved-list li').first();
  await first.getByRole('button', { name: 'Delete Monsoon Watch', exact: true }).click();
  await expect(page.locator('.saved-list li')).toHaveCount(2);
  await first.getByRole('button', { name: 'Delete Monsoon Watch for good' }).click();
  await expect(page.locator('.saved-list li')).toHaveCount(1);
});

test('a link opens the same mission in another browser', async ({ page, browser, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByLabel('MISSION NAME').fill('कृषि <img src=x onerror=alert(1)>');
  await open(page, 'Orbit & Maneuver');
  await page.getByLabel('ALTITUDE', { exact: true }).fill('612');
  await page.getByRole('button', { name: 'COPY LINK', exact: true }).click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await open(page, 'Saved Missions');
  await expect(linkField(page)).toHaveValue(link);

  const other = await (await browser.newContext({ baseURL })).newPage();
  const requested: string[] = [];
  other.on('request', request => requested.push(request.url()));
  await other.goto(link);
  await expect(other.locator('.report-hero')).toContainText('कृषि <img src=x onerror=alert(1)>');
  await expect(other.locator('.report-hero img')).toHaveCount(0);
  await expect(other.locator('.report-row').filter({ hasText: 'Altitude' }).first()).toContainText('612 km');
  await expect(other.getByText('This mission came from a shared link.')).toBeVisible();
  // Reloading keeps the shared mission; changing it drops the link from the address.
  await other.reload();
  await expect(other.locator('.report-hero')).toContainText('कृषि');
  await open(other, 'Mission');
  expect(new URL(other.url()).hash).not.toBe('');
  await other.getByLabel('MISSION NAME').fill('Mine now');
  await expect.poll(() => new URL(other.url()).hash).toBe('');
  expect(requested.length).toBeGreaterThan(0);
  await other.context().close();
});

test('a link never replaces unsaved work without asking', async ({ page }) => {
  await page.goto('/');
  await open(page, 'Saved Missions');
  const link = await linkField(page).inputValue();
  await open(page, 'Mission');
  await page.getByLabel('MISSION NAME').fill('My work');
  const paste = () => page.evaluate(address => { window.location.hash = new URL(address).hash; }, link);
  await paste();
  await expect(page.getByRole('alert')).toContainText('Your changes to My work are not saved');
  await page.getByRole('button', { name: 'Keep my mission' }).click();
  await expect(strip(page)).toContainText('My work');
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await paste();
  await page.getByRole('button', { name: 'Open it' }).click();
  await expect(strip(page)).toContainText('AgriWatch-01');
});

test('damaged links are refused and extreme ones do not break any workspace', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await open(page, 'Saved Missions');
  const link = await linkField(page).inputValue();

  await page.goto('/favicon.svg');
  await page.goto(link.slice(0, -30));
  await expect(page.getByRole('alert')).toContainText('damaged or incomplete');
  await expect(strip(page)).toContainText('AgriWatch-01');

  const extremes: [string, (values: any[]) => void][] = [
    ['largest', values => { values[1].splice(3, 4, 1e4, 1e3, 90, 1e6); values[2].splice(1, 8, 1e6, 1e6, 1e6, 360, 1e6, 1000, 1e6, 1e6); values[3] = values[3].map(() => 100); values[4] = [50000, 0.8, 180, 36000, 36000, 36000]; }],
    ['smallest', values => { values[1].splice(3, 4, 0, 0, 0, 0); values[2].splice(1, 8, 0, 0, 0, 0, 0, 0, 0, 0); values[3] = values[3].map((_: number, i: number) => i < 3 ? 0.01 : 0); values[4] = [120, 0, 0, 0, 0, 0]; }]
  ];
  for (const [name, change] of extremes) {
    await page.goto('/favicon.svg');
    await page.goto(tamper(link, change));
    await expect(page.locator('.report-hero'), name).toBeVisible();
    for (const workspace of ['Verification', 'Engineering Analysis', 'Operations & Resources', 'Fleet & Constellation', 'Orbit Determination', 'Model Evaluation', 'Engineering Knowledge', 'Mission Analysis']) {
      await open(page, workspace);
      await expect(page.locator('.main h1').first(), `${name}: ${workspace}`).toBeVisible({ timeout: 20_000 });
    }
    await page.getByRole('button', { name: 'RUN MISSION' }).click();
    await expect(page.locator('.earth3d-canvas canvas'), name).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('an input that cannot be stored is explained instead of saved', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('MAX MASS').fill('-5');
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('The mission was not saved. Max mass must be between 0 and 1,000,000 kg.');
});

test('the report downloads as text with a working link, and prints without the app around it', async ({ page }) => {
  await page.goto('/');
  await open(page, 'Design Report');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export report', exact: true }).click()]);
  const report = readFileSync(await download.path(), 'utf8');
  expect(report).toContain('Solar panel area: 0.6 m²');
  expect(report).toMatch(/#mission=[\w-]+$/);

  await page.emulateMedia({ media: 'print' });
  for (const hidden of ['.topbar', '.sidebar', '.mission-strip', '.report-actions button']) await expect(page.locator(hidden).first()).toBeHidden();
  await expect(page.locator('.report-hero')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open this mission in Aryaksha' })).toHaveAttribute('href', /#mission=/);
});

test('saved missions and the report have no serious accessibility problems', async ({ page }) => {
  const axeSource = readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
  await page.goto('/');
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  for (const workspace of ['Saved Missions', 'Design Report']) {
    await open(page, workspace);
    await expect(page.locator('.page-header h1')).toBeVisible();
    await page.evaluate(axeSource);
    const found = await page.evaluate(async () => (await (window as any).axe.run(document)).violations
      .filter((item: any) => item.impact === 'critical' || item.impact === 'serious').map((item: any) => [item.id, item.nodes.map((node: any) => node.target)]));
    expect(found, workspace).toEqual([]);
  }
});
