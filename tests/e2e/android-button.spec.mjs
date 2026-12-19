// SITE-17's browser runs: the "Android" text button beside each Reserve on an iPhone and a computer
// (parakeet-app's docs/SITE-17-THE-ANDROID-BUTTON-FOR-IPHONES-AND-COMPUTERS.md §4; DESIGN.md §4, §5).
//
// - An iPhone, in Safari and in TikTok's in-app browser, at 375 x 667, and a computer (a Mac's Safari) at
//   1440 x 900: the row shows with "Android" on Reserve's left, in the secondary action's look (text only,
//   ink, 600, no border, a pill hit area at least 44 tall; 16 px in the bar and the white tile, the FAQ
//   link's 15 px and 44 px target in the computer's header). Tapped, it counts an android tap (with the
//   visitor's own device) and opens the sheet straight on its email step with Android's words; a bad
//   address shakes and stores nothing; a good one is sent with plan android and shows Android's done line.
//   Then Reserve opens the plans as before, with the plan whose card is checked, and its rows and done line
//   are a reservation's. The questions answer "Is it on Android?" with SITE-17's words.
// - The fit: at 360, 375, 393 and 430 wide, on an iPhone and on a computer's browser in a phone-wide window,
//   Reserve's words sit on one line beside "Android" and the bar keeps its height (the boards' 146 under 390
//   wide, 150 from 390), its 20 px gutters and the row's 8 px gap.
// - With Reduce Motion, "Android" opens the sheet on its email step at once, as Reserve opens it.
//
// An Android phone's page is unchanged: android.spec runs it, and its one shown button is still its own.
// The script-off run (no-script.spec) shows the new button where Reserve is, and, as Reserve, it does nothing.
//
// Every in-sheet click that follows an open awaits sheetSettled() (see fixtures.mjs).

import { test, expect, TAGGED_QS, waitForRows, rowsOf, settle, sheetSettled, bbox, expectFocusTrapped } from './fixtures.mjs';
import { REAL_UAS, COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const SMALL = 'We’ll email you when it’s on Android, and maybe once before, to ask if you’d like to try it early. Nothing else.';
const DONE = (email) => `We’ll email ${email} when Parakeet is on Android.`;
const RESERVE_SMALL = 'One email when we launch. Your 2 free weeks are tied to this email.';
const RESERVE_DONE = (email) => `Your 2 free weeks are reserved for ${email}. We’ll email you once, when Parakeet is live.`;
const RESERVE_LINE = 'We don’t charge anything today. Reserve the yearly plan now and you will have 2 free weeks at launch.';
const ANSWER = 'Parakeet is iPhone only for now. We plan to bring it to Android. Tap “Android” and we’ll tell you when it’s there.';
const MAC = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: COMPUTER_UAS.safari_mac };

const VISITORS = [
  { name: 'an iPhone in Safari at 375x667', use: { viewport: { width: 375, height: 667 }, userAgent: REAL_UAS.safari_ios }, device: 'ios', inapp: 'none', computer: false },
  { name: 'an iPhone in TikTok\'s in-app browser at 375x667', use: { viewport: { width: 375, height: 667 }, userAgent: REAL_UAS.tiktok_ios }, device: 'ios', inapp: 'tiktok', computer: false },
  { name: 'a computer at 1440x900', use: { viewport: { width: 1440, height: 900 }, ...MAC }, device: 'other', inapp: 'none', computer: true }
];

// The look of a button: its words, its box and the secondary action's parts of its style.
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

// The lines a button's words take: one client rect per line box of its text.
function linesOf(locator) {
  return locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
}

// The first screen's load rise has ended (it moves the white tile's row for 700 ms).
function firstAtRest(page) {
  return page.waitForFunction(() => [...document.querySelectorAll('.first-words, .first-tile, .first-stores')]
    .every((el) => el.getAnimations().every((a) => a.playState === 'finished')));
}

const isReserveRow = (r) => (r.event === 'tap' && r.button !== 'android') || r.event === 'seen' || (r.event === 'email' && r.plan !== 'android');

