// SITE-16's browser runs: the launch-day site (parakeet-app's docs/SITE-16-THE-LAUNCH-DAY-SITE.md §5; DESIGN.md
// §4's launch-day sentence). SITE-17's "Android" text button stays on the badge's left, so its runs live here too.
//
// - An iPhone, in Safari and in TikTok's in-app browser, at 375 x 667, and a computer (a Mac's Safari) at
//   1440 x 900: no Reserve anywhere; Apple's badge in the bar (iPhone, 48 tall) or the white tile (computer, 56
//   tall), Apple's file at its own proportions, with "Android" on its left and nothing inside its clear space
//   (a quarter of its height); the computer's header holds "Get it for iPhone", not a badge, so one badge
//   shows per layout. Each one's href is the App Store page, in the same tab with nothing added; a tap sends
//   app_store by sendBeacon, or by post() with keepalive where there is none or it says no (SITE-18 §3), and goes
//   to that page (answered by stopAppStore, so the test stays on the site).
//   "Android" still opens the sheet's email step, now the only one, and sends plan android; its small line and
//   its done line carry the two free weeks (§2b). The questions are §2's: the two gone, the cost and
//   cancelling in the Terms' words, the email answer Android's.
// - The badge never fades, scales or moves on its own: in the first screen's rise it only rises with its tile;
//   no hover or press look; a keyboard focus ring outside it.
// - The fit: at 360, 375, 393 and 430 wide, on an iPhone and on a computer's browser in a phone-wide window,
//   the bar keeps its height (the boards' 146 under 390 wide, 150 from 390), the badge is 48 tall with its
//   clear space, and the line under it takes no more lines than the reserve line did (two).
// - With Reduce Motion the badge is at rest from the start, and "Android" opens the sheet at once.
//
// An Android phone's page runs in android.spec; the script-off page in no-script.spec.
//
// Every in-sheet click that follows an open awaits sheetSettled() (see fixtures.mjs).

import { test, expect, TAGGED_QS, APP_STORE, waitForRows, rowsOf, settle, sheetSettled, bbox, expectFocusTrapped, stopAppStore } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const NOTE = 'Free for the first week on the yearly plan, then $29.99 a year. Monthly is $9.99, with no free week.';
const SMALL = 'We’ll email you when it’s on Android, with your 2 free weeks, and maybe once before, to ask if you’d like to try it early. Nothing else.';
const DONE = (email) => `We’ll email ${email} when Parakeet is on Android, with your 2 free weeks.`;
const BADGE_RATIO = 119.66407 / 40;   // Apple's file: 119.66407 x 40
const MAC = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: COMPUTER_UAS.safari_mac };

// §2's questions on an iPhone and a computer, in order, with their answers
const QUESTIONS = [
  ['What does it cost?', 'Yearly is $29.99 a year and starts with a free week for new subscribers. Monthly is $9.99 a month, with no free week. You need one of the two to use the app. Billing is through Apple.'],
  ['How do I cancel?', 'Cancel in your iPhone’s Settings, at least a day before your free week ends. The app reminds you 2 days before, if you turn on its reminders.'],
  ['Does it fit my family?', null],
  ['Can it skip foods I don’t eat?', null],
  ['Does it help with leftovers?', null],
  ['Can it remind me?', null],
  ['Do I need an account?', null],
  ['Is it on Android?', 'Parakeet is iPhone only for now. We plan to bring it to Android. Tap “Android” and we’ll tell you when it’s there, with 2 free weeks.'],
  ['What do you do with my email?', 'We’ll email you when it’s on Android, and maybe once before, to ask if you’d like to try it early, and never for anything else. We never sell or share it, with one exception: if you say yes to testing the Android app, your address goes on Google Play’s list of testers. We delete it 90 days after Parakeet is on Android.']
];

