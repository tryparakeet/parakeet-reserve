// Request builders and fixtures for driving beacon.mjs's createHandler() directly (no server): POST /beacon with the
// key header, GET /admin/app with the admin key, install ids, batches and notes.

import { createHash } from 'node:crypto';
import { createHandler, rowsOf } from '../../netlify/functions/beacon.mjs';
import { createMemoryBlobs } from './memory-blobs.mjs';
import { clock, ORIGIN, ADMIN_KEY, T0 } from './http.mjs';

export { ADMIN_KEY, T0 };
export const BEACON_KEY = 'testbeaconkey0123456789abcdefghi';

// A lowercase UUID made from a label, the same every run: the shape of expo-crypto's randomUUID().
export function installId(label) {
  const h = createHash('sha256').update(label).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function note(name, props, at) {
  return { name, at, props };
}

// A batch as the app sends it; without a `phone` it is one from before SITE-20, an iPhone's, and without an `appstore` one
// from before SITE-30, an Android phone's, or one whose phone didn't say.
export function batch(install, events, { build = 'release', version = '1.0.0', phone, appstore } = {}) {
  return { install, build, version, ...(phone === undefined ? {} : { phone }), ...(appstore === undefined ? {} : { appstore }), events };
}

// A handler wired to a memory store, an env with both keys, a frozen clock and a logger that keeps its lines.
// `env` adds to or replaces the keys (an undefined value removes one); `create` is another receiver's createHandler.
export function createBeaconTest({ t0 = T0, env = {}, blobs = createMemoryBlobs(), create = createHandler } = {}) {
  const c = clock(t0);
  const logs = [];
  const logger = {
    log: (...args) => logs.push(['log', args.map(String).join(' ')]),
    error: (...args) => logs.push(['error', args.map(String).join(' ')])
  };
  const fullEnv = { BEACON_KEY, ADMIN_KEY, ...env };
  for (const k of Object.keys(fullEnv)) if (fullEnv[k] === undefined) delete fullEnv[k];
  const handler = create({ getStore: blobs.getStore, env: fullEnv, now: c.now, logger });
  return { handler, blobs, clock: c, logs, env: fullEnv };
}

// POST /beacon. `key: null` sends no x-beacon-key header; `raw` sends the body text as given; `context` is what Netlify
// passes beside the request (netlifyContext() below), and without it the handler has no waitUntil.
export function send(handler, body, { key = BEACON_KEY, headers = {}, raw, method = 'POST', path = '/beacon', context } = {}) {
  const h = new Headers({ 'content-type': 'application/json', ...headers });
  if (key !== null && key !== undefined) h.set('x-beacon-key', key);
  const init = { method, headers: h };
  if (method !== 'GET' && method !== 'HEAD') init.body = raw !== undefined ? raw : JSON.stringify(body);
  return handler(new Request(ORIGIN + path, init), context);
}

// Netlify's context as far as the handler may use it: waitUntil(), whose promises are kept in `waiting`. Reading
// anything else of it (the visitor's address, their place) throws.
export function netlifyContext() {
  const waiting = [];
  const context = new Proxy({ waitUntil: (p) => { waiting.push(p); } }, {
    get(target, key) {
      if (key !== 'waitUntil') throw new Error(`the handler read context.${String(key)}`);
      return target[key];
    }
  });
  return { context, waiting };
}

// The notes stored in app-events, each as one row, whether stored in a batch or on its own (before SITE-18).
export function noteRows(blobs) {
  return blobs.rows('app-events').flatMap(rowsOf);
}

// What app-events keeps of what wasn't taken (SITE-30): the values beside the batches whose key ends in -lost.
export function lostValues(blobs) {
  return Object.entries(blobs.dump('app-events')).filter(([key]) => key.endsWith('-lost')).map(([, value]) => value);
}

// Stores notes the way they were stored before SITE-18: each a blob of its own, key day/hour/<ms>-<16 hex>-<name>, with
// no phone and no appstore.
let storedOld = 0;
export async function storeOld(blobs, value) {
  const store = blobs.getStore({ name: 'app-events' });
  const received = value.received;
  for (const { phone, appstore, ...row } of rowsOf(value)) {
    const hex = (storedOld++).toString(16).padStart(16, '0');
    await store.setJSON(`${received.slice(0, 10)}/${received.slice(11, 13)}/${Date.parse(received)}-${hex}-${row.name}`, row);
  }
}

// The store with its batches turned into rows stored the old way: all of them, or those `which(n)` picks.
export async function asOld(blobs, which = () => true) {
  const events = blobs.stores.get('app-events');
  let n = 0;
  for (const [key, text] of [...events].filter(([k]) => k.endsWith('-batch'))) {
    if (!which(n++)) continue;
    events.delete(key);
    await storeOld(blobs, JSON.parse(text));
  }
}

// GET /admin/app?key=... ; `key: null` sends no key.
export function readApp(handler, { key = ADMIN_KEY, path = '/admin/app', method = 'GET' } = {}) {
  const url = new URL(ORIGIN + path);
  if (key !== null && key !== undefined) url.searchParams.set('key', key);
  return handler(new Request(url, { method }));
}

// The read as parsed JSON; throws with the body when the status is not 200.
export async function readJson(handler, opts) {
  const res = await readApp(handler, opts);
  const text = await res.text();
  if (res.status !== 200) throw new Error(`read ${res.status}: ${text}`);
  return JSON.parse(text);
}

// Sends one batch and asserts the 204.
export async function sendOk(handler, body) {
  const res = await send(handler, body);
  if (res.status !== 204) throw new Error(`send ${res.status}: ${await res.text()}`);
  return res;
}
