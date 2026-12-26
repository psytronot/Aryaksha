import { expect, test } from '@playwright/test';

test('desktop app shell renders and mission analysis navigation works', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  const response = await page.goto('/');
  expect(response?.ok()).toBeTruthy();
  await expect(page.getByRole('heading', { name: /Explore Space/ })).toBeVisible();

  await page.getByRole('button', { name: 'Mission Analysis', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Orbital Mission Analysis' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('mobile navigation opens, changes section and closes after selection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const openButton = page.getByRole('button', { name: 'Open navigation' });
  await expect(openButton).toHaveAttribute('aria-expanded', 'false');
  await openButton.click();

  const closeButton = page.getByRole('button', { name: 'Close navigation' });
  await expect(closeButton).toHaveAttribute('aria-expanded', 'true');
  const mobileNavigation = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(mobileNavigation).toBeVisible();
  await mobileNavigation.getByRole('button', { name: 'Satellite Tracking', exact: true }).click();

  await expect(page.getByRole('heading', { name: /Satellite tracking & pass planning/i })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'false');
});

test('mission analysis submits numeric inputs and renders the engine result', async ({ page }) => {
  let requestBody: unknown;
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/api/mission-analysis/orbit', async route => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        valid: true,
        engine: 'Orekit',
        engineVersion: '13.1.9',
        fidelity: 'Orekit numerical propagation (two-body)',
        assumptions: ['No J2, drag, solar radiation pressure or third-body forces'],
        orbit: {
          altitudeKm: 550,
          semiMajorAxisKm: 6928.137,
          eccentricity: 0.001,
          inclinationDeg: 97.6,
          periodSeconds: 5738.9928,
          periodMinutes: 95.64988,
          periapsisAltitudeKm: 543.0719,
          apoapsisAltitudeKm: 556.9281,
          circularVelocityKmS: 7.58509,
          specificOrbitalEnergyKm2S2: -28.76678
        },
        state: {
          elapsedSeconds: 0,
          epoch: '2000-01-01T11:59:27.816',
          timeScale: 'TAI',
          frame: 'EME2000',
          positionKm: [6921.2, 0, 0],
          velocityKmS: [0, -1.0, 7.5]
        },
        comparison: {
          engineAdapter: 'orekit-http',
          status: 'connected',
          note: 'Results returned by the independently hosted Orekit service.'
        }
      })
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Mission Analysis', exact: true }).click();
  await page.getByRole('button', { name: 'Run analysis', exact: true }).click();

  await expect(page.getByText(/Analysis completed · Orekit/)).toBeVisible();
  await expect(page.getByText('95.65 min')).toBeVisible();
  await expect(page.getByText('Connected: this result came from the Orekit numerical-propagation service.')).toBeVisible();
  expect(requestBody).toEqual({ altitudeKm: 550, inclinationDeg: 97.6, eccentricity: 0.001, elapsedSeconds: 0 });
  expect(pageErrors).toEqual([]);
});

