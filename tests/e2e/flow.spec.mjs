// The whole visit through the browser on launch day (SITE-16), asserted from the store: pageview with the
// tags and the evidence, a tap on Apple's badge (app_store, the App Store page answered by stopAppStore so the
// test stays on the site), "Android", the email step, the done state, the three ways to close, the leave
// beacon, and the summary the admin would read for it; the raw CSV with the app_store row. Then the leave max
// across hides, the double tap on "Android" (the second tap lands inside the sheet and is dropped), and the
// email step's words.
//
// Every in-sheet click that follows an open awaits sheetSettled(): presses inside the sheet during its
// first 500 ms are dropped on purpose (see fixtures.mjs).

import { test, expect, TAGGED, TAGGED_QS, APP_STORE, waitForRows, rowsOf, settle, hide, show, sheetSettled, stopAppStore, ADMIN_KEY } from './fixtures.mjs';
import { COMPUTER_UAS } from '../fixtures/user-agents.mjs';

const MAC = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: COMPUTER_UAS.safari_mac, viewport: { width: 1440, height: 900 } };

const SMALL = 'We’ll email you when it’s on Android, with your 2 free weeks, and maybe once before, to ask if you’d like to try it early. Nothing else.';
const DONE = (email) => `We’ll email ${email} when Parakeet is on Android, with your 2 free weeks.`;

