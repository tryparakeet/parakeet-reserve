// Takes the words of the home's pair of cards, of the card under it and of what that opens, with the pair's drawing, out of
// parakeet-app's papers, and writes data/more-questions.json and data/hand.svg. scripts/make-pages.mjs puts them on the home,
// so none of it is typed. The words are those of "The words, final" in one paper. The other, the hand-off, has the three rows
// of My Kitchen, the two lines for VoiceOver, the drawing, and where a text parts.
//
//   node scripts/more-questions-words.mjs ../parakeet-app --day 2027-02-01 --labels 2027-01
//   node scripts/more-questions-words.mjs ../parakeet-app --labels 2027-01      the day stands in for the real one
//   node scripts/more-questions-words.mjs ../parakeet-app                       the day and the month both do
//
// `--day` is the day these words change on the site, and `--labels` the month of the newest label read: the last lines say
// both. Without them the hand-off's own stand in, marked so that they can't go live (scripts/no-stand-ins.mjs). So a change
// to the words always asks for its day. scripts/put-the-day.mjs puts in the day alone.
//
// It reads the app's repo as its main stands on GitHub (`git fetch` first), and writes nothing there.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fullDay } from './page-frame.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORDS = 'docs/SITE-31-A-PAGE-THAT-SHOWS-WHAT-WE-DO.md';
const HAND_OFF = 'docs/SITE-31-THE-HAND-OFF.md';

/** The first group of `re` in `text`, or all of what it found. It has to be there. */
function found(text, re, what) {
  const match = re.exec(text);
  if (!match) throw new Error(`The papers have no ${what} where it stood`);
  return match[1] ?? match[0];
}

