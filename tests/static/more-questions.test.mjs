// The home's pair of cards, the card under it and the fourteen questions that opens (SITE-31): every word on the page against
// data/more-questions.json, which scripts/more-questions-words.mjs takes out of the paper with the final words, and those
// against the digest of the ones that were said yes to, the drawing too; the day and the month, which can't go live while
// others stand in for them, and the command that puts the real day there, on Privacy and on About; the drawing's colours and
// the words on its label; the spots that the addresses lead to; and that nothing on the page or in the counters notes who
// opens this part. What the opened page shows is tests/e2e/more-questions.spec.mjs's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { withMoreQuestions } from '../../scripts/more-questions.mjs';
import { curly } from '../../scripts/more-questions-words.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...name) => readFileSync(join(ROOT, ...name), 'utf8');

const index = read('public', 'index.html');
const css = read('public', 'styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const app = read('public', 'app.js');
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
  assert.equal(digest(JSON.stringify(said)), 'e5763acefb03655a4b98ecb0c95ea19d72dff8589be770eea85a9ba164a05408');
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
  assert.deepEqual(marked, ['day', 'labels'].filter((name) => standIns.includes(name)).map((name) => words[name]));
  assert.match(day, /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d$/);
  assert.match(labels, /^(January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/);
  assert.ok(new Date(`1 ${labels} UTC`) <= new Date(`${day} UTC`), 'no label is newer than the day');

  const real = withMoreQuestions(index, { ...said, day: 'March 3, 2031', labels: 'February 2031', stand_ins: [] }, hand);
  assert.doesNotMatch(real, /data-stand-in/);
  assert.ok(real.includes('This part last changed on March 3, 2031, and the newest labels we’ve read are from February 2031.</p>'));
});

test('no page with a stand-in goes live: what Netlify runs before a deploy of the live site stops there', () => {
  const guard = (...folder) => spawnSync(process.execPath, [join(ROOT, 'scripts', 'no-stand-ins.mjs'), ...folder], { encoding: 'utf8' });
  const folder = mkdtempSync(join(tmpdir(), 'stand-ins-'));
  try {
    mkdirSync(join(folder, 'weeks'));
    writeFileSync(join(folder, 'index.html'), withMoreQuestions(index, { ...said, day, labels, stand_ins: [] }, hand));
    writeFileSync(join(folder, 'weeks', 'lent.html'), '<p>February 12</p>');
    assert.deepEqual([guard(folder).status, guard(folder).stdout], [0, 'No page holds a stand-in.\n']);

    writeFileSync(join(folder, 'weeks', 'lent.html'), '<p><time class="day" data-stand-in>February 12</time></p>');
    assert.deepEqual([guard(folder).status, guard(folder).stderr.split('\n').slice(1)], [1, [`${join('weeks', 'lent.html')}: February 12`, '']], 'on any page');

    writeFileSync(join(folder, 'index.html'), withMoreQuestions(index, { ...said, day, labels, stand_ins: ['day', 'labels'] }, hand));
    assert.equal(guard(folder).status, 1);
    assert.ok(guard(folder).stderr.includes(`index.html: ${day}\nindex.html: ${labels}\n`));
  } finally {
    rmSync(folder, { recursive: true });
  }
  const waits = ['index', 'privacy', 'about'].some((name) => read('public', `${name}.html`).includes(' data-stand-in'));
  assert.equal(guard().status, waits ? 1 : 0, waits ? 'the site as it is now can\'t go live' : 'the site as it is now can go live');
});