const VISITORS = [
  { name: 'an iPhone in Safari at 375x667', use: { viewport: { width: 375, height: 667 }, userAgent: REAL_UAS.safari_ios }, device: 'ios', inapp: 'none', computer: false },
  { name: 'an iPhone in TikTok\'s in-app browser at 375x667', use: { viewport: { width: 375, height: 667 }, userAgent: REAL_UAS.tiktok_ios }, device: 'ios', inapp: 'tiktok', computer: false },
  { name: 'a computer at 1440x900', use: { viewport: { width: 1440, height: 900 }, ...MAC }, device: 'other', inapp: 'none', computer: true }
];

// The look of a button or a link: its words, its box and the parts of its style a test reads.
function lookOf(locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      text: el.innerText.trim(),
      tag: el.tagName,
      type: el.type,
      box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
      background: [cs.backgroundColor, cs.backgroundImage],
      color: cs.color,
      font: [cs.fontSize, cs.fontWeight],
      border: ['Top', 'Right', 'Bottom', 'Left'].map((s) => cs[`border${s}Width`]),
      radius: cs.borderTopLeftRadius,
      nowrap: cs.whiteSpace
    };
  });
}

// The badge: its link's attributes, its picture's file, size and natural size, and its box.
function badgeOf(locator) {
  return locator.evaluate((a) => {
    const img = a.querySelector('img');
    const r = img.getBoundingClientRect();
    const l = a.getBoundingClientRect();
    return {
      tag: a.tagName,
      href: a.getAttribute('href'),
      target: a.getAttribute('target'),
      rel: a.getAttribute('rel'),
      tap: a.getAttribute('data-tap'),
      children: a.children.length,
      text: a.textContent.trim(),
      src: img.getAttribute('src'),
      alt: img.getAttribute('alt'),
      loaded: img.complete && img.naturalWidth > 0,
      natural: [img.naturalWidth, img.naturalHeight],
      box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
      link: { left: l.left, right: l.right, top: l.top, bottom: l.bottom }
    };
  });
}

// The lines an element's words take: one client rect per line box of its text.
function linesOf(locator) {
  return locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
}

// The first screen's load rise has ended (it moves the white tile's row for 700 ms).
function firstAtRest(page) {
  return page.waitForFunction(() => [...document.querySelectorAll('.first-words, .first-words > *, .first-tile, .first-stores')]
    .every((el) => el.getAnimations().every((a) => a.playState === 'finished')));
}

// Every shown element that isn't the badge, its link's own parts or a box that holds it: none may come
// within `space` px of the badge's picture (Apple's clear space). Only boxes that show something count:
// text, a picture, a button or a link, a field or a coloured box; and only where they show, so the page
// scrolling on under the pinned bar doesn't count.
function clearSpaceIntruders(locator, space) {
  return locator.evaluate((a, q) => {
    const img = a.querySelector('img');
    const b = img.getBoundingClientRect();
    const zone = { left: b.left - q, right: b.right + q, top: b.top - q, bottom: b.bottom + q };
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el === a || a.contains(el) || el.contains(a)) continue;
      if (!el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'contents') continue;
      const shows = /^(BUTTON|A|IMG|INPUT|SVG|P|H1|H2|SPAN|LI)$/i.test(el.tagName) ||
        cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.borderTopWidth !== '0px';
      if (!shows) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const overlaps = r.left < zone.right - 0.5 && r.right > zone.left + 0.5 && r.top < zone.bottom - 0.5 && r.bottom > zone.top + 0.5;
      if (!overlaps) continue;
      // where it meets the zone, is it what shows there?
      const x = (Math.max(r.left, zone.left) + Math.min(r.right, zone.right)) / 2;
      const y = (Math.max(r.top, zone.top) + Math.min(r.bottom, zone.bottom)) / 2;
      const top = document.elementFromPoint(x, y);
      if (top && (top === el || el.contains(top))) out.push(`${el.tagName.toLowerCase()}.${el.className && el.className.baseVal === undefined ? el.className : ''}`);
    }
    return out;
  }, space);
}

