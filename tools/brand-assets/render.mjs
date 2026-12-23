// Development only. Start `npm run dev -- --port 5199`, then run: node tools/brand-assets/render.mjs [shot ...]
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const url = process.env.BRAND_RENDER_URL ?? 'http://localhost:5199/tools/brand-assets/index.html';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', error => console.error(error.message));
page.on('console', message => message.type() === 'error' && console.error(message.text()));
await page.goto(url);
await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 15000 });
const names = process.argv.slice(2).length ? process.argv.slice(2) : await page.evaluate(() => window.shotNames);
for (const name of names) {
  const data = await page.evaluate(shot => window.renderShot(shot), name);
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(`public/brand/${name}.webp`, bytes);
  console.log(name, `${Math.round(bytes.length / 1024)} KB`);
}
await browser.close();