// The three places that have a day, as they stand before it's known: the home's from its data, Privacy's, and About's, which
// keeps its stand-in when its other words change. Then the command, as it's run on the day.
test('one command puts the real day in the three places where one stands in, and nothing else changes', () => {
  const folder = mkdtempSync(join(tmpdir(), 'the-day-'));
  const at = (...name) => join(folder, ...name);
  const texts = () => Object.fromEntries(['data/more-questions.json', 'public/index.html', 'public/privacy.html', 'public/about.html', 'public/terms.html'].map((name) => [name, readFileSync(at(name), 'utf8')]));
  const run = (script, ...args) => spawnSync(process.execPath, [at('scripts', script), ...args], { encoding: 'utf8' });
  const put = (name, from, to) => writeFileSync(at(name), texts()[name].replace(from, to));
  try {
    for (const name of ['scripts', 'data', 'public']) cpSync(join(ROOT, name), at(name), { recursive: true, filter: (from) => !/[\\/](?:assets|media)$/.test(from) });
    writeFileSync(at('data', 'more-questions.json'), `${JSON.stringify({ ...said, day: 'March 9, 2031', labels: 'February 2031', stand_ins: ['day'] }, null, 2)}\n`);
    put('public/privacy.html', /Last updated: .+\.<\/p>/, 'Last updated: <span data-stand-in>March 9, 2031</span>.</p>');
    put('public/about.html', /<time [^>]*>[^<]*<\/time>/, '<time datetime="2031-03-09" data-stand-in>March 9, 2031</time>');
    put('public/about.html', 'What is Parakeet?', 'An older question');
    assert.equal(run('make-pages.mjs').status, 0);
    const before = texts();
    assert.ok(before['public/about.html'].includes('What is Parakeet?') && before['public/about.html'].includes('data-stand-in>March 9, 2031<'), 'About\'s words are new, and its day still stands in');
    assert.equal(run('no-stand-ins.mjs').stderr.match(/: March 9, 2031$/gm).length, 3);

    for (const day of ['2031-01-31', '2031-02-29', '2031-3-7', '']) assert.notEqual(run('put-the-day.mjs', day).status, 0, `${day}: before the newest label's month, or not a day`);
    assert.deepEqual(texts(), before, 'a day that can\'t be changes nothing');

    const done = run('put-the-day.mjs', '2031-03-07');
    assert.deepEqual([done.status, done.stdout.trim().split('\n').at(-1)], [0, 'No page holds a stand-in.'], done.stderr);
    const real = (text) => text.replace(/<time datetime="2031-03-09" data-stand-in>/, '<time datetime="2031-03-07">').replace(/<span data-stand-in>(March 9, 2031)<\/span>/, '$1').replace('"stand_ins": [\n    "day"\n  ]', '"stand_ins": []').replace('March 9, 2031', 'March 7, 2031');
    assert.deepEqual(texts(), Object.fromEntries(Object.entries(before).map(([name, text]) => [name, real(text)])), 'the day, and nothing else');
  } finally {
    rmSync(folder, { recursive: true });
  }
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

/* ---------- the addresses ---------- */

const ADDRESSES = ['more-questions', 'food-allergies', 'food-allergies-open'];

test('each address has its spot, once, which can take the focus: the card\'s own row, and the title of "Food allergies"', () => {
  for (const id of ADDRESSES) assert.equal(index.split(` id="${id}"`).length, 2, `#${id}`);
  assert.ok(part.includes('<summary class="ask-row" id="more-questions">'));
  assert.ok(part.includes('<h3 class="ask-name" id="food-allergies" tabindex="-1"><span id="food-allergies-open" tabindex="-1">Food allergies</span></h3>'));
  assert.ok(app.includes(`\n  var PART = /^#(${ADDRESSES.join('|')})$/;\n`), 'app.js knows the same three');
  const pages = readdirSync(join(ROOT, 'public'), { recursive: true }).filter((name) => name.endsWith('.html'));
  const links = pages.flatMap((name) => [...read('public', name).matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map(([, href]) => [name, href])).filter(([, href]) => /allerg|more-questions|left-over/i.test(href));
  assert.deepEqual(links.sort(), [['about.html', '/#left-over'], ['about.html', '/allergies'], ['index.html', '#food-allergies']], 'About leads to the first card and to the allergies, and the answer about skipping foods does too');
  assert.ok(part.includes('<section class="case" aria-labelledby="left-over" data-reveal>\n      <h2 class="case-title" id="left-over">'), 'the first card by its title');
});

// What somebody is allergic to is nobody's business, so there is nothing here to count or to keep: not that the card or a
// question was opened, and not that a visit came by one of the addresses.
test('nothing notes who opens this part or who comes to it: not the page, not its script, not the counters', () => {
  assert.doesNotMatch(part, /data-tap|data-plan|<form|<input|<button|<script|\son[a-z]+=/, 'nothing in it that the script counts');

  const landing = /\n {2}\/\* -+ the addresses that open the card under the pair[\s\S]*?(?=\n {2}\/\* -+ sheet -+ \*\/)/.exec(app)[0];
  assert.doesNotMatch(landing.replace(/\/\*[\s\S]*?\*\//g, ''), /\b(send|beacon|post|ask|payload|request|xhr|fetch|sendBeacon)\(|XMLHttpRequest|cookie|[sS]torage|indexedDB|history\.|dataset|setAttribute/, 'the landing sends and keeps nothing');
  // A visit that lands there leaves out the site it came from and its link's tags: a site about allergies, or a newsletter's
  // own tag, would say who came for this. From a page of ours it says so, or it would be the one visit from there that doesn't.
  // That's all the rest of the script does with what stands after a #.
  const rest = app.replace(landing, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const known = /\bPART\b|\bplain\b|\.hash\b|\.href\b|document\.URL|documentURI|hashchange|:target|ask-|more-questions|[aA]llerg/;
  assert.deepEqual(rest.split('\n').filter((line) => known.test(line)).map((line) => line.trim()), [
    `var PART = /^#(${ADDRESSES.join('|')})$/;`,
    'var plain = PART.test(location.hash);',
    'try { params = plain ? null : new URLSearchParams(location.search); } catch (e) { params = null; }',
    'ref: plain && refOrigin(doc.referrer) !== location.origin ? \'\' : refOrigin(doc.referrer),',
  ]);
  assert.match(rest, /\n {4}page: location\.pathname\./, 'a row says the page alone');

  for (const name of readdirSync(join(ROOT, 'netlify', 'functions')).filter((file) => /^event/.test(file))) {
    assert.doesNotMatch(read('netlify', 'functions', name), /allerg|more-questions/i, `${name}: the website's counter knows none of it`);
  }
});

test('no markup that lists these questions for search engines', () => {
  assert.doesNotMatch(index, /FAQPage|acceptedAnswer|itemtype|itemprop/);
});
