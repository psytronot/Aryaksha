import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, bypassCSP: true });

const openMenu = (page: Page) => page.getByRole('button', { name: 'Open navigation' }).click();
const menu = (page: Page) => page.getByRole('navigation', { name: 'Mobile navigation' });

/** Problems a person on a phone would meet on the page that is open now. */
async function phoneProblems(page: Page) {
  return page.evaluate(async () => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) problems.push('page scrolls sideways');
    const shown = (node: Element) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const name = (node: Element) => (node.getAttribute('aria-label') || node.textContent || node.tagName).trim().slice(0, 40);
    document.querySelectorAll('button, select, textarea, summary, input:not([type=range])').forEach(node => {
      if (!shown(node)) return;
      const box = (node.closest('label') ?? node).getBoundingClientRect();
      if (box.width < 24 || box.height < 24) problems.push(`small target: ${name(node)} ${Math.round(box.width)}x${Math.round(box.height)}`);
      if (node.matches('select, textarea, input:not([type=checkbox], [type=radio])') && parseFloat(getComputedStyle(node).fontSize) < 16) problems.push(`iPhone would zoom into: ${name(node)}`);
    });
    // @ts-expect-error axe is added to the page by the test
    const result = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] });
    for (const violation of result.violations) problems.push(`${violation.id}: ${violation.nodes[0].target}`);
    return problems;
  });
}

test('every workspace is usable on a phone', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await page.addScriptTag({ path: axePath });
  await openMenu(page);
  const labels = await menu(page).getByRole('button').allTextContents();
  await page.keyboard.press('Escape');
  expect(labels).toHaveLength(21);

  for (const label of labels) {
    await openMenu(page);
    await menu(page).getByRole('button', { name: label, exact: true }).click();
    // Mission is the page already open at the start, below the welcome section.
    if (label !== 'Mission') {
      await expect(page.locator('main h1').filter({ visible: true })).toBeInViewport();
      await expect(page).toHaveTitle(`${label} | Aryaksha`);
      await expect(page.locator('main')).toBeFocused();
    }
    expect.soft(await phoneProblems(page), label).toEqual([]);
  }
});

test('the menu shows every workspace and closes from the keyboard', async ({ page }) => {
  await page.goto('/');
  await openMenu(page);
  for (const button of await menu(page).getByRole('button').all()) await expect(button).toBeInViewport({ ratio: 1 });
  await expect(menu(page).getByRole('button', { name: 'Mission', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused();
});

test('help opens and closes by tap', async ({ page }) => {
  await page.goto('/');
  await openMenu(page);
  await menu(page).getByRole('button', { name: 'Payload', exact: true }).click();
  const help = page.getByRole('button', { name: 'Explain Payload mass' });
  const popover = page.locator('.help-tip', { has: help }).locator('.help-popover');
  // iPhone Safari does not focus a tapped button, so take focus away and check that help still opens.
  await help.evaluate(node => node.addEventListener('mousedown', event => event.preventDefault()));
  await help.tap();
  await expect(popover).toBeInViewport({ ratio: 1 });
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  await help.tap();
  await expect(popover).toBeHidden();
  await help.tap();
  await page.getByRole('heading', { level: 1 }).tap();
  await expect(popover).toBeHidden();
});
