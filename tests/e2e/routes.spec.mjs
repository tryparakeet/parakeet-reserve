// The site's routes as the harness reproduces the toml: /go and /from (302 with the exact Location, and the landing
// counted under its own source), /allergies (302, and the landing is a plain visit to the home), /privacy, /terms, /support, /about, the free weeks, /robots.txt, /sitemap.xml, the CSP
// header on the pages, traversal rejected, 404.

import { readFileSync } from 'node:fs';
import { test, expect, TYPED_LOCATION, waitForRows } from './fixtures.mjs';
import { parseHeaderRules, ALLERGIES_LOCATION, FROM_LOCATION, REWRITTEN, TOML_PATH } from '../helpers/harness.mjs';

const CSP = parseHeaderRules(readFileSync(TOML_PATH, 'utf8')).find((r) => r.for === '/*').values['Content-Security-Policy'];

test('/go is a 302 to the typed tags, exactly, with and without a query or a trailing slash', async ({ request }) => {
  for (const path of ['/go', '/go?x=1', '/go/']) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(302);
    expect(res.headers().location, path).toBe(TYPED_LOCATION);
  }
});

test('page.goto(/go) lands with the typed tags and is counted under sources.typed.content.endcard', async ({ page, harness }) => {
  await page.goto('/go');
  expect(new URL(page.url()).search).toBe(TYPED_LOCATION.slice(1));
  const [pv] = await waitForRows(harness.blobs, { event: 'pageview' });
  expect(pv.utm_source).toBe('typed');
  expect(pv.utm_medium).toBe('organic');
  expect(pv.utm_campaign).toBe('gate0');
  expect(pv.utm_content).toBe('endcard');
  expect(pv.flag).toBe('gate');
  const out = await harness.admin();
  expect(out.total.sources.typed.uniques).toBe(1);
  expect(out.total.sources.typed.content.endcard.uniques).toBe(1);
  expect(out.total.sources.tiktok).toBeUndefined();
  expect(out.total.blended.uniques).toBe(1);
});

// SITE-24 §6: what's shared from the app ends with this address, whichever phone opens it.
test('/from is a 302 to the home with the app\'s own tags, exactly, and the visit is counted under sources.share', async ({ page, request, harness }) => {
  for (const path of ['/from', '/from?x=1', '/from/']) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(302);
    expect(res.headers().location, path).toBe('/?utm_source=share&utm_medium=app&utm_campaign=sent');
    expect(res.headers().location, path).toBe(FROM_LOCATION);
  }
  await page.goto('/from');
  await expect(page.locator('h1')).toHaveText('What’s for dinner this week?');
  const [pv] = await waitForRows(harness.blobs, { event: 'pageview' });
  expect([pv.utm_source, pv.utm_medium, pv.utm_campaign]).toEqual(['share', 'app', 'sent']);
});

// SITE-31: nobody notes who comes this way. What more-questions.spec.mjs holds is where it lands and that its rows are a plain visit's.
test('/allergies is a 302 to the home at its card on food allergies, exactly, and the visit is counted as any visit with no tag', async ({ page, request, harness }) => {
  expect(ALLERGIES_LOCATION).toBe('/#food-allergies-open');
  for (const [path, location] of [['/allergies', ALLERGIES_LOCATION], ['/allergies/', ALLERGIES_LOCATION], ['/allergies?x=1', '/?x=1#food-allergies-open']]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(302);
    expect(res.headers().location, path).toBe(location);
  }
  await page.goto('/allergies');
  expect(new URL(page.url()).search, 'no tag').toBe('');
  const [pv] = await waitForRows(harness.blobs, { event: 'pageview' });
  expect([pv.page, pv.utm_source, pv.utm_medium, pv.utm_campaign, pv.utm_content, pv.flag]).toEqual(['/', '', '', '', '', 'no_utm']);
  const out = await harness.admin();
  expect([out.total.no_tag.pageviews, out.total.sources]).toEqual([1, {}]);
  expect(JSON.stringify(out), 'the counts page knows nothing of it').not.toMatch(/allerg/i);
});

