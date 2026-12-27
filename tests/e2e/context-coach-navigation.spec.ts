import { expect, test } from '@playwright/test';

const workspaces = ['Mission', 'Payload', 'Spacecraft', 'Orbit & Maneuver', 'Simulation', 'Satellite Tracking',
  'Mission Analysis', 'Operations & Resources', 'Telemetry Intelligence', 'Fault Diagnosis', 'Advanced Orbital Dynamics', 'Orbit Determination', 'Fleet & Constellation', 'Design Search', 'Engineering Analysis', 'Verification', 'Result Confidence', 'Model Evaluation',
  'Saved Missions', 'Design Report', 'Instructions & Glossary', 'Engineering Knowledge', 'Calculator & Reference'];

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`Context Coach stays collapsed and clear of the first screen at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const coach = page.getByRole('complementary', { name: 'On-board tutor' });
    await expect(coach.getByRole('button', { name: 'Open Context Coach' })).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#context-coach-body')).toHaveCount(0);

    const coachBox = (await coach.boundingBox())!;
    const startBox = (await page.getByRole('button', { name: 'Start Exploring' }).boundingBox())!;
    expect(coachBox.height).toBeLessThanOrEqual(60);
    expect(startBox.y + startBox.height).toBeLessThanOrEqual(coachBox.y);
  });
}

test('Context Coach explains the hovered workspace without covering the menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Payload', exact: true }).click();
  await page.getByRole('button', { name: 'Open Context Coach' }).click();
  const coach = page.getByRole('complementary', { name: 'On-board tutor' });

  for (const [label, term] of [
    ['Telemetry Intelligence', 'Telemetry intelligence'],
    ['Mission Analysis', 'Orbital mission analysis']
  ]) {
    await page.locator('.sidebar').getByRole('button', { name: label, exact: true }).hover();
    await expect(coach.locator('.coach-title b')).toHaveText(term);
    await expect(coach).not.toContainText('Emissivity');
  }
  const coachBox = (await coach.boundingBox())!;
  const sidebarBox = (await page.locator('.sidebar').boundingBox())!;
  expect(coachBox.x).toBeGreaterThanOrEqual(sidebarBox.x + sidebarBox.width);

  await coach.getByRole('button', { name: 'Close Context Coach' }).click();
  await expect(page.locator('#context-coach-body')).toHaveCount(0);
});

test('desktop Simulation reaches every workspace', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Simulation', exact: true }).click();
  const menuButton = page.getByRole('button', { name: 'Open navigation' });
  await expect(menuButton).toBeVisible();
  await menuButton.click();

  const drawer = page.getByRole('navigation', { name: 'Mobile navigation' });
  for (const name of workspaces) {
    await expect(drawer.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await drawer.getByRole('button', { name: 'Satellite Tracking', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Satellite Tracking', exact: true })).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(page.locator('.sidebar')).toBeVisible();
});
