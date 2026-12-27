import { expect, test, type Page } from '@playwright/test';

const open = async (page: Page, workspace: string) => {
  await page.locator('aside.sidebar').getByRole('button', { name: workspace, exact: true }).click();
};

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

test('each workspace opens at its own heading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const label of ['Payload', 'Verification', 'Design Report', 'Mission']) {
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('#mobile-navigation').getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('.page-header h1')).toBeInViewport();
  }
  await page.locator('button.brand').click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('an impossible orbit is explained and never breaks the app', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  for (const [field, value, reason] of [
    ['ALTITUDE', '-7000', 'Altitude must be between'],
    ['ALTITUDE', '', 'Altitude must be between'],
    ['ALTITUDE', '3000000', 'Altitude must be between'],
    ['ECCENTRICITY', '1.2', 'Eccentricity must be'],
    ['ECCENTRICITY', '0.5', 'hits Earth at perigee']
  ]) {
    await open(page, 'Orbit & Maneuver');
    await page.getByLabel('ALTITUDE', { exact: true }).fill('550');
    await page.getByLabel('ECCENTRICITY', { exact: true }).fill('0.001');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByLabel(field, { exact: true }).fill(value);
    await expect(page.getByRole('alert')).toContainText(reason);

    await open(page, 'Verification');
    await expect(page.locator('.verification-row').filter({ hasText: 'Engineering inputs valid' })).toContainText('FAIL');
    await expect(page.getByRole('alert')).toContainText('last usable orbit: 550 km');
  }
  await page.getByRole('button', { name: 'Fix the orbit' }).click();
  await expect(page.getByLabel('ALTITUDE', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('an unknown target asks for coordinates and accepts them', async ({ page }) => {
  await page.goto('/');
  const target = page.getByLabel('TARGET / REGION', { exact: true });
  await target.fill('Brazil');
  await expect(page.getByRole('alert')).toContainText('Enter latitude, longitude');
  await open(page, 'Engineering Analysis');
  await expect(page.locator('.analysis-card').first()).toContainText('The target is not recognised');
  await open(page, 'Mission');
  await target.fill('-14.2, -51.9');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('the simulation orbit form accepts typed values and play restarts a finished run', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await open(page, 'Simulation');
  await page.getByRole('tab', { name: 'CUSTOM ORBIT' }).click();
  const altitude = page.getByLabel('Mission setup altitude');
  await altitude.click();
  await altitude.press('ControlOrMeta+a');
  await altitude.pressSequentially('700');
  await expect(altitude).toHaveValue('700');
  await altitude.blur();
  await expect(altitude).toHaveValue('700');

  await page.getByRole('button', { name: 'Show mission timeline' }).click();
  const timeline = page.getByLabel('Simulation timeline');
  await timeline.focus();
  await timeline.press('End');
  const end = Number(await timeline.inputValue());
  await page.getByRole('button', { name: 'Play simulation' }).click();
  await expect.poll(async () => Number(await timeline.inputValue())).toBeLessThan(end / 2);
  await expect(page.getByRole('button', { name: 'Pause simulation' })).toBeVisible();
});

test('the catalogue keeps the chosen group and separates objects that share a name', async ({ page }) => {
  const header = 'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT';
  const row = (name: string, id: number) => `${name},1998-067A,${new Date().toISOString().slice(0, -1)},15.5,.0005,51,10,20,30,0,U,${id},999,1,.0001,.0001,0`;
  let releaseWeather = () => {};
  const weatherHeld = new Promise<void>(resolve => { releaseWeather = resolve; });
  await page.unroute(/celestrak\.org|nasa\.gov|\/api\/imagery\//);
  await page.route(/celestrak\.org/, async route => {
    const group = new URL(route.request().url()).searchParams.get('GROUP');
    if (group === 'weather') await weatherHeld;
    const rows = group === 'weather' ? [row('WEATHER', 1)] : group === 'amateur' ? [row('TWIN', 501), row('TWIN', 502)] : [row('ISS (ZARYA)', 25544)];
    await route.fulfill({ contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' }, body: [header, ...rows].join('\n') });
  });
  await page.goto('/');
  await open(page, 'Satellite Tracking');
  const object = page.locator('.sat-track-stats b').first();
  await expect(object).toHaveText('ISS (ZARYA)');

  const group = page.getByLabel('CATALOG GROUP');
  await group.selectOption('weather');
  await group.selectOption('amateur');
  await expect(object).toHaveText('TWIN');
  const late = page.waitForResponse(response => response.url().includes('GROUP=weather'));
  releaseWeather();
  await (await late).finished();
  await expect(object).toHaveText('TWIN');

  const picker = page.getByLabel(/SELECTED OBJECT/);
  await picker.selectOption('502');
  await expect(picker).toHaveValue('502');
  await expect(page.getByTestId('world-land')).toHaveAttribute('d', /^M/);
});

test('coding gain and pointing loss change the link margin', async ({ page }) => {
  await page.goto('/');
  const margin = async () => {
    await open(page, 'Engineering Analysis');
    const text = await page.locator('.analysis-card [data-context-label="Link margin"]').innerText();
    return Number(text.match(/(-?[\d.]+) dB/)![1]);
  };
  const before = await margin();
  await open(page, 'Spacecraft');
  await page.getByLabel('CODING GAIN', { exact: true }).fill('5.5');
  await page.getByLabel('POINTING LOSS', { exact: true }).fill('2');
  expect(await margin()).toBeCloseTo(before + 3.5, 1);
  await open(page, 'Spacecraft');
  await page.getByLabel('CODING GAIN', { exact: true }).fill('15');
  await expect(page.getByRole('alert')).toContainText('Coding gain must be between 0 and 11.6 dB');
});