test('/about and each free week serve their pages, with or without a slash at the end, and /weeks/anything-else doesn\'t', async ({ request }) => {
  expect(REWRITTEN.filter((path) => path.startsWith('/weeks'))).toHaveLength(7);
  for (const path of ['/about', ...REWRITTEN.filter((p) => p.startsWith('/weeks'))]) {
    for (const address of [path, `${path}/`]) {
      const res = await request.get(address);
      expect(res.status(), address).toBe(200);
      expect(res.headers()['content-type'], address).toContain('text/html');
      expect(await res.text(), address).toContain(`<link rel="canonical" href="https://tryparakeet.app${path}">`);
    }
  }
  expect((await request.get('/weeks/nope')).status()).toBe(404);
});

test('/privacy, /terms and /support serve their pages; /robots.txt keeps the crawlers off /admin and /api/ and names the sitemap; /sitemap.xml serves', async ({ request }) => {
  const privacy = await request.get('/privacy');
  expect(privacy.status()).toBe(200);
  expect(privacy.headers()['content-type']).toContain('text/html');
  const privacyText = await privacy.text();
  expect(privacyText).toContain('<title>Privacy');
  expect(privacyText).toContain('pk_v');
  expect(privacyText).toContain('support.parakeet@gmail.com');

  const terms = await request.get('/terms');
  expect(terms.status()).toBe(200);
  expect(terms.headers()['content-type']).toContain('text/html');
  const termsText = await terms.text();
  expect(termsText).toContain('<title>Terms');
  expect(termsText).toContain('App Store is a service mark of Apple Inc.');

  const support = await request.get('/support');
  expect(support.status()).toBe(200);
  expect(support.headers()['content-type']).toContain('text/html');
  const supportText = await support.text();
  expect(supportText).toContain('<title>Support');
  expect(supportText).toContain('support.parakeet@gmail.com');
  expect(supportText).toContain('How do I cancel?');

  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(robots.headers()['content-type']).toContain('text/plain');
  expect((await robots.text()).trim().split(/\r?\n/)).toEqual(['User-agent: *', 'Disallow: /admin', 'Disallow: /api/', 'Sitemap: https://tryparakeet.app/sitemap.xml']);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type']).toContain('xml');
  expect(await sitemap.text()).toContain('<loc>https://tryparakeet.app/</loc>');
});

test('the CSP header is on every page, is the toml\'s, and connect-src is self', async ({ request }) => {
  expect(CSP).toBeTruthy();
  for (const path of ['/', ...REWRITTEN]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    const h = res.headers();
    expect(h['content-security-policy'], path).toBe(CSP);
    expect(h['content-security-policy']).toContain("connect-src 'self'");
    expect(h['x-content-type-options'], path).toBe('nosniff');
    expect(h['x-frame-options'], path).toBe('DENY');
    expect(h['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(h['strict-transport-security'], path).toContain('max-age=');
  }
  // never on the function or the redirect
  const fn = await request.get('/admin?key=x');
  expect(fn.headers()['content-security-policy']).toBeUndefined();
  const go = await request.get('/go', { maxRedirects: 0 });
  expect(go.headers()['content-security-policy']).toBeUndefined();
});

test('traversal is rejected after decoding, unknown paths are 404, static assets carry the immutable cache rule', async ({ request }) => {
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/media/..%2f..%2fpackage.json', '/assets/../../netlify.toml']) {
    const res = await request.get(path);
    expect([400, 404], path).toContain(res.status());
    expect(await res.text(), path).not.toContain('parakeet-reserve');
  }
  expect((await request.get('/nope')).status()).toBe(404);
  expect((await request.get('/api')).status()).toBe(404);
  const asset = await request.get('/favicon.svg');
  expect(asset.status()).toBe(200);
  expect(asset.headers()['content-type']).toContain('image/svg+xml');
  expect(asset.headers()['cache-control']).toContain('max-age=604800');
  const media = await request.head('/media/iphone-bezel-v1.webp');
  expect(media.status()).toBe(200);
  expect(media.headers()['content-type']).toBe('image/webp');
  expect(media.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
});
