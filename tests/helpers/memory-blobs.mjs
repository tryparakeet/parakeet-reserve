// An in-memory stand-in for @netlify/blobs with the slice of its API the function uses:
// getStore({ name }) -> { get(key, { type: 'json' }), setJSON(key, value), list({ prefix, directories }) }.
// Values are kept as JSON text, so everything round-trips through JSON exactly as it does on Netlify
// (null-prototype objects come back as plain objects, undefined fields disappear).
//
// list({ directories: true }) returns directory entries as prefix + segment, the form in the @netlify/blobs
// README ("cats" for "cats/garfield.jpg"); dirSlash: true appends a slash ("cats/") because the function's
// listDirs tolerates both and the live form is confirmed only by the first smoke row.
//
// failing: keys whose get() always throws; failOnce: keys whose first get() throws, then succeeds (the
// function retries once). breaks: when set, a function of each call ({ store, op, key } or { store, op, prefix }): a call
// it says true to throws, and nothing is stored or deleted; one it says 'after' to is done, and throws all the same. log
// records every call: { store, op, key } for get/setJSON/delete, { store, op, prefix, directories } for list. copy() is
// another set of stores with the same in it. emptyDirs lists a folder even when everything in it was deleted, as
// @netlify/blobs' own local server does.

export function createMemoryBlobs({ dirSlash = false, emptyDirs = false } = {}) {
  const stores = new Map();
  const deleted = new Map(); // emptyDirs: each store's keys that were deleted
  const failing = new Set();
  const failOnce = new Set();
  const log = [];

  function bucket(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  }

  // Notes the call and does it, or fails it as the test's `breaks` says.
  function call(entry, fn) {
    log.push(entry);
    const how = blobs.breaks && blobs.breaks(entry);
    const failed = () => new Error(`memory-blobs: ${entry.op} of ${entry.store}/${entry.key ?? entry.prefix} failed`);
    if (how && how !== 'after') throw failed();
    const out = fn();
    if (how) throw failed();
    return out;
  }

  function shouldFail(name, key) {
    if (failing.has(key) || failing.has(`${name}:${key}`)) return true;
    for (const k of [key, `${name}:${key}`]) {
      if (failOnce.has(k)) { failOnce.delete(k); return true; }
    }
    return false;
  }

  function getStore(opts) {
    const name = typeof opts === 'string' ? opts : opts && opts.name;
    if (!name) throw new Error('memory-blobs: getStore needs a name');
    const data = bucket(name);
    return {
      async get(key, options = {}) {
        return call({ store: name, op: 'get', key }, () => {
          if (shouldFail(name, key)) throw new Error(`memory-blobs: read of ${name}/${key} failed`);
          if (!data.has(key)) return null;
          const text = data.get(key);
          return options.type === 'json' ? JSON.parse(text) : text;
        });
      },
      async setJSON(key, value) { return call({ store: name, op: 'setJSON', key }, () => { data.set(key, JSON.stringify(value)); }); },
      async set(key, value) { return call({ store: name, op: 'set', key }, () => { data.set(key, String(value)); }); },
      async delete(key) {
        return call({ store: name, op: 'delete', key }, () => {
          if (emptyDirs && data.has(key)) deleted.set(name, (deleted.get(name) || new Set()).add(key));
          data.delete(key);
        });
      },
      async list({ prefix = '', directories = false } = {}) {
        return call({ store: name, op: 'list', prefix, directories }, () => {
          const found = [];
          const dirs = new Set();
          for (const key of [...data.keys(), ...(directories && deleted.get(name) || [])].sort()) {
            if (!key.startsWith(prefix)) continue;
            const rest = key.slice(prefix.length);
            const slash = rest.indexOf('/');
            if (directories && slash !== -1) dirs.add(prefix + rest.slice(0, slash) + (dirSlash ? '/' : ''));
            else if (data.has(key)) found.push({ key, etag: `"${key.length}"` });
          }
          return { blobs: found, directories: [...dirs].sort() };
        });
      }
    };
  }

  function dump(name) {
    const out = {};
    for (const [key, text] of [...bucket(name)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) out[key] = JSON.parse(text);
    return out;
  }

  function rows(name) {
    return Object.values(dump(name));
  }

  function copy() {
    const other = createMemoryBlobs({ dirSlash, emptyDirs });
    for (const [name, data] of stores) other.stores.set(name, new Map(data));
    for (const [name, keys] of deleted) other.deleted.set(name, new Set(keys));
    return other;
  }

  const blobs = { getStore, stores, deleted, failing, failOnce, breaks: null, log, dump, rows, copy };
  return blobs;
}
