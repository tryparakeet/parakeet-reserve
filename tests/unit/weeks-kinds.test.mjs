// The small line under a food on a free week's list, which says which kind to look for (scripts/weeks-kinds.mjs; parakeet-app's
// docs/SITE-27), and the one name it changes: all-purpose flour, where every dinner that uses it asks for whole wheat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asked, usesOf } from '../../scripts/weeks-kinds.mjs';

const uses = (...each) => each.map(([title, kind = null]) => ({ title, kind }));

test('on a week\'s list the line names the dinner it\'s for, or each of them, with a comma where a name has an "and" of its own', () => {
  const broth = (...each) => asked('Vegetable broth', uses(...each), false);
  assert.deepEqual(broth(['Red Beans and Rice', 'low sodium']), { name: 'Vegetable broth', says: 'For Red Beans and Rice, look for low sodium.' });
  assert.equal(broth(['Lentil Soup', 'low sodium'], ['Oodles of Noodles', 'low sodium']).says, 'For Lentil Soup and Oodles of Noodles, look for low sodium.');
  assert.equal(broth(['Red Beans and Rice', 'low sodium'], ['Oodles of Noodles', 'low sodium']).says, 'For Red Beans and Rice, and Oodles of Noodles, look for low sodium.');
  assert.equal(broth(['Lentil Soup', 'low sodium'], ['Red Beans and Rice', 'low sodium'], ['Oodles of Noodles', 'low sodium']).says, 'For Lentil Soup, Red Beans and Rice, and Oodles of Noodles, look for low sodium.');
});

test('a dinner that asks for nothing isn\'t named, one that asks twice is named once, two kinds are two sentences, and with nothing asked there\'s no line', () => {
  assert.equal(asked('Vegetable broth', uses(['Lentil Soup', 'low sodium'], ['Lentil Soup', 'low sodium']), false).says, 'For Lentil Soup, look for low sodium.');
  assert.equal(asked('Penne pasta', uses(['Pasta with Spinach Sauce'], ['Oodles of Noodles', 'whole wheat']), false).says, 'For Oodles of Noodles, look for whole wheat.');
  assert.equal(asked('Chicken broth', uses(['Chicken Veggie Risotto', 'reduced fat and unsalted'], ['Mediterranean Potato Soup', 'low sodium']), false).says,
    'For Chicken Veggie Risotto, look for reduced fat and unsalted. For Mediterranean Potato Soup, look for low sodium.');
  assert.deepEqual(asked('Onion', uses(['Lentil Soup'], ['Red Beans and Rice']), false), { name: 'Onion', says: null });
});

test('one dinner\'s own list says "Look for", with no name', () => {
  assert.deepEqual(asked('Monterey Jack', uses(['Spinach Quesadillas', 'low fat']), true), { name: 'Monterey Jack', says: 'Look for low fat.' });
});

test('all-purpose flour is whole wheat flour, with no line, where every dinner that uses it asks for that, and no other food changes its name', () => {
  const flour = (...each) => asked('All-purpose flour', uses(...each), false);
  assert.deepEqual(flour(['Oodles of Noodles', 'whole wheat']), { name: 'Whole wheat flour', says: null });
  assert.deepEqual(flour(['Oodles of Noodles', 'whole wheat'], ['Corn Chowder', 'whole wheat']), { name: 'Whole wheat flour', says: null });
  assert.deepEqual(asked('All-purpose flour', uses(['Oodles of Noodles', 'whole wheat']), true), { name: 'Whole wheat flour', says: null });
  // One of them uses it as its name says, so the bag to buy is that one, and the line tells the other.
  assert.deepEqual(flour(['Corn Chowder'], ['Oodles of Noodles', 'whole wheat']), { name: 'All-purpose flour', says: 'For Oodles of Noodles, look for whole wheat.' });
  assert.deepEqual(flour(['Corn Chowder']), { name: 'All-purpose flour', says: null });
  // These names leave the kind open: there's a whole wheat penne and a whole wheat egg noodle.
  for (const name of ['Penne pasta', 'Egg noodles', 'Flour tortillas']) {
    assert.deepEqual(asked(name, uses(['Oodles of Noodles', 'whole wheat']), false), { name, says: 'For Oodles of Noodles, look for whole wheat.' });
  }
});

// Without the stew, the list would say whole wheat flour, which is the wrong bag for it.
test('a dinner that asks for no kind counts among a food\'s uses, so its own flour stays on the list', () => {
  const recipes = [
    { title: 'Oodles of Noodles', ingredients: [{ ingredientId: 'garlic' }, { ingredientId: 'flour', says: 'whole wheat' }] },
    { title: 'Witches Brew Spud Stew', ingredients: [{ ingredientId: 'flour' }] },
    { title: 'Lentil Soup', ingredients: [{ ingredientId: 'garlic' }] },
  ];
  assert.deepEqual(usesOf('flour', recipes), [{ title: 'Oodles of Noodles', kind: 'whole wheat' }, { title: 'Witches Brew Spud Stew', kind: null }]);
  assert.deepEqual(asked('All-purpose flour', usesOf('flour', recipes), false), { name: 'All-purpose flour', says: 'For Oodles of Noodles, look for whole wheat.' });
});
