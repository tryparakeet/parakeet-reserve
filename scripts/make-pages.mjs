// Writes the pages that are made and not typed: the free weeks (public/weeks.html and public/weeks/) and About
// (public/about.html), from data/weeks.json and the home. Run it after scripts/weeks-pick.mjs, after a change to their
// words (scripts/weeks-pages.mjs, scripts/about-page.mjs), and after one to the home's header, footer, badge, stores,
// groups or email step.
//
//   node scripts/make-pages.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aboutChanged, aboutPage } from './about-page.mjs';
import { piecesOf } from './page-frame.mjs';
import { weeksPages } from './weeks-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...name) => path.join(ROOT, ...name);
const read = (...name) => readFileSync(at(...name), 'utf8');

const data = JSON.parse(read('data', 'weeks.json'));
const home = read('public', 'index.html');
const pieces = piecesOf(home);
const before = existsSync(at('public', 'about.html')) ? read('public', 'about.html') : null;
const pages = { ...weeksPages(data, pieces), 'about.html': aboutPage(data, home, pieces, aboutChanged(data, home, pieces, before)) };

mkdirSync(at('public', 'weeks'), { recursive: true });
for (const [name, content] of Object.entries(pages)) {
  writeFileSync(at('public', name), content);
  console.log(`public/${name}`);
}
