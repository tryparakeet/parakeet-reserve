// The kind that stands before a food's pack on a free week's list (scripts/weeks-kinds.mjs; parakeet-app's docs/UI-81, part 2):
// which one, where several dinners share the food, and the one name it changes: all-purpose flour, where every dinner that uses
// it asks for whole wheat.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asked, usesOf } from '../../scripts/weeks-kinds.mjs';

const uses = (...kinds) => kinds.map((kind, i) => ({ title: ['Lentil Soup', 'Red Beans and Rice', 'Oodles of Noodles'][i], kind }));

test('one dinner that asks for a kind is enough, however many share the food, and with none asked there\'s none', () => {
  assert.deepEqual(asked('Diced tomatoes', uses('low sodium')), { name: 'Diced tomatoes', says: 'low sodium' });
  assert.deepEqual(asked('Penne pasta', uses(null, 'whole wheat', null)), { name: 'Penne pasta', says: 'whole wheat' });
  assert.deepEqual(asked('Vegetable broth', uses('low sodium', 'low sodium', 'low sodium')), { name: 'Vegetable broth', says: 'low sodium' });
  assert.deepEqual(asked('Onion', uses(null, null)), { name: 'Onion', says: null });
});

test('of two kinds, the one that covers the other, whichever dinner comes first: no salt over low sodium, no fat over low fat', () => {
  for (const [kind, others] of [
    ['unsalted', ['low sodium', 'reduced sodium']],
    ['no salt added', ['low sodium', 'reduced sodium']],
    ['fat free', ['low fat', 'reduced fat']],
    // two at once, each for its own: the seven dinners' chicken broth, then what one of the two alone can't do
    ['reduced fat and unsalted', ['low sodium', 'reduced sodium', 'reduced fat', 'unsalted', 'reduced fat and low sodium']],
    ['fat free and no salt added', ['low fat and reduced sodium', 'reduced fat', 'low sodium']],
  ]) {
    for (const other of others) {
      for (const both of [[kind, other], [other, kind], [other, null, kind]]) assert.equal(asked('Chicken broth', uses(...both)).says, kind, both.join(' and then '));
    }
    assert.equal(asked('Chicken broth', uses(others[0], kind, others[1])).says, kind, `${kind} over two others`);
  }
});

test('where neither covers the other the pick stops, and says the food, who asks for what, and where to choose', () => {
  assert.throws(() => asked('Chicken broth', uses('low sodium', null, 'reduced sodium')), {
    message: 'Chicken broth: Lentil Soup asks for low sodium, Oodles of Noodles asks for reduced sodium, and none of these covers the rest. Say which does in COVERS, in scripts/weeks-kinds.mjs.',
  });
  for (const both of [
    ['low fat', 'reduced fat'], ['unsalted', 'no salt added'], ['fat free', 'low sodium'], ['unsalted', 'reduced fat'],
    ['reduced fat and unsalted', 'low fat'], ['unsalted', 'reduced fat and low sodium'], ['whole wheat', 'whole grain'], ['97% lean', '96% lean'],
  ]) {
    assert.throws(() => asked('Chicken broth', uses(...both)), /none of these covers the rest/, both.join(' and '));
    assert.throws(() => asked('Chicken broth', uses(...both.toReversed())), /none of these covers the rest/, both.join(' and '));
  }
  // The first covers the second and not the third, so there's still no one kind for all three.
  assert.throws(() => asked('Chicken broth', uses('unsalted', 'low sodium', 'low fat')), /none of these covers the rest/);
});

test('all-purpose flour is whole wheat flour where every dinner that uses it asks for that, and it never stands beside "whole wheat"', () => {
  const flour = (...kinds) => asked('All-purpose flour', uses(...kinds));
  assert.deepEqual(flour('whole wheat'), { name: 'Whole wheat flour', says: null });
  assert.deepEqual(flour('whole wheat', 'whole wheat'), { name: 'Whole wheat flour', says: null });
  // One of them needs it as its name says, so that's the bag to buy.
  assert.deepEqual(flour(null, 'whole wheat'), { name: 'All-purpose flour', says: null });
  assert.deepEqual(flour('whole wheat', null), { name: 'All-purpose flour', says: null });
  assert.deepEqual(flour(null), { name: 'All-purpose flour', says: null });
  // These names leave the kind open: there's a whole wheat penne and a whole wheat egg noodle.
  for (const name of ['Penne pasta', 'Egg noodles', 'Flour tortillas']) assert.deepEqual(asked(name, uses('whole wheat')), { name, says: 'whole wheat' });
});

// Without the stew, the list would say whole wheat flour, which is the wrong bag for it.
test('a dinner that asks for no kind counts among a food\'s uses, so its own flour stays on the list', () => {
  const recipes = [
    { title: 'Oodles of Noodles', ingredients: [{ ingredientId: 'garlic' }, { ingredientId: 'flour', says: 'whole wheat' }] },
    { title: 'Witches Brew Spud Stew', ingredients: [{ ingredientId: 'flour' }] },
    { title: 'Lentil Soup', ingredients: [{ ingredientId: 'garlic' }] },
  ];
  assert.deepEqual(usesOf('flour', recipes), [{ title: 'Oodles of Noodles', kind: 'whole wheat' }, { title: 'Witches Brew Spud Stew', kind: null }]);
  assert.deepEqual(asked('All-purpose flour', usesOf('flour', recipes)), { name: 'All-purpose flour', says: null });
});