for (const v of VISITORS) {
  test.describe(v.name, () => {
    test.use(v.use);

    test('no Reserve anywhere; Apple\'s badge with "Android" on its left, its clear space kept; the computer\'s header says "Get it for iPhone"; the line under the badge; §2\'s questions', async ({ page, harness }) => {
      await page.goto(TAGGED_QS);
      const [pv] = await waitForRows(harness.blobs, { event: 'pageview' });
      expect(pv).toMatchObject({ device: v.device, inapp: v.inapp });
      expect(await page.evaluate(() => document.documentElement.classList.contains('android'))).toBe(false);
      await firstAtRest(page);

      // no Reserve, no plan and no Hold my spot, shown or not
      expect(await page.locator('[data-tap="reserve"], [data-tap^="plan_"], #hold, #step-1, .plan').count(), 'nothing of the reservations is left in the page').toBe(0);
      expect(await page.evaluate(() => /Reserve|reserve/.test(document.body.innerText)), 'no "Reserve" in the words').toBe(false);

      // what shows with a data-tap: "Android" then the App Store link, in each place
      const shown = await page.evaluate(() => [...document.querySelectorAll('[data-tap]')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => [el.closest('.top') ? 'header' : el.closest('.first-words') ? 'tile' : el.closest('.cta') ? 'bar' : 'elsewhere', el.getAttribute('data-tap')]));
      expect(shown, '"Android" on the left of each App Store link').toEqual(v.computer
        ? [['header', 'android'], ['header', 'app_store'], ['tile', 'android'], ['tile', 'app_store']]
        : [['bar', 'android'], ['bar', 'app_store']]);

      // one badge shows per layout: the bar's on a phone, the white tile's on a computer, none in the header
      const shownBadges = await page.evaluate(() => [...document.querySelectorAll('img[src="/download-on-the-app-store.svg"]')]
        .filter((img) => img.getClientRects().length > 0).map((img) => img.closest('.top') ? 'header' : img.closest('.first-words') ? 'tile' : 'bar'));
      expect(shownBadges, 'one badge per layout').toEqual([v.computer ? 'tile' : 'bar']);

      const where = v.computer ? '.first-words' : '.cta';
      const height = v.computer ? 56 : 48;
      const space = height / 4;
      const badge = await badgeOf(page.locator(`${where} .badge`));
      expect(badge).toMatchObject({
        tag: 'A', href: APP_STORE, target: null, rel: null, tap: 'app_store', children: 1, text: '',
        src: '/download-on-the-app-store.svg', alt: 'Download on the App Store', loaded: true
      });
      expect(badge.box.height, `${height} tall`).toBeCloseTo(height, 1);
      expect(badge.box.width, 'its width follows Apple\'s proportions').toBeCloseTo(height * BADGE_RATIO, 0);
      expect([badge.link.left, badge.link.top, badge.link.right, badge.link.bottom], 'the link is the badge\'s own box').toEqual([badge.box.left, badge.box.top, badge.box.right, badge.box.bottom]);
      expect(await clearSpaceIntruders(page.locator(`${where} .badge`), space), `nothing within ${space} px of the badge`).toEqual([]);

      const android = await lookOf(page.locator(`${where} .alt[data-tap="android"]`));
      expect(android.text).toBe('Android');
      expect([android.tag, android.type]).toEqual(['BUTTON', 'button']);
      expect(android.background, 'text only, no fill').toEqual(['rgba(0, 0, 0, 0)', 'none']);
      expect(android.color, 'ink').toBe('rgb(14, 27, 38)');
      expect(android.font, '16/600').toEqual(['16px', '600']);
      expect(android.border).toEqual(['0px', '0px', '0px', '0px']);
      expect(android.radius, 'a pill hit area, as SITE-17 left it').toBe('999px');
      expect(android.box.height, 'its hit area takes the row\'s 56 px').toBeCloseTo(56, 1);
      expect(android.box.height).toBeGreaterThanOrEqual(44);
      expect(android.box.right, `on the badge's left, its hit area ${space} px clear of it`).toBeLessThanOrEqual(badge.box.left - space + 0.5);
      expect(Math.abs((android.box.top + android.box.bottom) / 2 - (badge.box.top + badge.box.bottom) / 2), 'in the badge\'s row').toBeLessThan(0.5);

      const note = v.computer ? '.first-note' : '.cta-note';
      await expect(page.locator(note)).toHaveText(NOTE);
      const noteBox = await bbox(page.locator(note));
      expect(noteBox.top - badge.box.bottom, `the line at least ${space} px under the badge`).toBeGreaterThanOrEqual(space - 0.5);

      if (v.computer) {
        // the header: FAQ, Android, then the small sky button "Get it for iPhone", a link to the App Store page
        const get = page.locator('.top [data-tap="app_store"]');
        const look = await lookOf(get);
        expect(look.text).toBe('Get it for iPhone');
        expect(look.tag).toBe('A');
        expect(look.background[0], 'the small sky button').toBe('rgb(79, 168, 232)');
        expect(look.box.height, 'its 40 px').toBeCloseTo(40, 1);
        expect(await get.getAttribute('href')).toBe(APP_STORE);
        expect(await get.getAttribute('target')).toBeNull();
        expect(await page.evaluate(() => getComputedStyle(document.querySelector('.top [data-tap="app_store"]')).textDecorationLine)).toBe('none');
        const faq = await lookOf(page.locator('.top-link'));
        const headerAndroid = await lookOf(page.locator('.top .alt[data-tap="android"]'));
        expect(headerAndroid.box.left).toBeGreaterThan(faq.box.right);
        expect([headerAndroid.text, headerAndroid.tag, headerAndroid.background, headerAndroid.border, headerAndroid.radius], 'the header\'s "Android" as SITE-17 left it').toEqual(['Android', 'BUTTON', ['rgba(0, 0, 0, 0)', 'none'], ['0px', '0px', '0px', '0px'], '999px']);
        expect([headerAndroid.font, headerAndroid.box.height, headerAndroid.color], 'FAQ\'s 15/600, its 44 px target, ink').toEqual([faq.font, faq.box.height, faq.color]);
        expect(headerAndroid.font).toEqual(['15px', '600']);
        expect(look.box.left).toBeGreaterThan(headerAndroid.box.right);
        expect(await page.locator('.top img').count(), 'the header\'s one picture is the icon').toBe(1);
        // the white tile: the word "Android" lines up with the H1 and the line under the badge
        const words = await page.evaluate(() => {
          const r = document.createRange();
          r.selectNodeContents(document.querySelector('.first-words .alt[data-tap="android"]'));
          return { word: r.getBoundingClientRect().left, h1: document.querySelector('.first-words h1').getBoundingClientRect().left, note: document.querySelector('.first-note').getBoundingClientRect().left };
        });
        expect(words.word, 'the word "Android" lines up with the H1').toBeCloseTo(words.h1, 0);
        expect(words.note).toBeCloseTo(words.h1, 0);
      } else {
        // the bar: the two together in the middle of the row, the badge 4 px inside its 56 px
        const bar = await bbox(page.locator('.cta'));
        const left = android.box.left - bar.left;
        const right = bar.right - badge.box.right;
        expect(Math.abs(left - right), 'the two in the middle of the row').toBeLessThan(1);
        const row = await bbox(page.locator('.cta .reserve-row'));
        expect(row.height, 'Reserve\'s 56 px row').toBeCloseTo(56, 1);
        expect(badge.box.top - row.top, 'centred in it').toBeCloseTo(4, 1);
        expect(badge.box.top - (bar.top + 1), 'the bar\'s white above the badge, past its clear space').toBeGreaterThanOrEqual(space);
      }

      // the questions: §2's, the two gone, every one opened
      const qs = page.locator('.faq details').filter({ has: page.locator('summary:visible') });
      const asked = await page.evaluate(() => [...document.querySelectorAll('.faq details')].filter((d) => d.getClientRects().length > 0).map((d) => d.querySelector('.faq-q').innerText.trim()));
      expect(asked).toEqual(QUESTIONS.map(([q]) => q));
      for (const [question, answer] of QUESTIONS) {
        if (!answer) continue;
        const q = qs.filter({ hasText: question });
        await q.locator('summary').click();
        const answers = await q.evaluate((d) => [...d.querySelectorAll('p')].filter((p) => p.getClientRects().length > 0).map((p) => p.innerText.trim()));
        expect(answers, question).toEqual([answer]);
      }
    });

    // The browser's sendBeacon, and the two ways it can fail the tap (SITE-18 §3): not there, or saying no.
    for (const way of ['sendBeacon', 'no sendBeacon', 'sendBeacon says no']) {
      test(`each App Store link, ${way}: a tap sends one app_store row, ${way === 'sendBeacon' ? 'by sendBeacon' : 'by post() with keepalive'}, and goes to the App Store page in the same tab`, async ({ page, harness, context }) => {
        const { blobs } = harness;
        // what the page hands sendBeacon and fetch for each tap row, so the way and keepalive are read from the call itself
        await page.addInitScript((w) => {
          window.__taps = [];
          const noted = (body, by) => {
            try {
              const row = JSON.parse(body);
              if (row.event === 'tap') window.__taps.push({ button: row.button, ...by });
            } catch (e) {}
          };
          const realFetch = window.fetch;
          window.fetch = function (url, init) {
            noted(init && init.body, { by: 'fetch', keepalive: !!init && init.keepalive === true });
            return realFetch.apply(this, arguments);
          };
          const realBeacon = navigator.sendBeacon;
          Object.defineProperty(navigator, 'sendBeacon', {
            value: w === 'no sendBeacon' ? undefined : function (url, body) {
              if (w === 'sendBeacon says no') return false;
              noted(body, { by: 'sendBeacon' });
              return realBeacon.call(navigator, url, body);
            }
          });
        }, way);
        const stopped = await stopAppStore(page);
        await page.goto(TAGGED_QS);
        const [pv] = await waitForRows(blobs, { event: 'pageview' });
        await firstAtRest(page);
        const home = page.url();
        const links = v.computer ? ['.top [data-tap="app_store"]', '.first-words .badge'] : ['.cta .badge'];
        for (const [n, link] of links.entries()) {
          await page.locator(link).click();
          const taps = await waitForRows(blobs, { event: 'tap', button: 'app_store' }, { count: n + 1 });
          expect(taps[n]).toMatchObject({ vid: pv.vid, device: v.device, inapp: v.inapp, flag: 'gate', utm_source: 'tiktok' });
          expect(taps[n].via).toBeUndefined();
          await expect.poll(() => stopped.length, `${link}: the App Store page was asked for`).toBe(n + 1);
          expect(stopped[n], `${link}: a navigation of this tab to the App Store page, with nothing added`).toEqual({ url: APP_STORE, navigation: true });
          expect(page.url(), 'the test stopped it there, so the page stays').toBe(home);
        }
        expect(context.pages().length, 'no new tab or window').toBe(1);
        const sent = way === 'sendBeacon' ? { by: 'sendBeacon' } : { by: 'fetch', keepalive: true };
        expect(await page.evaluate(() => window.__taps), 'every tap row is sent once, in a way that outlives the page').toEqual(links.map(() => ({ button: 'app_store', ...sent })));
        expect((await settle(blobs, { event: 'tap' })).length, 'one row a tap').toBe(links.length);
        await expect(page.locator('#sheet')).toBeHidden();
        expect(rowsOf(blobs, { event: 'email' }), 'no email row').toEqual([]);
      });
    }

    test('"Android" opens the sheet on its email step, the only one; a bad address shakes; a good one is sent with plan android and the done line carries the two free weeks; no seen row', async ({ page, harness }) => {
      const { blobs } = harness;
      await page.goto(TAGGED_QS);
      const [pv] = await waitForRows(blobs, { event: 'pageview' });
      const vid = pv.vid;
      const android = page.locator(v.computer ? '.top .alt[data-tap="android"]' : '.cta .alt[data-tap="android"]');

      await android.click();
      const [tap] = await waitForRows(blobs, { event: 'tap', button: 'android' });
      expect(tap).toMatchObject({ vid, device: v.device, inapp: v.inapp, flag: 'gate' });
      expect(tap.via).toBeUndefined();
      await expect(page.locator('#sheet')).toBeVisible();
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#step-3')).toBeHidden();
      await expect(page.locator('#email')).toBeFocused();
      await expect(page.locator('#sheet-panel')).toHaveAttribute('aria-labelledby', 'sheet-title-2');
      await expect(page.locator('#sheet-title-2')).toHaveText('Where should we email you?');
      await expect(page.locator('#email-form button[type="submit"]')).toHaveAccessibleName('Send');
      await expect(page.getByText(SMALL, { exact: true })).toBeVisible();
      expect(await page.locator('#sheet .plan, #sheet #hold, #sheet [data-tap]').count(), 'no plan step in the sheet').toBe(0);
      await sheetSettled(page);
      await expect(page.locator('#email')).toBeFocused();
      if (v.computer) {
        const dialog = await bbox(page.locator('#sheet-panel'));
        expect(dialog.width, 'the dialog, 480 wide').toBeCloseTo(480, 1);
        expect((dialog.top + dialog.bottom) / 2, 'in the middle').toBeCloseTo(450, 0);
      }
      await expectFocusTrapped(page, ['Close', '#email', 'Send'], 'Android\'s email step');

      await page.locator('#email').fill('not-an-address');
      await page.locator('#email-form button[type="submit"]').click();
      await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#email')).toHaveClass(/\bshake\b/);
      expect(await settle(blobs, { event: 'email' }), 'no email row for a bad address').toEqual([]);

      await page.locator('#email').fill('iphone@example.com');
      await page.locator('#email-form button[type="submit"]').click();
      const [row] = await waitForRows(blobs, { event: 'email' });
      expect(row).toMatchObject({ vid, plan: 'android', email: 'iphone@example.com', device: v.device, inapp: v.inapp });
      await expect(page.locator('#step-3')).toBeVisible();
      await expect(page.getByText(DONE('iphone@example.com'), { exact: true })).toBeVisible();
      await expect(page.locator('#email')).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      await expect(android).toBeFocused();

      // opened again, the empty step: the field back, no done line
      await android.click();
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#step-3')).toBeHidden();
      await expect(page.locator('#email')).toHaveValue('');
      await expect(page.locator('#email')).toBeEnabled();
      await page.keyboard.press('Escape');

      // scrolled through: the page no longer sends seen (it watched the plan step's price)
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await settle(blobs, { event: 'seen' }), 'no seen row').toEqual([]);
      expect(rowsOf(blobs, { event: 'tap' }).map((r) => r.button), 'the taps').toEqual(['android', 'android']);
    });

    test('the badge never fades, scales or moves on its own: it only rises with its tile at load, no hover or press look, a focus ring outside it', async ({ page }) => {
      // every animation that plays on the badge, its link or a box that holds them, looked for at every frame
      // from the first one through the first 1.5 s (the rise ends at 600 ms), each counted once
      await page.addInitScript(() => {
        window.__badgeMotion = [];
        const counted = new WeakSet();
        const look = () => {
          const img = document.querySelector(matchMedia('(min-width: 900px)').matches ? '.first-words .badge img' : '.cta .badge img');
          if (!img) return;
          for (const a of document.getAnimations()) {
            const t = a.effect && a.effect.target;
            if (!t || !(t === img || t.contains(img)) || counted.has(a)) continue;
            counted.add(a);
            const props = new Set();
            for (const k of a.effect.getKeyframes()) for (const p of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) props.add(p);
            window.__badgeMotion.push({ on: t.className || t.tagName, props: [...props].sort() });
          }
        };
        const start = performance.now();
        const frame = () => { look(); if (performance.now() - start < 1500) requestAnimationFrame(frame); else window.__badgeLooked = true; };
        document.addEventListener('DOMContentLoaded', frame);
      });
      const stopped = await stopAppStore(page);
      await page.goto(TAGGED_QS);
      await page.waitForFunction(() => window.__badgeLooked === true);
      const motion = await page.evaluate(() => window.__badgeMotion);
      if (v.computer) {
        expect(motion, 'the white tile rises at load, transform only, and the badge with it').toEqual([{ on: 'first-words', props: ['transform'] }]);
      } else {
        expect(motion, 'the bar stays still').toEqual([]);
      }
      await firstAtRest(page);
      const badge = page.locator(v.computer ? '.first-words .badge' : '.cta .badge');
      const style = () => badge.evaluate((a) => {
        const chain = [];
        for (let el = a.querySelector('img'); el && el !== document.documentElement; el = el.parentElement) {
          const cs = getComputedStyle(el);
          // a finished rise holds its end, the identity, which reads as a matrix
          chain.push([cs.opacity, cs.transform === 'matrix(1, 0, 0, 1, 0, 0)' ? 'none' : cs.transform, cs.filter]);
        }
        const img = a.querySelector('img').getBoundingClientRect();
        return { chain, box: [img.left, img.top, img.width, img.height], running: document.getAnimations().filter((x) => x.playState === 'running').length };
      });
      const rest = await style();
      for (const [opacity, transform, filter] of rest.chain) expect([opacity, transform, filter], 'at rest: whole, unmoved, unfiltered').toEqual(['1', 'none', 'none']);
      if (v.computer) {
        await badge.hover();
        await page.waitForTimeout(250);
        expect(await style(), 'hovered: no change').toEqual(rest);
      }
      // pressed: no shade, no scale (the press ends on it, so the App Store page is asked for, and stopped)
      const box = await bbox(badge);
      await page.mouse.move(box.left + box.width / 2, box.top + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(150);
      expect(await style(), 'pressed: no change').toEqual(rest);
      await page.mouse.up();
      await expect.poll(() => stopped.length).toBe(1);

      // the keyboard: Tab from "Android" lands on the badge, its ring outside it
      await page.locator(v.computer ? '.first-words .alt[data-tap="android"]' : '.cta .alt[data-tap="android"]').focus();
      await page.keyboard.press('Tab');
      await expect(badge).toBeFocused();
      const ring = await badge.evaluate((a) => {
        const cs = getComputedStyle(a);
        return [a.matches(':focus-visible'), cs.outlineStyle, cs.outlineWidth, cs.outlineOffset, cs.outlineColor];
      });
      expect(ring, 'the page\'s ink ring, 2 px, 2 px outside the badge').toEqual([true, 'solid', '2px', '2px', 'rgb(14, 27, 38)']);
    });
  });
}

