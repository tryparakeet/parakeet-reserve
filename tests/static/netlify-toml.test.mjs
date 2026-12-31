// netlify.toml, by regex over the file: the publish and functions dirs, Node 22, esbuild, the one forced
// function rewrite (/admin/app/delete; the other functions have their addresses in their own files), each page's address to
// its file, the /go, /from and /allergies rules exactly, what stops a deploy of the live site, a CSP whose every directive is 'self' or 'none' with connect-src 'self', a
// Referrer-Policy that is not no-referrer, nosniff, DENY and HSTS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { ALLERGIES_LOCATION, FROM_LOCATION, REWRITTEN, uncommented } from '../helpers/harness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const toml = readFileSync(join(ROOT, 'netlify.toml'), 'utf8');

// [[redirects]] and [[headers]] blocks as { key: value } maps, in file order.
function blocks(name) {
  const out = [];
  let current = null;
  for (const raw of toml.split(/\r?\n/)) {
    const line = uncommented(raw);
    if (!line) continue;
    if (line === `[[${name}]]`) { current = {}; out.push(current); continue; }
    if (/^\[\[/.test(line)) { current = null; continue; }
    if (/^\[/.test(line)) continue; // [headers.values] and the like: keys keep flowing into the block
    if (!current) continue;
    const m = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (/^".*"$/.test(v)) v = v.slice(1, -1).replace(/\\"/g, '"');
    current[m[1]] = v;
  }
  return out;
}

const redirects = blocks('redirects');
const headers = blocks('headers');

test('build: publish public, functions netlify/functions, Node 22, esbuild, devDependencies skipped', () => {
  assert.match(toml, /^\s*publish\s*=\s*"public"\s*$/m);
  assert.match(toml, /^\s*functions\s*=\s*"netlify\/functions"\s*$/m);
  assert.match(toml, /^\s*NODE_VERSION\s*=\s*"22"\s*$/m);
  assert.match(toml, /^\s*node_bundler\s*=\s*"esbuild"\s*$/m);
  assert.match(toml, /^\s*NPM_FLAGS\s*=\s*"--omit=dev"\s*$/m);
});

test('one function rewrite, forced and first: the delete page\'s; the other functions\' addresses, limits and schedules are in their own files (SITE-22 §7)', () => {
  assert.deepEqual(redirects.filter((r) => /functions/.test(r.to)), [{ from: '/admin/app/delete', to: '/.netlify/functions/beacon-delete', status: '200', force: 'true' }]);
  assert.equal(redirects[0].from, '/admin/app/delete');
  for (const from of ['/beacon', '/api/*', '/api/event', '/admin', '/admin/app']) assert.ok(!redirects.some((r) => r.from === from), `no rule for ${from}: it would stand before the function's own address`);
  assert.doesNotMatch(toml, /schedule|rate_limit/);
});

test('each page but the home rewrites from its address to its html file with status 200, unforced', () => {
  const pages = readdirSync(join(ROOT, 'public'), { recursive: true }).map((f) => `/${f.replaceAll('\\', '/')}`).filter((f) => f.endsWith('.html') && f !== '/index.html');
  assert.deepEqual(redirects.filter((r) => r.status === '200' && !/functions/.test(r.to)), REWRITTEN.map((from) => ({ from, to: `${from}.html`, status: '200' })));
  assert.deepEqual([...REWRITTEN].map((from) => `${from}.html`).sort(), pages.sort(), 'every page has its rule, and every rule its page');
});

test('the /go rule exactly: 302, forced, to the typed tags', () => {
  const go = redirects.filter((r) => r.from === '/go');
  assert.equal(go.length, 1, 'one /go rule');
  assert.deepEqual(go[0], {
    from: '/go',
    to: '/?utm_source=typed&utm_medium=organic&utm_campaign=gate0&utm_content=endcard',
    status: '302',
    force: 'true'
  });
  // and literally, as four lines in this order
  assert.match(toml, /\[\[redirects\]\]\s*\n\s*from = "\/go"\s*\n\s*to = "\/\?utm_source=typed&utm_medium=organic&utm_campaign=gate0&utm_content=endcard"\s*\n\s*status = 302\s*\n\s*force = true\s*(\n|$)/);
  assert.ok(redirects.indexOf(go[0]) > 0, 'after the function rule');
});

// SITE-24 §6: what people share from the app ends with this address, so what it opens can change with no new version of the app.
test('the /from rule exactly: 302, forced, to the home with the app\'s own tags', () => {
  assert.deepEqual(redirects.filter((r) => r.from === '/from'), [{
    from: '/from',
    to: '/?utm_source=share&utm_medium=app&utm_campaign=sent',
    status: '302',
    force: 'true'
  }]);
  assert.equal(FROM_LOCATION, '/?utm_source=share&utm_medium=app&utm_campaign=sent', 'and the tests\' server sends the same');
  assert.match(toml, /\[\[redirects\]\]\s*\n\s*from = "\/from"\s*\n\s*to = "\/\?utm_source=share&utm_medium=app&utm_campaign=sent"\s*\n\s*status = 302\s*\n\s*force = true\s*(\n|$)/);
});

// SITE-31: what says which card opens stands after the # alone, which no server is sent. A tag here would count these visits apart.
test('the /allergies rule exactly: 302, forced, to the home at its card on food allergies, with no tag', () => {
  assert.deepEqual(redirects.filter((r) => /allerg/i.test(r.from + r.to)), [{
    from: '/allergies',
    to: '/#food-allergies-open',
    status: '302',
    force: 'true'
  }]);
  assert.equal(ALLERGIES_LOCATION, '/#food-allergies-open', 'and the tests\' server sends the same');
  assert.match(toml, /\[\[redirects\]\]\s*\n\s*from = "\/allergies"\s*\n\s*to = "\/#food-allergies-open"\s*\n\s*status = 302\s*\n\s*force = true\s*(\n|$)/);
});

test('the live site alone runs a command before a deploy, the one that stops it while a page holds a stand-in (SITE-31)', () => {
  assert.match(toml, /\n\[context\.production\]\n {2}command = "node scripts\/no-stand-ins\.mjs"\n/);
  assert.equal(toml.match(/^\s*command\s*=/gm).length, 1, 'no other command');
  assert.equal(toml.match(/^\s*\[context\b/gm).length, 1, 'no other context, so a preview is made as before');
});

test('the CSP on /*: every directive is self or none, connect-src is self, nothing third-party', () => {
  const all = headers.find((h) => h.for === '/*');
  assert.ok(all, 'a /* header block');
  const csp = all['Content-Security-Policy'];
  assert.ok(csp, 'Content-Security-Policy present');
  const directives = csp.split(';').map((d) => d.trim()).filter(Boolean);
  assert.ok(directives.length >= 8, `enough directives: ${directives.length}`);
  const names = new Set();
  for (const d of directives) {
    const [name, ...tokens] = d.split(/\s+/);
    names.add(name);
    assert.ok(tokens.length >= 1, `${name} has a value`);
    for (const t of tokens) assert.ok(t === "'self'" || t === "'none'", `${name}: token ${t} is 'self' or 'none'`);
  }
  for (const n of ['default-src', 'script-src', 'style-src', 'img-src', 'media-src', 'connect-src', 'font-src', 'form-action', 'base-uri', 'frame-ancestors', 'object-src']) assert.ok(names.has(n), `${n} present`);
  assert.match(csp, /(^|;)\s*connect-src 'self'\s*(;|$)/);
  assert.match(csp, /(^|;)\s*script-src 'self'\s*(;|$)/);
  assert.match(csp, /(^|;)\s*frame-ancestors 'none'\s*(;|$)/);
  assert.match(csp, /(^|;)\s*object-src 'none'\s*(;|$)/);
  assert.doesNotMatch(csp, /https?:|unsafe|data:|blob:|\*/);
});

test('the other security headers: Referrer-Policy not no-referrer, nosniff, DENY, HSTS', () => {
  const all = headers.find((h) => h.for === '/*');
  const referrer = all['Referrer-Policy'];
  assert.ok(referrer, 'Referrer-Policy present');
  assert.notEqual(referrer, 'no-referrer', 'no-referrer would send Origin: null on beacons and 403 every event');
  assert.equal(all['X-Content-Type-Options'], 'nosniff');
  assert.equal(all['X-Frame-Options'], 'DENY');
  assert.match(all['Strict-Transport-Security'] || '', /max-age=\d+/);
  assert.ok(all['Permissions-Policy'], 'Permissions-Policy present');
});

test('cache rules for /assets/*, /media/*, /favicon.ico and /favicon.svg', () => {
  for (const path of ['/assets/*', '/media/*']) {
    const h = headers.find((x) => x.for === path);
    assert.ok(h, `${path} block`);
    assert.equal(h['Cache-Control'], 'public, max-age=31536000, immutable');
  }
  for (const path of ['/favicon.ico', '/favicon.svg']) {
    const h = headers.find((x) => x.for === path);
    assert.ok(h, `${path} block`);
    assert.match(h['Cache-Control'], /max-age=\d+/);
  }
});
