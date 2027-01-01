// A memory store whose reads of one of its stores take a moment each, and what was under way at once at most: `rows`, the
// values being read, and `hours`, the hours they are of (the first two parts of a key). For the tests of how many hours a
// read sums side by side.

export function countAtOnce(memory, name) {
  const under = new Map(); // hour -> how many of its values are being read
  const most = { rows: 0, hours: 0 };
  const getStore = (options) => {
    const store = memory.getStore(options);
    if (options.name !== name) return store;
    return { ...store, get: async (key, how) => {
      const hour = key.split('/', 2).join('/');
      under.set(hour, (under.get(hour) || 0) + 1);
      most.rows = Math.max(most.rows, [...under.values()].reduce((a, b) => a + b));
      most.hours = Math.max(most.hours, under.size);
      await new Promise((r) => setTimeout(r, 1));
      if (under.get(hour) === 1) under.delete(hour); else under.set(hour, under.get(hour) - 1);
      return store.get(key, how);
    } };
  };
  return { getStore, most };
}