test('mission analysis displays a structured service error and remains usable', async ({ page }) => {
  await page.route('**/api/mission-analysis/orbit', route => route.fulfill({
    status: 502,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Orekit service is configured but unavailable. Check its deployment and logs.' })
  }));

  await page.goto('/');
  await page.getByRole('button', { name: 'Mission Analysis', exact: true }).click();
  await page.getByRole('button', { name: 'Run analysis', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText('Orekit service is configured but unavailable.');
  await expect(page.getByRole('button', { name: 'Run analysis', exact: true })).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Orbital Mission Analysis' })).toBeVisible();
});

test('mission analysis wakes a sleeping engine and retries by itself', async ({ page }) => {
  let wakes = 0, attempts = 0;
  // Same origin, so this also passes the enforced content security policy.
  await page.route('**/api/mission-analysis/engine', route => route.fulfill({ json: { healthUrl: '/engine-health' } }));
  await page.route('**/engine-health', route => { wakes += 1; return route.fulfill({ json: { status: 'ok' } }); });
  await page.route('**/api/mission-analysis/orbit', route => {
    attempts += 1;
    return attempts === 1
      ? route.fulfill({ status: 502, json: { error: 'Orekit service returned HTTP 429 after 3 attempt(s).', engineStarting: true } })
      : route.fulfill({ status: 400, json: { error: 'Second attempt reached the engine.' } });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Mission Analysis', exact: true }).click();
  await expect.poll(() => wakes).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Run analysis', exact: true }).click();

  await expect(page.getByText('The orbit engine was asleep and is starting up.')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Second attempt reached the engine.', { timeout: 15_000 });
  expect(attempts).toBe(2);
});

test('mobile mission analysis rejects an Earth-intersecting orbit without showing metrics', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.getByRole('button', { name: 'Open navigation' }).click();
  const mobileNavigation = page.getByRole('navigation', { name: 'Mobile navigation' });
  await mobileNavigation.getByRole('button', { name: 'Mission Analysis', exact: true }).click();

  await page.getByRole('spinbutton', { name: 'Altitude above Earth in kilometres' }).fill('120');
  await page.getByRole('spinbutton', { name: 'Orbit eccentricity' }).fill('0.99');
  await page.getByRole('button', { name: 'Run analysis', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText('intersects Earth');
  await expect(page.getByText(/Analysis completed/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Run analysis', exact: true })).toBeEnabled();
});

test('invalid engineering orbit inputs produce a visible FAIL in Verification', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Orbit & Maneuver', exact: true }).click();

  await page.getByLabel('INCLINATION', { exact: true }).fill('181');
  await page.getByRole('button', { name: 'Verification', exact: true }).click();

  const inputCheck = page.locator('.verification-row').filter({ hasText: 'Engineering inputs valid' });
  await expect(inputCheck).toContainText('FAIL');
  await expect(page.getByText('Engineering inputs valid')).toBeVisible();
});

test('seasonal ground-track overlay matches equinox and solstice calibration', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Simulation', exact: true }).click();

  const epoch = page.getByLabel('Solar overlay epoch');
  const readSubsolarLatitude = async () => {
    const text = await page.locator('.ground-track-controls span').innerText();
    const match = text.match(/Sub-solar:\s*(-?\d+(?:\.\d+)?)° lat/);
    expect(match).not.toBeNull();
    return Number(match![1]);
  };
  const terminator = page.locator('.ground-track-svg path[stroke="#f59e0b"]');
  const groundTrack = page.locator('.ground-track-svg path[stroke="#51ddff"]');

  await epoch.selectOption('vernal');
  expect(Math.abs(await readSubsolarLatitude())).toBeLessThan(1);
  await expect(terminator).toHaveCount(2);
  await expect(groundTrack.first()).toBeVisible();

  await epoch.selectOption('summer');
  const summerLatitude = await readSubsolarLatitude();
  expect(summerLatitude).toBeGreaterThan(23);
  expect(summerLatitude).toBeLessThan(24);
  await expect(terminator).toHaveCount(2);

  await epoch.selectOption('autumnal');
  expect(Math.abs(await readSubsolarLatitude())).toBeLessThan(1);
  await expect(terminator).toHaveCount(2);

  await epoch.selectOption('winter');
  const winterLatitude = await readSubsolarLatitude();
  expect(winterLatitude).toBeLessThan(-23);
  expect(winterLatitude).toBeGreaterThan(-24);
  await expect(terminator).toHaveCount(2);
  await expect(groundTrack.first()).toBeVisible();
});


test('advanced Orbital Lab dynamics workspace propagates and compares a J2 trajectory', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Advanced Orbital Dynamics', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Advanced Orbital Dynamics' })).toBeVisible();
  await page.getByRole('button', { name: 'Propagate and compare', exact: true }).click();
  await expect(page.getByText('Propagation completed')).toBeVisible();
  await expect(page.getByText('Earth J2 oblateness')).toBeVisible();
  await expect(page.getByText(/POSITION DIFFERENCE/i)).toBeVisible();
  expect(pageErrors).toEqual([]);
});


test('Orbital Lab telemetry workspace ingests CSV and surfaces subsystem anomalies', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Telemetry Intelligence', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Telemetry Intelligence' })).toBeVisible();
  const csv = [
    'timestamp,temperature_c,bus_voltage_v,operating_mode',
    '2026-12-15T00:00:00Z,20,28,NOMINAL',
    '2026-12-15T00:01:00Z,20.1,28,NOMINAL',
    '2026-12-15T00:02:00Z,19.9,28.1,NOMINAL',
    '2026-12-15T00:03:00Z,20.2,27.9,NOMINAL',
    '2026-12-15T00:04:00Z,20,28,NOMINAL',
    '2026-12-15T00:05:00Z,20.1,28,NOMINAL',
    '2026-12-15T00:06:00Z,35,28,NOMINAL',
    '2026-12-15T00:07:00Z,20.2,28,SAFE'
  ].join('\n');
  await page.getByLabel('Telemetry CSV file').setInputFiles({ name: 'telemetry.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Analyze telemetry', exact: true }).click();
  await expect(page.getByText('Analysis completed')).toBeVisible();
  await expect(page.getByText('Thermal', { exact: true })).toBeVisible();
  await expect(page.getByText('60 s')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