/* ---------- the fit: the bar's height as it was, the badge 48 tall with its clear space, the line on two lines ---------- */

const FIT = [
  { width: 360, height: 740, barH: 146 },
  { width: 375, height: 667, barH: 146 },
  { width: 393, height: 852, barH: 150 },
  { width: 430, height: 932, barH: 150 }
];

for (const [who, use] of [['an iPhone', { userAgent: REAL_UAS.safari_ios }], ['a computer\'s browser', MAC]]) {
  for (const w of FIT) {
    test.describe(`the fit, ${who} at ${w.width}x${w.height}`, () => {
      test.use({ ...use, viewport: { width: w.width, height: w.height } });

      test('the bar keeps its height; the badge is 48 tall with its clear space, beside "Android"; the line under it takes two lines, as the reserve line did', async ({ page }) => {
        await page.goto(TAGGED_QS);
        await expect(page.locator('.cta .badge')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => document.querySelector('.cta .badge img').complete);
        const bar = await bbox(page.locator('.cta'));
        const badge = await badgeOf(page.locator('.cta .badge'));
        const android = await lookOf(page.locator('.cta .alt[data-tap="android"]'));
        expect(bar.height, `the bar's ${w.barH} px box, as before`).toBeCloseTo(w.barH, 1);
        expect(bar.bottom).toBeCloseTo(w.height, 0);
        expect(await page.evaluate(() => document.documentElement.classList.contains('bar-in-page')), 'pinned').toBe(false);
        expect(badge.box.height, '48 tall').toBeCloseTo(48, 1);
        expect(badge.box.width).toBeCloseTo(48 * BADGE_RATIO, 0);
        expect(android.box.top, 'one row').toBeCloseTo(badge.box.top - 4, 1);
        expect(android.font, '16/600 at every width').toEqual(['16px', '600']);
        // "Android" only as wide as its word and its hit area, as SITE-17 left it
        const word = await page.locator('.cta .alt[data-tap="android"]').evaluate((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          return r.getBoundingClientRect().width;
        });
        expect(android.box.width, 'its word and 12 px each side').toBeCloseTo(word + 24, 0);
        expect(android.box.right).toBeLessThanOrEqual(badge.box.left - 12 + 0.5);
        expect(android.box.left - bar.left, 'inside the bar\'s 20 px gutter').toBeGreaterThanOrEqual(21 - 0.5);
        expect(bar.right - badge.box.right).toBeGreaterThanOrEqual(21 - 0.5);
        expect(await clearSpaceIntruders(page.locator('.cta .badge'), 12), 'nothing within 12 px of the badge').toEqual([]);
        expect(await linesOf(page.locator('.cta-note')), 'two lines, as the reserve line took from 360 wide').toBeLessThanOrEqual(2);
        const note = await bbox(page.locator('.cta-note'));
        expect(note.top - badge.box.bottom, '12 px under the badge').toBeCloseTo(12, 1);
      });
    });
  }
}

