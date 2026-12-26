// Turns the Yale Bright Star Catalogue (5th edition) into the compact list the Earth 3D sky draws.
// Source JSON: https://github.com/brettonw/YaleBrightStarCatalog (bsc5-short.json, MIT).
// Usage: node tools/star-catalog/build.mjs <bsc5-short.json>
import { readFileSync, writeFileSync } from 'node:fs';

const FAINTEST = 5.5;
const numbers = text => text.match(/[\d.]+/g).map(Number);
const flat = [];
for (const star of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  const magnitude = Number(star.V);
  if (!(magnitude <= FAINTEST)) continue;
  const [h, m, s] = numbers(star.RA);
  const [d, arcmin, arcsec] = numbers(star.Dec);
  const dec = (d + arcmin / 60 + arcsec / 3600) * (/^[-−]/.test(star.Dec) ? -1 : 1);
  flat.push(Math.round((h + m / 60 + s / 3600) * 1500), Math.round(dec * 100), Math.round(magnitude * 100), Math.round(Number(star.K ?? 6000) / 50));
}
writeFileSync(new URL('../../src/earth3d/stars.json', import.meta.url), JSON.stringify(flat) + '\n');
console.log(`${flat.length / 4} stars`);
