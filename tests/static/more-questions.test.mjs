// The home's pair of cards, the card under it and the fourteen questions that opens (SITE-31): every word on the page against
// data/more-questions.json, which scripts/more-questions-words.mjs takes out of the paper with the final words, and those
// against the digest of the ones that were said yes to, the drawing too; the day and the month; the drawing's colours
// and the words on its label. What the opened page shows is tests/e2e/more-questions.spec.mjs's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { withMoreQuestions } from '../../scripts/more-questions.mjs';
import { curly } from '../../scripts/more-questions-words.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...name) => readFileSync(join(ROOT, ...name), 'utf8');

const index = read('public', 'index.html');
const css = read('public', 'styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const words = JSON.parse(read('data', 'more-questions.json'));
const hand = read('data', 'hand.svg');
const { day, labels, stand_ins: standIns, ...said } = words;

// The part itself, from the line that says it's made to the stores.
const [, part] = /<!-- Down to the stores, made by [^>]*-->\n([\s\S]*?)\n {2}<div class="stores" data-reveal>/.exec(index);
const [svg] = /<svg viewBox="0 0 520 480"[\s\S]*?<\/svg>/.exec(part);

/** The words of a piece of the page, tags out. */
const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
const strings = (value) => (typeof value === 'string' ? [value] : Object.values(value).flatMap(strings));

test('the home has this part as the script makes it from the data: after a change, run node scripts/make-pages.mjs', () => {
  assert.equal(withMoreQuestions(index, words, hand), index);
  assert.equal(new Set(index.match(/<svg class="faq-plus"[\s\S]*?<\/svg>/g)).size, 1, 'its pluses are the ones in Questions');
});

test('every word of it, in the page\'s order, is the data\'s, and nothing else stands there', () => {
  const texts = /<(h2|h3|p|summary)\b[^>]*>([\s\S]*?)<\/\1>|\saria-label="([^"]*)"/g;
  assert.deepEqual([...part.matchAll(texts)].map(([, , text, label]) => plain(text ?? label)), [
    ...words.pair.flatMap(({ title, does, cannot, picture, head, rows = [] }) => [title, does, cannot, picture, ...(head ? [head] : []), ...rows].map((text) => [text].flat().join(' '))),
    words.link,
    words.name,
    ...words.groups.flatMap(({ title, questions }) => [title, ...questions.flatMap(({ question, answer }) => [question, ...answer])]),
    words.last.replace('{address}', 'support.parakeet@gmail.com').replace('{day}', day).replace('{labels}', labels),
  ]);
  assert.equal(plain(part.replace(svg, '').replace(texts, '')), '', 'no word outside those');
  assert.deepEqual(words.groups.map(({ title, questions }) => [title, questions.length]), [['Wasted food', 7], ['Food allergies', 7]]);
});

// A change to the words, or to the drawing, is made in the paper, and scripts/more-questions-words.mjs brings it here with its
// day. The new digest says that it was meant.
test('the words and the drawing are the ones that were said yes to, with curly quotes and apostrophes', () => {
  const digest = (text) => createHash('sha256').update(text).digest('hex');
  assert.equal(digest(JSON.stringify(said)), '9e81b2f006a57680c20950da8d45fc2f3f8fa7d9f11dc6220ccba565166df954');
  assert.equal(digest(hand), '28148a3619e5e527c5173c91509d882d018823d1e9702534bf9b191b9e1a60bb');
  for (const text of strings(said)) assert.doesNotMatch(text, /["'`*[\]]|\s{2}|^\s|\s$/, `${text}: a straight quote, or a mark of the paper's`);
  assert.equal(curly('It isn\'t. "May contain milk," it says ("milk").'), 'It isn’t. “May contain milk,” it says (“milk”).');
  assert.throws(() => curly('the \'milk\''), /opens where none should/);
});

test('"AI" stands on the home twice: in the promise about the recipes, and in the answer that says how it reads the labels', () => {
  const at = [...index.matchAll(/>([^<]*\bAI\b[^<]*)</g)].flatMap(([, text]) => text.split(/(?<=\.) /).filter((sentence) => /\bAI\b/.test(sentence)));
  assert.deepEqual(at, ['We use AI for the reading, and we check it step by step.', 'None will be made by AI.']);
});

/* ---------- the day and the month ---------- */

test('the last lines say the day of the last change and the month of the newest label; a stand-in for them is marked', () => {
  const marked = [...index.matchAll(/<span data-stand-in>([^<]*)<\/span>/g)].map(([, text]) => text);
  assert.deepEqual(marked, standIns ? [day, labels] : []);
  assert.match(day, /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d$/);
  assert.match(labels, /^(January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/);

  const real = withMoreQuestions(index, { ...said, day: 'March 3, 2031', labels: 'February 2031', stand_ins: false }, hand);
  assert.doesNotMatch(real, /data-stand-in/);
  assert.ok(real.includes('This part last changed on March 3, 2031, and the newest labels we’ve read are from February 2031.</p>'));
});

/* ---------- the drawing and the rows ---------- */

test('the drawing: in the site\'s own colours, its label in the page\'s letters with the words that the line for VoiceOver says, and nothing from elsewhere', () => {
  const token = (name) => new RegExp(`${name}:\\s*(#[0-9A-F]{6});`).exec(css)[1];
  assert.deepEqual([...new Set(svg.match(/#[0-9A-Fa-f]{3,8}\b/g))].sort(), ['--ink', '--white', '--sky', '--sky-soft'].map(token).sort());
  assert.doesNotMatch(svg, /font-family|style=|class=|<image|href|url\(|<title|<script/);
  assert.match(svg, /^<svg [^>]*aria-hidden="true"/, 'VoiceOver reads the line, not the drawing');
  const label = [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(([, text]) => plain(text.replace(/<\/tspan><tspan[^>]*>/g, ' ')));
  assert.deepEqual(label, ['Ingredients', 'Wheat flour, water, sugar, butter, yeast, milk powder, salt.', 'Contains wheat and milk.']);
  assert.ok(words.pair[1].picture.endsWith(` The label says: ${label[0]}. ${label[1]} ${label[2]}`));
  assert.equal(part.match(/role="img"/g).length, 2, 'the rows and the drawing are the two pictures');
  assert.doesNotMatch(part, /<img\b|<picture\b|background-image/, 'neither is a file');
});

test('the three rows from My Kitchen: what the line for VoiceOver says of each', () => {
  const { picture, rows } = words.pair[0];
  assert.deepEqual(rows.map(([food]) => food), ['Ground beef', 'Spinach', 'Mushrooms']);
  const at = rows.map(([food, , until]) => new RegExp(`\\b${food}, good until ${until}\\b`, 'i').exec(picture)?.index);
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? 0)), `${picture}: each food with its day, in the rows' order`);
  assert.deepEqual([...part.matchAll(/<em( class="soon")?>([^<]*)<\/em>/g)].map(([, soon, until]) => [until, Boolean(soon)]), [['Tomorrow', true], ['Tuesday', false], ['Wednesday', false]], 'the nearest day stands out');
});

test('no markup that lists these questions for search engines', () => {
  assert.doesNotMatch(index, /FAQPage|acceptedAnswer|itemtype|itemprop/);
});