/* ---------- Reduce Motion: the badge at rest from the start; "Android" opens the sheet at once ---------- */

for (const v of [VISITORS[0], VISITORS[2]]) {
  test.describe(`Reduce Motion, ${v.name}`, () => {
    test.use({ ...v.use, contextOptions: { reducedMotion: 'reduce' } });

    test('the badge is at rest from the first frame; "Android" opens the sheet on its email step at once; the done line at once', async ({ page, harness }) => {
      const { blobs } = harness;
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => { window.__atLoad = document.getAnimations().length; });
      });
      await page.goto(TAGGED_QS);
      await waitForRows(blobs, { event: 'pageview' });
      expect(await page.evaluate(() => window.__atLoad), 'nothing moves at load').toBe(0);
      const badge = page.locator(v.computer ? '.first-words .badge' : '.cta .badge');
      await expect(badge).toBeVisible();
      const chain = await badge.evaluate((a) => {
        const out = [];
        for (let el = a.querySelector('img'); el && el !== document.documentElement; el = el.parentElement) out.push([getComputedStyle(el).opacity, getComputedStyle(el).transform]);
        return out;
      });
      for (const c of chain) expect(c, 'whole and unmoved').toEqual(['1', 'none']);

      const android = page.locator(v.computer ? '.first-words .alt[data-tap="android"]' : '.cta .alt[data-tap="android"]');
      await page.evaluate(() => {
        window.__open = null;
        const root = document.getElementById('sheet');
        new MutationObserver(() => {
          if (window.__open || !root.classList.contains('open')) return;
          const panel = getComputedStyle(document.getElementById('sheet-panel'));
          window.__open = { panel: [panel.transform, panel.opacity], running: document.getAnimations().length };
        }).observe(root, { attributes: true, attributeFilter: ['class'] });
      });
      await android.click();
      await expect(page.locator('#step-2')).toBeVisible();
      await page.waitForFunction(() => window.__open);
      expect(await page.evaluate(() => window.__open), 'in place and opaque the moment it opens, nothing running').toEqual({ panel: ['none', '1'], running: 0 });
      await sheetSettled(page);
      await page.locator('#email').fill('still@example.com');
      await page.evaluate(() => {
        window.__done = null;
        const step = document.getElementById('step-3');
        new MutationObserver(() => {
          if (window.__done || step.hidden) return;
          window.__done = [getComputedStyle(step).opacity, document.getAnimations().length];
        }).observe(step, { attributes: true, attributeFilter: ['hidden'] });
      });
      await page.locator('#email-form button[type="submit"]').click();
      await page.waitForFunction(() => window.__done);   // after the server's yes (SITE-22 §1)
      expect(await page.evaluate(() => window.__done), 'whole the moment it shows, nothing running').toEqual(['1', 0]);
      const [row] = await waitForRows(blobs, { event: 'email' });
      expect(row.plan).toBe('android');
    });
  });
}
