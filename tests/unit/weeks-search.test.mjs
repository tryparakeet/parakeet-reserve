// The free weeks' two searches (scripts/weeks-search.mjs). fewestFoods against the slow way that can't be wrong: every set of
// dinners, one by one, in small made-up pools, the same ones on every run. freshFirst on foods whose best order is plain. And
// ordersOf, which Lent's dates take the first good order from.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fewestFoods, freshFirst, ordersOf } from '../../scripts/weeks-search.mjs';

/** Numbers from 0 to 1 that look random and are the same every time. */
function numbers(seed) {
  let n = seed;
  return () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
}

function everySet(dinners, size) {
  if (size === 0) return [[]];
  return dinners.flatMap((dinner, i) => everySet(dinners.slice(i + 1), size - 1).map((rest) => [dinner, ...rest]));
}

const keeps = (set) => {
  const most = new Map(set.flatMap((dinner) => dinner.limits));
  return [...most].every(([name, limit]) => set.filter((dinner) => dinner.limits.some(([own]) => own === name)).length <= limit);
};
const foodsIn = (set) => new Set(set.flatMap((dinner) => dinner.foods)).size;
const names = (sets) => sets.map((set) => set.map((dinner) => dinner.id).sort().join(' ')).sort();

test('finds every set with the fewest foods, and no other, as going through all the sets does', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    const next = numbers(seed);
    const pick = (n) => Math.floor(next() * n);
    // 40 foods at times, so a dinner's foods take more than one 32-bit word.
    const kinds = seed % 2 === 0 ? 9 : 40;
    const dinners = Array.from({ length: 11 }, (_, i) => ({
      id: `dinner ${String.fromCharCode(97 + i)}`,
      foods: [...new Set(Array.from({ length: 2 + pick(5) }, () => `food ${pick(kinds)}`))],
      limits: [[`dish ${pick(8)}`, 1], [`base ${pick(4)}`, 2]],
    }));
    const size = 3 + (seed % 3);
    const allowed = everySet(dinners, size).filter(keeps);
    const fewest = allowed.length > 0 ? Math.min(...allowed.map(foodsIn)) : null;
    const found = fewestFoods(dinners, size);
    assert.equal(found.foods, fewest, `seed ${seed}: the number`);
    assert.deepEqual(names(found.sets), names(allowed.filter((set) => foodsIn(set) === fewest)), `seed ${seed}: the sets`);
  }
});

test('no set at all when the limits leave too few dinners', () => {
  const rice = (id) => ({ id, foods: ['rice', id], limits: [['base rice', 2]] });
  assert.deepEqual(fewestFoods([rice('a'), rice('b'), rice('c')], 3), { foods: null, sets: [] });
  assert.equal(fewestFoods([rice('a'), rice('b'), rice('c')], 2).foods, 3);
});

/** A food that keeps `keeps` days from the day you shop, in the dinners at these places. */
const food = (keeps, dinners, isMeat = false) => ({ isMeat, isOpened: false, daysLate: (days) => Math.max(0, ...dinners.map((i) => days[i] - keeps)) });
/** A pack that keeps a day once it's opened, for two dinners. */
const opened = (one, two) => ({ isMeat: false, isOpened: true, daysLate: (days) => (Math.abs(days[one] - days[two]) > 1 ? 1 : 0) });

test('the order: what spoils is cooked in time where it can be, and the list\'s own order stays where it makes no difference', () => {
  assert.deepEqual(freshFirst(4, []), [0, 1, 2, 3]);
  assert.deepEqual(freshFirst(4, [food(0, [2])]), [2, 0, 1, 3]);
  // Greens for two dinners, fish for a third: all three in time, in the one order there is.
  assert.deepEqual(freshFirst(4, [food(2, [1, 3]), food(0, [2], true)]), [2, 1, 3, 0]);
});

test('the order: meat and fish before the rest when not all can be cooked in time, then the fewest days late, then opened packs', () => {
  // Three foods for the first day: the fish has it, whatever the others would save.
  assert.deepEqual(freshFirst(3, [food(0, [0]), food(0, [0]), food(0, [1], true)]), [1, 0, 2]);
  // After the fish, two foods a day late and a third one a day late, not the two of them two days.
  assert.deepEqual(freshFirst(3, [food(0, [0], true), food(1, [1]), food(0, [2]), food(0, [2])]), [0, 2, 1]);
  // One food for two dinners is late whatever is done, so they come as near its time as they can.
  assert.deepEqual(freshFirst(4, [food(0, [2, 3])]), [2, 3, 0, 1]);
  // After the fish, greens in time and a carton open too long, not the other way around.
  assert.deepEqual(freshFirst(3, [food(0, [0], true), opened(0, 1), food(1, [2])]), [0, 2, 1]);
});

test('every order of a list once, going by the list\'s own', () => {
  assert.deepEqual([...ordersOf(['a', 'b', 'c'])].map((order) => order.join('')), ['abc', 'acb', 'bac', 'bca', 'cab', 'cba']);
});