for (const v of VISITORS) {
  test.describe(v.name, () => {
    test.use(v.use);

    test('the row: "Android" on Reserve\'s left in the secondary action\'s look, beside every Reserve; the questions\' new answer', async ({ page, harness }) => {
      await page.goto(TAGGED_QS);
      const [pv] = await waitForRows(harness.blobs, { event: 'pageview' });
      expect(pv).toMatchObject({ device: v.device, inapp: v.inapp });
      expect(await page.evaluate(() => document.documentElement.classList.contains('android'))).toBe(false);
      await firstAtRest(page);

      // every shown Reserve has "Android" right before it, and nothing else is shown with a data-tap
      const shown = await page.evaluate(() => [...document.querySelectorAll('[data-tap]')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => [el.closest('.top') ? 'header' : el.closest('.first-words') ? 'tile' : el.closest('.cta') ? 'bar' : 'elsewhere', el.getAttribute('data-tap')]));
      expect(shown, 'each Reserve with "Android" on its left').toEqual(v.computer
        ? [['header', 'android'], ['header', 'reserve'], ['tile', 'android'], ['tile', 'reserve']]
        : [['bar', 'android'], ['bar', 'reserve']]);

      const places = v.computer
        ? [{ where: '.top', font: ['15px', '600'], height: 44 }, { where: '.first-words', font: ['16px', '600'], height: 56 }]
        : [{ where: '.cta', font: ['16px', '600'], height: 56 }];
      for (const place of places) {
        const android = await lookOf(page.locator(`${place.where} .alt[data-tap="android"]`));
        const reserve = await lookOf(page.locator(`${place.where} [data-tap="reserve"]`));
        expect(android.text).toBe('Android');
        expect(reserve.text, 'Reserve keeps its words').toBe('Reserve 2 free weeks');
        expect([android.tag, android.type]).toEqual(['BUTTON', 'button']);
        expect(android.background, `${place.where}: text only, no fill`).toEqual(['rgba(0, 0, 0, 0)', 'none']);
        expect(android.color, `${place.where}: ink`).toBe('rgb(14, 27, 38)');
        expect(android.font, `${place.where}: its size, at 600`).toEqual(place.font);
        expect(android.border, `${place.where}: no border`).toEqual(['0px', '0px', '0px', '0px']);
        expect(android.radius, `${place.where}: a pill hit area`).toBe('999px');
        expect(android.box.height, `${place.where}: its hit area ${place.height} tall`).toBeCloseTo(place.height, 1);
        expect(android.box.height).toBeGreaterThanOrEqual(44);
        expect(android.box.right, `${place.where}: on Reserve's left`).toBeLessThan(reserve.box.left);
        expect(Math.abs((android.box.top + android.box.bottom) / 2 - (reserve.box.top + reserve.box.bottom) / 2), `${place.where}: in Reserve's row`).toBeLessThan(0.5);
        expect(reserve.background[0], 'Reserve stays the one sky button').toBe('rgb(79, 168, 232)');
        expect(await linesOf(page.locator(`${place.where} [data-tap="reserve"]`)), 'Reserve\'s words on one line').toBe(1);
      }
      if (v.computer) {
        // the header: between FAQ and Reserve, FAQ's look; the white tile: the word lines up with the H1
        const faq = await lookOf(page.locator('.top-link'));
        const android = await lookOf(page.locator('.top .alt[data-tap="android"]'));
        expect(android.box.left, 'after FAQ').toBeGreaterThan(faq.box.right);
        expect([android.font, android.box.height, android.color], 'FAQ\'s 15/600, its 44 px target, ink').toEqual([faq.font, faq.box.height, faq.color]);
        const words = await page.evaluate(() => {
          const r = document.createRange();
          r.selectNodeContents(document.querySelector('.first-words .alt[data-tap="android"]'));
          return { word: r.getBoundingClientRect().left, h1: document.querySelector('.first-words h1').getBoundingClientRect().left, note: document.querySelector('.first-note').getBoundingClientRect().left };
        });
        expect(words.word, 'the word "Android" lines up with the H1').toBeCloseTo(words.h1, 0);
        expect(words.note).toBeCloseTo(words.h1, 0);
        const gap = (await lookOf(page.locator('.first-words [data-tap="reserve"]'))).box.left - (await lookOf(page.locator('.first-words .alt[data-tap="android"]'))).box.right;
        expect(gap, 'the row\'s 8 px gap').toBeCloseTo(8, 1);
        await expect(page.locator('.first-note')).toHaveText(RESERVE_LINE);
      } else {
        // the bar: Reserve takes the rest of the row, the line under it stays
        const bar = await bbox(page.locator('.cta'));
        const android = await lookOf(page.locator('.cta .alt[data-tap="android"]'));
        const reserve = await lookOf(page.locator('.cta [data-tap="reserve"]'));
        expect(android.box.left - bar.left, 'the bar\'s 20 px gutter (and its 1 px edge)').toBeCloseTo(21, 1);
        expect(bar.right - reserve.box.right, 'Reserve runs to the other gutter').toBeCloseTo(21, 1);
        expect(reserve.box.left - android.box.right, 'the bar\'s 8 px gap').toBeCloseTo(8, 1);
        expect(android.nowrap, '"Android" only as wide as its word').toBe('nowrap');
        await expect(page.locator('.cta-note')).toHaveText(RESERVE_LINE);
        const note = await bbox(page.locator('.cta-note'));
        expect(note.top - reserve.box.bottom, 'the line under the row, where it was').toBeCloseTo(8, 1);
      }

      // the questions: "Is it on Android?" takes SITE-17's words; no other answer changes (faq.spec)
      const q = page.locator('.faq details').filter({ hasText: 'Is it on Android?' });
      await q.locator('summary').click();
      const answers = await q.evaluate((d) => [...d.querySelectorAll('p')].filter((p) => p.getClientRects().length > 0).map((p) => p.innerText.trim()));
      expect(answers).toEqual([ANSWER]);
    });

    test('"Android" opens the sheet on its email step; a bad address shakes; a good one is sent with plan android and Android\'s done line shows; then Reserve is as before', async ({ page, harness }) => {
      const { blobs } = harness;
      await page.goto(TAGGED_QS);
      const [pv] = await waitForRows(blobs, { event: 'pageview' });
      const vid = pv.vid;
      const android = page.locator(v.computer ? '.top .alt[data-tap="android"]' : '.cta .alt[data-tap="android"]');
      const reserve = page.locator(v.computer ? '.top [data-tap="reserve"]' : '.cta [data-tap="reserve"]');

      await android.click();
      const [tap] = await waitForRows(blobs, { event: 'tap', button: 'android' });
      expect(tap).toMatchObject({ vid, device: v.device, inapp: v.inapp, flag: 'gate' });
      expect(tap.via).toBeUndefined();
      await expect(page.locator('#sheet')).toBeVisible();
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#step-1')).toBeHidden();
      await expect(page.locator('#step-3')).toBeHidden();
      await expect(page.locator('#email')).toBeFocused();
      await expect(page.locator('#sheet-panel')).toHaveAttribute('aria-labelledby', 'sheet-title-2');
      await expect(page.locator('#email-form button[type="submit"]')).toHaveAccessibleName('Send');
      await expect(page.getByText(SMALL, { exact: true })).toBeVisible();
      await expect(page.getByText(RESERVE_SMALL, { exact: true })).toBeHidden();
      await sheetSettled(page);
      await expect(page.locator('#email')).toBeFocused();
      if (v.computer) {
        const dialog = await bbox(page.locator('#sheet-panel'));
        expect(dialog.width, 'the dialog, 480 wide').toBeCloseTo(480, 1);
        expect((dialog.top + dialog.bottom) / 2, 'in the middle').toBeCloseTo(450, 0);
      }
      await expectFocusTrapped(page, ['Close', '#email', 'Send'], 'Android\'s email step');

      // a bad address shakes, stores nothing
      await page.locator('#email').fill('not-an-address');
      await page.locator('#email-form button[type="submit"]').click();
      await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#email')).toHaveClass(/\bshake\b/);
      expect(await settle(blobs, { event: 'email' }), 'no email row for a bad address').toEqual([]);

      // a good one: plan android, Android's done line
      await page.locator('#email').fill('iphone@example.com');
      await page.locator('#email-form button[type="submit"]').click();
      const [row] = await waitForRows(blobs, { event: 'email' });
      expect(row).toMatchObject({ vid, plan: 'android', email: 'iphone@example.com', device: v.device, inapp: v.inapp });
      await expect(page.locator('#step-3')).toBeVisible();
      await expect(page.getByText(DONE('iphone@example.com'), { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      await expect(android).toBeFocused();
      expect(rowsOf(blobs, isReserveRow), 'no reserve, plan or seen row from Android\'s flow').toEqual([]);

      // then Reserve, as before: the plans with the yearly card checked, Hold my spot counts it, a reservation's
      // small line and done line, plan yearly
      await reserve.click();
      await waitForRows(blobs, { event: 'tap', button: 'reserve' });
      await expect(page.locator('#step-1')).toBeVisible();
      await expect(page.locator('#step-2')).toBeHidden();
      await expect(page.locator('#sheet')).toHaveAttribute('data-picked', 'yearly');
      await expect(page.locator('[data-tap="plan_yearly"]')).toHaveAttribute('aria-checked', 'true');
      await waitForRows(blobs, { event: 'seen' });
      await sheetSettled(page);
      await page.locator('#hold').click();
      const [plan] = await waitForRows(blobs, { event: 'tap', button: 'plan_yearly' });
      expect(plan.via).toBe('hold');
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#email-form button[type="submit"]')).toHaveAccessibleName('Send my invite');
      await expect(page.getByText(RESERVE_SMALL, { exact: true })).toBeVisible();
      await expect(page.getByText(SMALL, { exact: true })).toBeHidden();
      await page.locator('#email').fill('reserve@example.com');
      await page.locator('#email-form button[type="submit"]').click();
      await expect(page.getByText(RESERVE_DONE('reserve@example.com'), { exact: true })).toBeVisible();
      // the harness's clock is frozen, so the rows are compared as sets
      const emails = await waitForRows(blobs, { event: 'email' }, { count: 2 });
      expect(emails.map((e) => [e.email, e.plan]).sort()).toEqual([['iphone@example.com', 'android'], ['reserve@example.com', 'yearly']]);
      expect(rowsOf(blobs, { event: 'tap' }).map((r) => r.button).sort(), 'the taps').toEqual(['android', 'plan_yearly', 'reserve']);
    });

    test('after a monthly pick, "Android" then Reserve opens the plans with monthly still checked and counts it', async ({ page, harness }) => {
      const { blobs } = harness;
      await page.goto(TAGGED_QS);
      await waitForRows(blobs, { event: 'pageview' });
      const android = page.locator(v.computer ? '.first-words .alt[data-tap="android"]' : '.cta .alt[data-tap="android"]');
      const reserve = page.locator(v.computer ? '.first-words [data-tap="reserve"]' : '.cta [data-tap="reserve"]');
      await reserve.click();
      await sheetSettled(page);
      await page.locator('[data-tap="plan_monthly"]').click();
      await expect(page.locator('#sheet')).toHaveAttribute('data-picked', 'monthly');
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      await android.click();
      await expect(page.locator('#step-2')).toBeVisible();
      await expect(page.locator('#sheet')).toHaveAttribute('data-picked', 'android');
      await page.keyboard.press('Escape');
      await expect(page.locator('#sheet')).toBeHidden();
      await reserve.click();
      await expect(page.locator('#step-1')).toBeVisible();
      await expect(page.locator('#sheet')).toHaveAttribute('data-picked', 'monthly');
      await expect(page.locator('[data-tap="plan_monthly"]')).toHaveAttribute('aria-checked', 'true');
      await sheetSettled(page);
      await page.locator('#hold').click();
      await page.locator('#email').fill('monthly@example.com');
      await page.locator('#email-form button[type="submit"]').click();
      const [row] = await waitForRows(blobs, { event: 'email' });
      expect(row.plan).toBe('monthly');
      expect(rowsOf(blobs, { event: 'tap' }).map((r) => r.button).sort(), 'the taps (the clock is frozen: as a set)').toEqual(['android', 'plan_monthly', 'reserve', 'reserve']);
    });
  });
}

/* ---------- the fit: Reserve's words on one line, the bar's height as it was ---------- */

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

      test('Reserve\'s words sit on one line beside "Android"; the bar keeps its height, its gutters and its gap', async ({ page }) => {
        await page.goto(TAGGED_QS);
        await expect(page.locator('.cta .alt[data-tap="android"]')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const bar = await bbox(page.locator('.cta'));
        const android = await lookOf(page.locator('.cta .alt[data-tap="android"]'));
        const reserve = await lookOf(page.locator('.cta [data-tap="reserve"]'));
        expect(await linesOf(page.locator('.cta [data-tap="reserve"]')), 'Reserve\'s words on one line').toBe(1);
        expect(reserve.font, 'never a smaller type').toEqual(['17px', '600']);
        expect(android.font).toEqual(['16px', '600']);
        expect(bar.height, `the bar's ${w.barH} px box, as before`).toBeCloseTo(w.barH, 1);
        expect(bar.bottom).toBeCloseTo(w.height, 0);
        expect(reserve.box.height, 'Reserve stays 56 tall').toBeCloseTo(56, 1);
        expect(android.box.top, 'one row').toBeCloseTo(reserve.box.top, 1);
        expect(android.box.left - bar.left).toBeCloseTo(21, 1);
        expect(bar.right - reserve.box.right).toBeCloseTo(21, 1);
        expect(reserve.box.left - android.box.right).toBeCloseTo(8, 1);
        // "Android" only as wide as its word and its hit area
        const word = await page.locator('.cta .alt[data-tap="android"]').evaluate((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          return r.getBoundingClientRect().width;
        });
        expect(android.box.width, 'its word and 12 px each side').toBeCloseTo(word + 24, 0);
      });
    });
  }
}

/* ---------- Reduce Motion: "Android" opens the sheet at once, as Reserve does ---------- */

for (const v of [VISITORS[0], VISITORS[2]]) {
  test.describe(`Reduce Motion, ${v.name}`, () => {
    test.use({ ...v.use, contextOptions: { reducedMotion: 'reduce' } });

    test('"Android" opens the sheet on its email step at once; nothing runs; the done line at once', async ({ page, harness }) => {
      const { blobs } = harness;
      await page.goto(TAGGED_QS);
      await waitForRows(blobs, { event: 'pageview' });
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
      await page.locator('#email-form button[type="submit"]').click();
      expect(await page.evaluate(() => [document.getElementById('step-3').hidden, getComputedStyle(document.getElementById('step-3')).opacity, document.getAnimations().length])).toEqual([false, '1', 0]);
      const [row] = await waitForRows(blobs, { event: 'email' });
      expect(row.plan).toBe('android');
    });
  });
}
