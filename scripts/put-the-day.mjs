// Puts the real day wherever one stands in for it: at the top of Privacy, at About's foot, and in the last lines of the home's
// part on wasted food and food allergies. It's for the day the words around them go live, and it changes nothing else.
//
//   node scripts/put-the-day.mjs 2027-02-01
//
// Privacy's test then wants the same day.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fullDay } from './page-frame.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORDS = 'data/more-questions.json';

const [, , day = ''] = process.argv;
const date = new Date(`${day}T00:00Z`);
if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(date.valueOf()) || !date.toISOString().startsWith(day)) throw new Error('node scripts/put-the-day.mjs YYYY-MM-DD, a day in the calendar');
const { labels } = JSON.parse(readFileSync(path.join(ROOT, WORDS), 'utf8'));
if (date < new Date(`1 ${labels} UTC`)) throw new Error(`On ${day} no label of ${labels} can have been read`);

const put = (file, withDay) => {
  const before = readFileSync(path.join(ROOT, file), 'utf8');
  const after = withDay(before);
  if (after !== before) writeFileSync(path.join(ROOT, file), after);
  console.log(`${file}: ${after === before ? 'no day stood in' : fullDay(day)}`);
};
put(WORDS, (text) => {
  const words = JSON.parse(text);
  if (words.stand_ins.includes('day')) Object.assign(words, { day: fullDay(day), stand_ins: words.stand_ins.filter((name) => name !== 'day') });
  return `${JSON.stringify(words, null, 2)}\n`;
});
put('public/privacy.html', (html) => html.replace(/<span data-stand-in>[A-Z][a-z]+ \d{1,2}, \d{4}<\/span>/, fullDay(day)));
put('public/about.html', (html) => html.replace(/<time datetime="[^"]*" data-stand-in>[^<]*<\/time>/, `<time datetime="${day}">${fullDay(day)}</time>`));

// The home's own is made from its words, and About keeps the day at its foot. Then what the live site's deploy asks.
for (const script of ['make-pages.mjs', 'no-stand-ins.mjs']) execFileSync(process.execPath, [path.join(ROOT, 'scripts', script)], { stdio: 'inherit' });
