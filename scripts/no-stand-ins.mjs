// Stops a deploy of the live site while a page holds a stand-in: words that keep the place of the real ones, marked
// data-stand-in. Netlify runs it for the live site alone (netlify.toml), so a preview still shows them.
//
//   node scripts/no-stand-ins.mjs            the pages of public/
//   node scripts/no-stand-ins.mjs <folder>   another folder's, for its test

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = process.argv[2] ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const found = readdirSync(folder, { recursive: true }).filter((name) => name.endsWith('.html'))
  .flatMap((name) => [...readFileSync(path.join(folder, name), 'utf8').matchAll(/\sdata-stand-in\b[^>]*>([^<]*)/g)].map(([, words]) => `${name}: ${words}`));

if (found.length) {
  console.error(`Not for the live site yet. These stand in for the real words:\n${found.join('\n')}`);
  process.exit(1);
}
console.log('No page holds a stand-in.');
