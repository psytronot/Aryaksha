import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

test.use({ bypassCSP: true });
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const legal = (page: Page) => page.getByRole('navigation', { name: 'Legal' });

for (const [label, hash] of [['Privacy Policy', '#privacy'], ['Terms of Service', '#terms']]) {
  test(`${label} opens from the footer and by its address`, async ({ page }) => {
    await page.goto('/');
    await legal(page).getByRole('link', { name: label }).click();
    await expect(page.getByRole('heading', { level: 1, name: label })).toBeInViewport();
    await expect(page).toHaveTitle(`${label} | Aryaksha`);
    await expect(page.locator('main')).toBeFocused();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: label })).toBeVisible();
    expect(new URL(page.url()).hash).toBe(hash);

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.addScriptTag({ path: axePath });
      const found = await page.evaluate(async () => {
        // @ts-expect-error axe is added to the page by the test
        const result = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] });
        return { problems: result.violations.map((item: { id: string }) => item.id), sideways: document.documentElement.scrollWidth > window.innerWidth };
      });
      expect(found).toEqual({ problems: [], sideways: false });
    }
  });
}

test('leaving a legal page keeps the design and clears the address', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('MISSION NAME').fill('Footer test');
  await page.locator('.sidebar').getByRole('button', { name: 'Payload', exact: true }).click();
  await legal(page).getByRole('link', { name: 'Terms of Service' }).click();
  await expect(page).toHaveTitle('Terms of Service | Aryaksha');
  await page.goBack();
  await expect(page).toHaveTitle('Payload | Aryaksha');

  await legal(page).getByRole('link', { name: 'Privacy Policy' }).click();
  await expect(page).toHaveTitle('Privacy Policy | Aryaksha');
  await page.locator('.sidebar').getByRole('button', { name: 'Mission', exact: true }).click();
  await expect(page.getByLabel('MISSION NAME')).toHaveValue('Footer test');
  expect(new URL(page.url()).hash).toBe('');
});

// The privacy policy says these things. If this fails, the policy text has to change with the code.
test('the browser stores and contacts only what the privacy policy names', async ({ page, context }) => {
  const hosts = new Set<string>();
  await context.route(url => url.hostname !== '127.0.0.1', route => { hosts.add(new URL(route.request().url()).hostname); return route.abort(); });
  await page.goto('/');
  for (const button of await page.locator('.sidebar .nav-item').all()) {
    await button.click();
    await expect(page.locator('main h1').filter({ visible: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'SAVE', exact: true }).click();
  const allowed = ['celestrak.org', 'assets.science.nasa.gov'];
  expect([...hosts].filter(host => !allowed.includes(host))).toEqual([]);
  const keys = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
  expect(keys.filter(key => !['aryaksha-saved-missions', 'orbital-lab-coach-enabled', 'orbital-lab-space-weather'].includes(key))).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});