test('tagged visit: the badge, "Android", email, the done state, close paths, leave, summary', async ({ page, harness }) => {
  const { blobs } = harness;
  const apple = await stopAppStore(page);
  await page.goto(TAGGED_QS);

  // pageview
  const [pv] = await waitForRows(blobs, { event: 'pageview' });
  expect(pv.flag).toBe('gate');
  expect(pv.utm_source).toBe(TAGGED.utm_source);
  expect(pv.utm_medium).toBe(TAGGED.utm_medium);
  expect(pv.utm_campaign).toBe(TAGGED.utm_campaign);
  expect(pv.utm_content).toBe(TAGGED.utm_content);
  expect(pv.scr).toBe('375x667');
  expect(pv.wd).toBe(false);
  expect(pv.ua).toContain('iPhone');
  expect(pv.device).toBe('ios');
  expect(pv.inapp).toBe('none');
  expect(pv.vid).toMatch(/^[a-z0-9]{24}$/);
  expect(pv.received).toBe('2026-10-25T12:00:00.000Z');
  const vid = pv.vid;

  // the badge -> an app_store tap row, the App Store page asked for in the same tab
  await page.locator('.cta .badge').click();
  const [tapApp] = await waitForRows(blobs, { event: 'tap', button: 'app_store' });
  expect(tapApp.vid).toBe(vid);
  expect(tapApp.via).toBeUndefined();
  await expect.poll(() => apple.length).toBe(1);
  expect(apple[0]).toEqual({ url: APP_STORE, navigation: true });
  expect(page.url(), 'the test stays on the site').toContain(TAGGED_QS);

  // "Android" -> a tap row, the sheet on its email step
  const android = page.locator('.cta .alt[data-tap="android"]');
  await android.click();
  const [tapAndroid] = await waitForRows(blobs, { event: 'tap', button: 'android' });
  expect(tapAndroid.vid).toBe(vid);
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(page.locator('#step-2')).toBeVisible();
  await expect(page.locator('#email')).toBeFocused();
  await expect(page.locator('#sheet-panel')).toHaveAttribute('aria-labelledby', 'sheet-title-2');
  await sheetSettled(page);

  // bad email -> aria-invalid, no row
  await page.locator('#email').fill('nope');
  await page.locator('#email-form button[type="submit"]').click();
  await expect(page.locator('#email')).toHaveAttribute('aria-invalid', 'true');
  expect((await settle(blobs, { event: 'email' })).length).toBe(0);
  await expect(page.locator('#step-2')).toBeVisible();

  // a good one -> email row with plan android, step 3
  await page.locator('#email').fill('test@example.com');
  await page.locator('#email-form button[type="submit"]').click();
  const [emailRow] = await waitForRows(blobs, { event: 'email' });
  expect(emailRow).toMatchObject({ email: 'test@example.com', plan: 'android', vid, flag: 'gate' });
  await expect(page.locator('#step-3')).toBeVisible();
  await expect(page.locator('#step-2'), 'the done state sits under the email step, as on the boards').toBeVisible();
  await expect(page.locator('#sheet-panel')).toHaveAttribute('aria-labelledby', 'sheet-title-2');
  await expect(page.getByText(DONE('test@example.com'), { exact: true })).toBeVisible();
  await expect(page.locator('#email')).toHaveValue('');
  await expect(page.locator('#email')).toBeDisabled();
  await expect(page.locator('#email-form button[type="submit"]')).toBeDisabled();

  // the close button closes; focus returns to "Android"
  await page.locator('.sheet-x').click();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(android).toBeFocused();

  // Escape closes; reopened, the empty email step
  await android.click();
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(page.locator('#step-2'), 'reopen starts on the email step').toBeVisible();
  await expect(page.locator('#step-3')).toBeHidden();
  await expect(page.locator('#email')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet')).toBeHidden();

  // the backdrop closes (once the sheet has settled; earlier presses are dropped, see the last cases)
  await android.click();
  await sheetSettled(page);
  await page.locator('.sheet-backdrop').click({ position: { x: 12, y: 12 } });
  await expect(page.locator('#sheet')).toBeHidden();

  // hide -> leave row
  await hide(page);
  const [leave] = await waitForRows(blobs, { event: 'leave' });
  expect(leave.vid).toBe(vid);
  expect(typeof leave.seconds).toBe('number');
  expect(leave.seconds).toBeGreaterThanOrEqual(0);
  expect(leave.flag).toBe('gate');

  // the summary the admin reads for this visit
  const out = await harness.admin();
  expect(out.version).toBe(11);
  expect(out.partial).toBe(false);
  expect(out.pending).toEqual([]);
  const tt = out.total.sources.tiktok;
  expect(tt).toMatchObject({
    uniques: 1, pageviews: 1, app_store_taps: 1, app_store_rate: 1, tap_events_app_store: 1,
    android_taps: 1, tap_events_android: 3, android_emails: 1, email_events_android: 1,
    reserve_taps: 0, tap_events_reserve: 0, plan_taps: 0, plan_rate: 0, emails: 0, email_events: 0, seen: 0
  });
  expect(tt.leave.n).toBe(1);
  expect(tt.content.sat24.uniques).toBe(1);
  expect(tt.content.sat24.app_store_taps).toBe(1);
  expect(out.total.blended.uniques).toBe(1);
  expect(out.total.blended.app_store_rate).toBe(1);
  for (const k of ['ours', 'bot', 'prestart']) expect(out.total.excluded[k].uniques, `excluded.${k}`).toBe(0);
  expect(out.total.no_tag.uniques).toBe(0);
  expect(out.days.length).toBe(1);
  expect(out.days[0].day).toBe('2026-10-25');
  expect(out.emails.map((e) => `${e.email} ${e.plan}`)).toEqual(['test@example.com android']);
});

test.describe('a computer at 1440x900', () => {
  test.use(MAC);

  test('the computer\'s "Get it for iPhone" counts as the badge does; the raw CSV lists both app_store rows', async ({ page, harness }) => {
    const { blobs } = harness;
    const apple = await stopAppStore(page);
    await page.goto(TAGGED_QS);
    await waitForRows(blobs, { event: 'pageview' });
    await page.locator('.top-btn[data-tap="app_store"]').click();
    await page.locator('.first-words .badge').click();
    const taps = await waitForRows(blobs, { event: 'tap', button: 'app_store' }, { count: 2 });
    expect(taps.map((r) => r.device), 'a computer\'s rows').toEqual(['other', 'other']);
    await expect.poll(() => apple.length).toBe(2);

    const res = await harness.adminResponse({ table: 'raw', day: '2026-10-25', format: 'csv' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('parakeet-raw-2026-10-25.csv');
    const lines = (await res.text()).split('\r\n');
    const header = lines[0].split(',');
    const buttonIdx = header.indexOf('button');
    const eventIdx = header.indexOf('event');
    const rows = lines.slice(1).filter(Boolean).map((l) => l.split(',')).filter((c) => c[eventIdx] === 'tap');
    expect(rows.map((c) => c[buttonIdx])).toEqual(['app_store', 'app_store']);

    const out = await harness.admin();
    expect(out.total.sources.tiktok).toMatchObject({ uniques: 1, app_store_taps: 1, tap_events_app_store: 2, app_store_rate: 1 });
  });
});

test('only the seconds the page is on the screen count (SITE-22 §5): not a tab in the background, nor a phone that is locked', async ({ page, harness }) => {
  const { blobs } = harness;
  const seconds = () => rowsOf(blobs, { event: 'leave' }).map((r) => r.seconds);
  await page.clock.install({ time: new Date('2026-10-25T10:00:00.000Z') });
  await page.clock.pauseAt(new Date('2026-10-25T10:00:01.000Z'));
  await page.goto(TAGGED_QS);
  await waitForRows(blobs, { event: 'pageview' });
  await page.clock.runFor(12000);
  await hide(page);
  await waitForRows(blobs, { event: 'leave' });
  await page.clock.runFor(3600 * 1000);
  await show(page);
  await page.clock.runFor(5000);
  await hide(page);
  await waitForRows(blobs, { event: 'leave' }, { count: 2 });
  await page.clock.runFor(60000);
  await show(page);
  await hide(page);
  await waitForRows(blobs, { event: 'leave' }, { count: 3 });
  expect(seconds().sort((a, b) => a - b), '12 seconds, an hour away, 5 more, a minute away').toEqual([12, 17, 17]);
  expect((await harness.admin()).total.sources.tiktok.leave).toEqual({ n: 1, avg_seconds: 17 });
});

test('the phone’s own clock put forward or back while the page is looked at changes no seconds', async ({ page, harness }) => {
  const { blobs } = harness;
  await page.clock.install({ time: new Date('2026-10-25T10:00:00.000Z') });
  await page.clock.pauseAt(new Date('2026-10-25T10:00:01.000Z'));
  await page.goto(TAGGED_QS);
  await waitForRows(blobs, { event: 'pageview' });
  await page.clock.runFor(10000);
  await page.clock.setSystemTime(new Date('2026-10-26T10:00:00.000Z'));
  await page.clock.runFor(10000);
  await page.clock.setSystemTime(new Date('2026-10-25T09:00:00.000Z'));
  await hide(page);
  const [leave] = await waitForRows(blobs, { event: 'leave' });
  expect(leave.seconds).toBe(20);
});

test('a page opened behind another tab counts from when it is first looked at, and not at all when it never is', async ({ page, harness }) => {
  const { blobs } = harness;
  await page.clock.install({ time: new Date('2026-10-25T10:00:00.000Z') });
  await page.clock.pauseAt(new Date('2026-10-25T10:00:01.000Z'));
  await page.addInitScript(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); });
  await page.goto(TAGGED_QS);
  await waitForRows(blobs, { event: 'pageview' });
  await page.clock.runFor(300000);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
  await show(page);
  await page.clock.runFor(8000);
  await hide(page);
  const leaves = await waitForRows(blobs, { event: 'leave' });
  await page.waitForTimeout(300);
  expect(rowsOf(blobs, { event: 'leave' }).length, 'no row for the time nobody looked').toBe(1);
  expect(leaves[0].seconds).toBe(8);
});

test('hidden, visible, hidden: one leave per visitor in the summary with the larger seconds', async ({ page, harness }) => {
  const { blobs } = harness;
  await page.goto(TAGGED_QS);
  await waitForRows(blobs, { event: 'pageview' });
  await page.waitForTimeout(1100);
  await hide(page);
  const [first] = await waitForRows(blobs, { event: 'leave' });
  await show(page);
  await page.waitForTimeout(1100);
  await hide(page);
  const leaves = await waitForRows(blobs, { event: 'leave' }, { count: 2 });
  expect(leaves.length).toBe(2);
  // the clock is frozen (same received on both), so the rows are told apart by their seconds
  const seconds = leaves.map((r) => r.seconds).sort((a, b) => a - b);
  expect(seconds[0]).toBe(first.seconds);
  expect(seconds[1], 'the second hide reports more time on the page').toBeGreaterThan(seconds[0]);
  const larger = seconds[1];
  const out = await harness.admin({}, { key: ADMIN_KEY });
  const tt = out.total.sources.tiktok;
  expect(tt.leave.n).toBe(1);
  expect(tt.leave.avg_seconds).toBe(larger);
  expect(tt.uniques).toBe(1);
});

// A double tap on "Android" in the bar: the sheet rises under the same spot, so without the guard the second
// tap would press into the email step. Three gaps, timed from the first tap: at ~60 ms the second tap meets
// the rising sheet, at 250 and 400 ms the settled one. Touch taps at the button's centre, as on a phone.
for (const gap of [60, 250, 400]) {
  test(`double tap on "Android", ${gap} ms apart: the second tap is dropped, the email step stays as it opened`, async ({ page, harness }) => {
    const { blobs } = harness;
    await page.setViewportSize({ width: 375, height: 553 });
    await page.goto(TAGGED_QS);
    await waitForRows(blobs, { event: 'pageview' });
    const box = await page.locator('.cta .alt[data-tap="android"]').boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    const t0 = Date.now();
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(Math.max(0, gap - 40));
    const under = await page.evaluate(([px, py]) => {
      const el = document.elementFromPoint(px, py);
      const sheet = document.getElementById('sheet');
      return { inSheet: !!(el && sheet.contains(el)), what: el ? (el.id || String(el.className)) : '' };
    }, [x, y]);
    expect(under.inSheet, `the second tap lands inside the sheet (on ${under.what})`).toBe(true);
    await page.waitForTimeout(Math.max(0, gap - (Date.now() - t0)));
    await page.touchscreen.tap(x, y);

    await expect(page.locator('#sheet')).toBeVisible();
    await expect(page.locator('#step-2')).toBeVisible();
    await expect(page.locator('#step-3')).toBeHidden();
    await expect(page.locator('#email'), 'the dropped press leaves the focus in the field').toBeFocused();
    await waitForRows(blobs, { event: 'tap', button: 'android' });
    expect(await settle(blobs, { event: 'tap' }, 600), 'one tap row').toHaveLength(1);
    expect(rowsOf(blobs, { event: 'email' })).toEqual([]);
  });
}

test('a backdrop press in the first frames after opening is dropped too: the sheet stays open and consistent', async ({ page, harness }) => {
  const { blobs } = harness;
  await page.goto(TAGGED_QS);
  await waitForRows(blobs, { event: 'pageview' });
  // the second click of a dblclick hits the backdrop (the panel is still off-screen); before the guard it
  // closed the sheet while the pending open frame re-added the class: #sheet.open[hidden]
  await page.locator('.cta .alt[data-tap="android"]').dblclick();
  await page.waitForTimeout(600);
  const state = await page.evaluate(() => {
    const s = document.getElementById('sheet');
    return { open: s.classList.contains('open'), hidden: s.hidden, settled: s.classList.contains('settled') };
  });
  expect(state).toEqual({ open: true, hidden: false, settled: true });
  await expect(page.locator('#step-2')).toBeVisible();
  await expect(page.locator('#email'), 'the dropped press leaves the focus in the field').toBeFocused();
  expect(rowsOf(blobs, { event: 'tap', button: 'android' }).length).toBe(1);

  // settled: the backdrop closes it, and it reopens cleanly
  await sheetSettled(page);
  await page.locator('.sheet-backdrop').click({ position: { x: 12, y: 12 } });
  await expect(page.locator('#sheet')).toBeHidden();
  await page.locator('.cta .alt[data-tap="android"]').click();
  await sheetSettled(page);
  await expect(page.locator('#step-2')).toBeVisible();
});

test('the email step\'s words: its heading, the field, the Send button\'s two looks, the small line and the done line with the two free weeks', async ({ page, harness }) => {
  const { blobs } = harness;
  await page.goto(TAGGED_QS);
  await waitForRows(blobs, { event: 'pageview' });
  await page.locator('.cta .alt[data-tap="android"]').click();
  await sheetSettled(page);
  await expect(page.getByRole('heading', { name: 'Where should we email you?' })).toBeVisible();
  await expect(page.locator('#email')).toHaveAttribute('placeholder', 'Your email address');
  const send = page.locator('#email-form button[type="submit"]');
  await expect(send).toHaveText('Send');
  const fill = () => send.evaluate((b) => getComputedStyle(b).backgroundColor);
  expect(await fill(), 'nothing to send yet: the button looks disabled').toBe('rgba(14, 27, 38, 0.1)');
  await expect(page.getByText(SMALL, { exact: true })).toBeVisible();

  await page.locator('#email').fill('words@example.com');
  expect(await fill()).toBe('rgb(79, 168, 232)');
  await send.click();
  const [row] = await waitForRows(blobs, { event: 'email' });
  expect(row).toMatchObject({ plan: 'android', email: 'words@example.com' });
  await expect(page.locator('#step-3')).toBeVisible();
  await expect(page.getByText(DONE('words@example.com'), { exact: true })).toBeVisible();
  await expect(page.getByText(SMALL, { exact: true }), 'the small print stays under the done message').toBeVisible();
});