/** The papers' straight quotes and apostrophes as the site writes them. */
export function curly(text) {
  const out = text.replace(/(^|[\s(])"/g, '$1“').replace(/"/g, '”').replace(/(\S)'/g, '$1’');
  if (/["']/.test(out)) throw new Error(`A quote opens where none should: ${text}`);
  return out;
}

/** A section's blocks between empty lines; a quoted one as the list of its paragraphs. */
const blocksOf = (section) => section.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean)
  .map((block) => (block.startsWith('>') ? block.split('\n').map((line) => line.replace(/^> ?/, '')).join('\n').split(/\n\s*\n/).map((p) => p.trim()) : block));

/** `text` in parts, a new one from each of `starts`, which stand in it once and in this order. */
function parted(text, starts) {
  const parts = [];
  let rest = text;
  for (const start of starts) {
    const at = rest.indexOf(` ${start}`);
    if (at < 1 || rest.indexOf(` ${start}`, at + 1) !== -1) throw new Error(`"${start}" doesn't stand in its text once: ${text}`);
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + 1);
  }
  return [...parts, rest];
}

/** Everything the home says there, from the two papers' own text. */
export function wordsFrom(page, handOff) {
  const blocks = blocksOf(found(page, /\n## The words, final\n([\s\S]*?)\n## /, 'section "The words, final"'));
  const after = (lead, step = 1) => {
    const at = blocks.findIndex((block) => typeof block === 'string' && block.startsWith(lead));
    const quoted = at === -1 ? null : blocks[at + step];
    if (!Array.isArray(quoted)) throw new Error(`"${lead}" has no words under it`);
    return quoted;
  };
  const quotedIn = (text) => [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);

  const splits = quotedIn(found(handOff, /\n- (The split is before .+)\n/, 'split of the pair\'s texts'));
  const card = (lead, split, picture) => {
    const [title, text] = after(lead);
    const [does, cannot] = parted(text, [split]);
    return { title: curly(title), does: curly(does), cannot: curly(cannot), picture: curly(picture) };
  };
  const rows = found(handOff, /\n- The words, from the picture on today's page: (.+)\.\n/, 'rows of My Kitchen').split('. ').map((row) => row.split(', '));
  if (rows.length !== 3 || rows.some((row) => row.length !== 3)) throw new Error('A row of My Kitchen is a food, what is left of it and a day');
  const head = quotedIn(found(handOff, /\n- (Top line: .+? at the right)/, 'top line of My Kitchen'));

  const starts = new Map([...handOff.matchAll(/^ {2}- ([^"\n]+\?) (".+")$/gm)].map(([, question, list]) => [question, quotedIn(list)]));
  const questions = (title) => after(`*${title}*`).map((text) => {
    const [, question, answer] = /^\*\*(.+?)\*\* ([\s\S]+)$/.exec(text) ?? [];
    if (!answer) throw new Error(`Not a question and its answer: ${text}`);
    const parts = parted(answer, starts.get(question) ?? []);
    starts.delete(question);
    return { question: curly(question), answer: parts.map(curly) };
  });
  const groups = ['Wasted food', 'Food allergies'].map((title) => ({ title, questions: questions(title) }));
  if (starts.size) throw new Error(`No such question to part: ${[...starts.keys()].join(' ')}`);

  const [last] = after('*Food allergies*', 2);
  const [, question, answer] = /"([^"]+\?)" becomes: "([\s\S]+)"$/.exec(blocks.find((block) => String(block).startsWith('**Under Questions:**'))) ?? [];
  if (!answer) throw new Error('No changed answer under Questions');
  const [day, labels] = quotedIn(found(handOff, /\n- (".+" and ".+" on the boards stand in for the real day and month)/, 'stand-in for the day and the month'));

  return {
    pair: [
      { ...card('**Under the spinach title', splits[0], found(handOff, /\n- The rows: "(.+)"\n/, 'line for the rows')), head: head.map(curly), rows: rows.map((row) => row.map(curly)) },
      card('**The new part', splits[1], found(handOff, /\n- The drawing: "(.+)"\n/, 'line for the drawing')),
    ],
    link: curly(after('**The link under both**')[0]),
    name: curly(found(page, /\n\*\*What it opens\*\* \(its name, "([^"]+)"/, 'name of what the link opens')),
    groups,
    last: curly(last.replace('[the site\'s own support address]', '{address}').replace('[the day it goes live]', '{day}').replace('[that month]', '{labels}')),
    skip: { question: curly(question), answer: curly(answer) },
    day,
    labels,
    stand_ins: ['day', 'labels'],
  };
}

const drawingFrom = (handOff) => `${found(handOff, /\n```svg\n([\s\S]+?)\n```/, 'drawing')}\n`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const flag = (name, re) => {
    const at = args.indexOf(name);
    if (at === -1) return null;
    const [, value] = args.splice(at, 2);
    if (!re.test(value ?? '')) throw new Error(`${name} is written as in the example at the top of this file`);
    return value;
  };
  const day = flag('--day', /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
  const labels = flag('--labels', /^\d{4}-(0[1-9]|1[0-2])$/);
  if (args.length !== 1 || (day && !labels)) throw new Error('node scripts/more-questions-words.mjs <the app\'s repo> [[--day YYYY-MM-DD] --labels YYYY-MM]');
  if (day && !new Date(`${day}T00:00Z`).toISOString().startsWith(day)) throw new Error(`No calendar has the day ${day}`);
  if (day && labels > day.slice(0, 7)) throw new Error(`On ${day} no label of ${labels} can have been read`);

  const git = (...what) => execFileSync('git', ['-C', args[0], ...what]).toString();
  const read = (file) => git('show', `origin/main:${file}`);
  const handOff = read(HAND_OFF);
  const words = wordsFrom(read(WORDS), handOff);
  const drawing = drawingFrom(handOff);   // both are whole before either is written
  if (day) words.day = fullDay(day);
  if (labels) words.labels = fullDay(`${labels}-01`).replace(' 1,', '');
  words.stand_ins = words.stand_ins.filter((name) => !{ day, labels }[name]);
  writeFileSync(path.join(ROOT, 'data', 'more-questions.json'), `${JSON.stringify(words, null, 2)}\n`);
  writeFileSync(path.join(ROOT, 'data', 'hand.svg'), drawing);
  console.log(`data/more-questions.json and data/hand.svg, from ${git('rev-parse', '--short', 'origin/main').trim()}; the last lines say ${words.day} and ${words.labels}${words.stand_ins.length ? `; to come: the real ${words.stand_ins.join(' and ')}` : ''}`);
}
