import { expect, test, type Page } from '@playwright/test';

const open = (page: Page, workspace: string) => page.locator('aside.sidebar').getByRole('button', { name: workspace, exact: true }).click();
const savedItems = (page: Page) => page.locator('.saved-list li');

test.beforeEach(async ({ page }) => {
  await page.route(/celestrak\.org|nasa\.gov|\/api\/imagery\//, route => route.abort());
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
});

async function saveOne(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await open(page, 'Saved Missions');
  await expect(savedItems(page)).toHaveCount(1);
  return page.getByRole('button', { name: /^Delete / });
}

test('holding Delete removes a mission, and letting go early does not', async ({ page }) => {
  const remove = await saveOne(page);
  await remove.hover();
  await page.mouse.down();
  await expect(remove).toHaveClass(/is-holding/);
  await page.waitForTimeout(300);
  await page.mouse.up();
  await expect(savedItems(page)).toHaveCount(1);
  await expect(remove).toHaveText('Delete for good');
  // Moving off the button calls the hold off.
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1400);
  await page.mouse.up();
  await expect(savedItems(page)).toHaveCount(1);

  await remove.hover();
  await page.mouse.down();
  await expect(savedItems(page)).toHaveCount(0);
  await page.mouse.up();
});

test('a key held down on Delete does not delete', async ({ page }) => {
  const remove = await saveOne(page);
  await remove.focus();
  for (let press = 0; press < 4; press++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(remove).toHaveText('Delete for good');
  await expect(savedItems(page)).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(savedItems(page)).toHaveCount(0);
});

test('the page finder opens a workspace from the keyboard', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Find a page' });
  await button.click();
  const field = page.getByRole('combobox', { name: 'Page name' });
  await expect(field).toBeFocused();
  await field.fill('mission');
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await field.press('ArrowDown');
  await expect(page.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await field.fill('no such page');
  await expect(page.getByText('No page has that name.')).toBeVisible();
  await field.press('Escape');
  await expect(button).toBeFocused();
  await button.click();
  await field.fill('fleet');
  await field.press('Enter');
  await expect(page).toHaveTitle('Fleet & Constellation | Aryaksha');
  await expect(page.locator('main')).toBeFocused();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the marker settles on the chosen item, motion ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/');
    await open(page, 'Fleet & Constellation');
    await page.getByRole('tab', { name: 'Read a real fleet' }).click();
    for (const [marker, item] of [['.sidebar > .glide-marker', '.sidebar .nav-item.active'], ['.fleet-tabs > .glide-marker', '.fleet-tabs [aria-selected=true]']]) {
      const gap = () => page.evaluate(([a, b]) => {
        const one = document.querySelector(a)!.getBoundingClientRect(), two = document.querySelector(b)!.getBoundingClientRect();
        return Math.max(Math.abs(one.x - two.x), Math.abs(one.y - two.y), Math.abs(one.width - two.width));
      }, [marker, item]);
      await expect.poll(gap).toBeLessThan(1.5);
    }
  });
}

test('with reduced motion the main button and pictures stay still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const start = page.getByRole('button', { name: 'Start Exploring' });
  const box = (await start.boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.move(box.x + 15, box.y + 8);
  expect(await start.evaluate(node => node.style.translate)).toBe('');
});
