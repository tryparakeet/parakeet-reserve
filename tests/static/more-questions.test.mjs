// The words of the home's pair of cards, of the card under it and of the fourteen questions that opens (SITE-31), as
// scripts/more-questions-words.mjs takes them out of the paper, against the digest of the ones that were said yes to, and the
// drawing of a hand with a pack the same way.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { curly } from '../../scripts/more-questions-words.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { day, labels, stand_ins: standIns, ...said } = JSON.parse(readFileSync(join(ROOT, 'data', 'more-questions.json'), 'utf8'));
const hand = readFileSync(join(ROOT, 'data', 'hand.svg'), 'utf8');

const strings = (value) => (typeof value === 'string' ? [value] : Object.values(value).flatMap(strings));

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
