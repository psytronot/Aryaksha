import { expect, test, type Page } from '@playwright/test';

async function openEarth(page: Page) {
  await page.addInitScript(() => localStorage.setItem('orbital-lab-coach-enabled', 'false'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Simulation', exact: true }).click();
  await expect(page.locator('.earth3d-canvas canvas')).toBeVisible({ timeout: 15_000 });
  return {
    canvas: page.locator('.earth3d-canvas'),
    mode: (name: string) => page.locator('[aria-label="Camera modes"]').getByRole('button', { name, exact: true }),
    labels: page.locator('.earth3d-part-labels span'),
  };
}

test('Take apart labels the parts of the design and closes again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (/shader|THREE\./i.test(message.text()) && message.type() === 'error') errors.push(message.text()); });
  const { canvas, mode, labels } = await openEarth(page);
  await mode('Take apart').click();
  await expect(mode('Take apart')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveAttribute('data-camera-mode', 'SATELLITE');
  await expect(labels.first()).toBeVisible({ timeout: 15_000 });
  await expect(labels.filter({ hasText: 'Solar arrays' })).toContainText('m²');
  await expect(labels.filter({ hasText: 'Battery' })).toContainText('Wh');
  await expect(canvas).toHaveAttribute('data-earth-relief', 'gmted2010-etopo1');

  await mode('Earth').click();
  await expect(mode('Take apart')).toHaveAttribute('aria-pressed', 'false');
  await expect(labels.first()).toBeHidden();
  expect(errors).toEqual([]);
});

test('the fly-through plays with captions and stops when the person takes over', async ({ page }) => {
  const { canvas, mode } = await openEarth(page);
  const caption = page.locator('.earth3d-fly-caption');
  await mode('Fly-through').click();
  await expect(canvas).toHaveAttribute('data-fly-through', 'true');
  await expect(caption).toHaveText('The sunlit side of Earth');
  await expect(caption).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(canvas).toHaveAttribute('data-fly-through', 'false');
  await expect(caption).toBeHidden();
});
