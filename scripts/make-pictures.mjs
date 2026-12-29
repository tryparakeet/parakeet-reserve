// Draws the picture each link to the free weeks shows (weeks-pictures.mjs), into public/media, and takes away the ones no page
// names any more. Run it after make-pages.mjs, whenever a title, a list or the look in weeks-pictures.mjs changes: a static test
// fails until it's done. It leaves alone the ones that are there, so after a change to this file or to Outfit, delete them first.
// But not a week's tall one (`tall` in weeks-pages.mjs): it isn't drawn here, it's parakeet-app's own file.
//
//   node scripts/make-pictures.mjs
//
// It needs Playwright's Chromium, as the browser tests do. The letters are Outfit (SIL Open Font License 1.1), from the dev
// package @fontsource/outfit.

import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { piecesOf } from './page-frame.mjs';
import { weeksPages, weeksPictures } from './weeks-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = path.join(ROOT, 'public', 'media');
const read = (...name) => readFileSync(path.join(ROOT, ...name));

const data = JSON.parse(read('data', 'weeks.json'));
const pieces = piecesOf(read('public', 'index.html').toString());
const pictures = Object.values(weeksPictures(data, pieces));
const letters = [500, 600, 700].map((weight) => {
  const font = read('node_modules', '@fontsource', 'outfit', 'files', `outfit-latin-${weight}-normal.woff2`).toString('base64');
  return `@font-face { font-family: Outfit; font-weight: ${weight}; src: url(data:font/woff2;base64,${font}); }`;
}).join('\n');

/** The title as large as its tile takes; then the rows there's no room for, all but the last, which stop the drawing. */
function fit() {
  const title = document.querySelector('h1');
  for (let size = parseFloat(getComputedStyle(title).fontSize); title.offsetHeight > 336 || title.scrollWidth > title.clientWidth; size -= 2) title.style.fontSize = `${size}px`;
  const end = document.querySelector('.sky').getBoundingClientRect().bottom;
  return [...document.querySelectorAll('li:not(:last-child)')].filter((row) => row.getBoundingClientRect().bottom > end).map((row) => row.textContent);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const { file, drawing } of pictures.filter((picture) => !existsSync(path.join(MEDIA, picture.file)))) {
  await page.setContent(drawing.replace('<style>', `<style>${letters}`));
  await page.evaluate(() => document.fonts.ready);
  const cut = await page.evaluate(fit);
  if (cut.length > 0) throw new Error(`${file}: no room for ${cut.join(', ')}`);
  writeFileSync(path.join(MEDIA, file), await page.screenshot());
  console.log(`public/media/${file}`);
}
await browser.close();

const named = new Set(Object.values(weeksPages(data, pieces)).join('\n').match(/share-[a-z0-9-]+\.png/g));
for (const file of readdirSync(MEDIA).filter((name) => /^share-[a-z-]+-[0-9a-f]{8}\.png$/.test(name) && !named.has(name))) {
  rmSync(path.join(MEDIA, file));
  console.log(`public/media/${file} is gone`);
}
