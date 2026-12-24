// The delete page's handler (beacon-delete.mjs) for the unit tests: opening it, pressing its buttons, reading its words.

import assert from 'node:assert/strict';
import { createHandler } from '../../netlify/functions/beacon-delete.mjs';
import { ORIGIN, ADMIN_KEY } from './http.mjs';

// The page's handler over a test's stores and clock, or over `getStore` and `now`; its log lines are in `logs`.
export function deleter(t, { getStore = t.blobs.getStore, now = t.clock.now, env = t.env } = {}) {
  const logs = [];
  const keep = (...args) => logs.push(args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' '));
  const strong = (opts) => { assert.equal(opts.consistency, 'strong'); return getStore(opts); };
  return { handler: createHandler({ getStore: strong, env, now, logger: { log: keep, error: keep } }), logs };
}

export function address({ key = ADMIN_KEY, ...more } = {}) {
  const url = new URL(`${ORIGIN}/admin/app/delete`);
  if (key !== null) url.searchParams.set('key', key);
  for (const [k, v] of Object.entries(more)) url.searchParams.set(k, v);
  return url;
}

export const open = (d, params) => d.handler(new Request(address(params)));
export const post = (d, fields, params) => d.handler(new Request(address(params), { method: 'POST', body: new URLSearchParams(fields) }));

// A page as { status, html, words, fields, button }: its sentences, and what pressing its button sends.
export async function parse(res) {
  const html = await res.text();
  const plain = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  const fields = Object.fromEntries([...html.matchAll(/<input[^>]* name="([^"]+)"[^>]* value="([^"]*)"/g)].map((m) => [m[1], plain(m[2])]));
  const button = /<button class="btn" name="do" value="(\w+)">(\w+)<\/button>/.exec(html);
  if (button) fields.do = button[1];
  return { status: res.status, html, words: [...html.matchAll(/<p>([^<]*)<\/p>/g)].map((m) => plain(m[1])), fields, button: button && button[2] };
}

export const find = async (d, id) => parse(await post(d, { id, do: 'find' }));
export const press = async (d, page) => parse(await post(d, page.fields));
export const erase = async (d, id) => parse(await post(d, { id, do: 'delete' }));

export const AGAIN = (button) => `Not finished yet. Press ${button} again.`;
