// The two exact searches behind the free weeks. fewestFoods: of all the sets of `size` dinners that keep the limits, the ones
// that need the fewest different foods between them. It isn't a guess that gets better with time: a set is left out only when
// it's sure to need more foods than one already found. freshFirst: of all the orders to cook a week in, the one whose fresh
// food waits the least.

const bitsIn = (n) => {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

/**
 * `dinners` are `{ id, foods, limits }`: the ids of the foods it needs, and what it counts toward, each a name and how many
 * dinners of a set may share it at most (`[['base rice', 2]]`). Returns `{ foods, sets }`: the fewest foods, and every set
 * that needs no more, each a list of dinners. No set at all is `{ foods: null, sets: [] }`.
 */
export function fewestFoods(dinners, size) {
  const place = new Map([...new Set(dinners.flatMap((d) => d.foods))].map((id, i) => [id, i]));
  const words = Math.ceil(place.size / 32);
  const pool = dinners
    .map((dinner) => {
      const bits = new Int32Array(words);
      for (const id of dinner.foods) bits[place.get(id) >> 5] |= 1 << (place.get(id) & 31);
      return { dinner, bits, limits: new Map(dinner.limits) };
    })
    .sort((a, b) => a.dinner.foods.length - b.dinner.foods.length || (a.dinner.id < b.dinner.id ? -1 : 1));

  let foods = Infinity;
  let sets = [];

  const newIn = (have, bits) => {
    let n = 0;
    for (let w = 0; w < words; w += 1) n += bitsIn(bits[w] & ~have[w]);
    return n;
  };

  // `chosen` needs `count` foods, the ones in `have`; `rest` are the dinners that may still join it.
  const add = (chosen, have, count, rest) => {
    const left = size - chosen.length;
    if (left === 0) {
      if (count < foods) [foods, sets] = [count, []];
      sets.push(chosen);
      return;
    }
    if (rest.length < left) return;
    const byCost = rest.map((d) => [newIn(have, d.bits), d]).sort((a, b) => a[0] - b[0]);
    // Of the `left` dinners still to come, one costs at least what the `left`-th cheapest does now.
    if (count + byCost[left - 1][0] > foods) return;
    byCost.forEach(([cost, d], i) => {
      if (count + cost > foods) return;
      const next = [...chosen, d];
      const full = [...d.limits].filter(([name, most]) => next.filter((x) => x.limits.has(name)).length >= most).map(([name]) => name);
      // Only the ones after it, so each set is met once.
      const after = byCost.slice(i + 1).map(([, x]) => x).filter((x) => !full.some((name) => x.limits.has(name)));
      add(next, have.map((word, w) => word | d.bits[w]), count + cost, after);
    });
  };
  add([], new Int32Array(words), 0, pool);

  return { foods: sets.length > 0 ? foods : null, sets: sets.map((set) => set.map((d) => d.dinner)) };
}

/** Every order of a list, going by its own: 1 2 3, then 1 3 2, 2 1 3, 2 3 1, 3 1 2 and 3 2 1. */
export function* ordersOf(list) {
  if (list.length === 0) yield [];
  for (const [i, first] of list.entries()) for (const rest of ordersOf(list.toSpliced(i, 1))) yield [first, ...rest];
}

/**
 * The order to cook `size` dinners in, each by its place in a list, the first on the day you shop: the fewest meats and fish
 * kept past their time, then the fewest days the fresh food is, then the fewest opened packs, which a freezer keeps longer.
 * Of orders as good, the first by the list's own. `foods` are `{ isMeat, isOpened, daysLate }`: `daysLate(days)` is how many
 * days past its time the food is kept, 0 for none, when dinner `i` is cooked on day `days[i]`, day 0 being the day you shop.
 */
export function freshFirst(size, foods) {
  let best = null;
  for (const order of ordersOf([...Array(size).keys()])) {
    const days = order.map((_, i) => order.indexOf(i));
    const late = foods.map((food) => ({ ...food, by: food.daysLate(days) })).filter(({ by }) => by > 0);
    const fresh = late.filter(({ isOpened }) => !isOpened);
    const score = [late.filter(({ isMeat }) => isMeat).length, fresh.reduce((sum, { by }) => sum + by, 0), late.length - fresh.length];
    const differs = best ? score.findIndex((n, i) => n !== best.score[i]) : 0;
    if (!best || (differs >= 0 && score[differs] < best.score[differs])) best = { score, order };
  }
  return best.order;
}
