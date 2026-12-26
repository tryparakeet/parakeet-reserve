// Opens every dinner's link on the free weeks once, and says which don't answer (parakeet-app,
// docs/SITE-24-THE-FREE-WEEKS.md, "Working"). A script, not a test: the sites are the groups', and npm run check can't wait
// on them. Run it before the pages go live, and whenever data/weeks.json is made anew.
//
//   node scripts/weeks-links.mjs
//
// A link answers when its page comes back with a 200 and the dinner's name on it, so one that now opens a group's front page
// or a "not found" page is told too. A PDF's words can't be read here, so its address has to name the dinner. The sites are
// asked side by side, and each site one page at a time.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOST_MS = 20_000;
const PAUSE_MS = 500;

const ENTITIES = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"' };

/** Words to compare: small letters and digits, whatever the page does with its quotes, dashes and accents. */
const plain = (text) => text
  .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, code) => String.fromCodePoint(parseInt(code, hex ? 16 : 10)))
  .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? ' ')
  .normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** What a dinner's link does: nothing to say when it answers, else what's wrong with it. */
async function wrongWith({ url, name }) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(MOST_MS),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; link check)', accept: 'text/html, application/pdf;q=0.9, */*;q=0.8' },
    });
    const page = await res.text();
    if (res.status !== 200) return `answers ${res.status}`;
    if (page.startsWith('%PDF-')) {
      const joined = (text) => plain(text).replaceAll(' ', '');
      return joined(decodeURIComponent(res.url)).includes(joined(name)) ? null : `opens a PDF whose address doesn't name it, ${res.url}`;
    }
    if (!plain(page).includes(plain(name))) return `opens a page without its name, ${res.url}`;
    return null;
  } catch (error) {
    return `doesn't answer: ${error.cause?.code ?? error.cause?.message ?? error.message}`;
  }
}

const { pages } = JSON.parse(readFileSync(path.join(ROOT, 'data', 'weeks.json'), 'utf8'));
const dinners = [...new Map(pages.flatMap((week) => week.dinners ?? week.nights).map((d) => [d.url, d])).values()];
const bySite = Map.groupBy(dinners, (d) => new URL(d.url).host);

const wrong = [];
await Promise.all([...bySite.values()].map(async (ofSite) => {
  for (const dinner of ofSite) {
    const what = await wrongWith(dinner);
    console.log(`${what ? 'NO ' : 'yes'}  ${dinner.name}, ${dinner.url}${what ? `\n     ${what}` : ''}`);
    if (what) wrong.push(dinner);
    await new Promise((done) => setTimeout(done, PAUSE_MS));
  }
}));

console.log(`\n${dinners.length - wrong.length} of ${dinners.length} dinners' links answer.`);
process.exitCode = wrong.length ? 1 : 0;
