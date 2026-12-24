// The Android form tells the truth (SITE-22 §1). "We'll email …" shows only after the server's yes, its 204. While the
// page waits, Send can't be pressed twice. No yes within 10 seconds, or any other answer: the address stays in the
// field, and the line under it, in the sheet's small text, says that it didn't send, in an alert a screen reader
// reads out. An address the server turns away shakes the field. Sent twice, it's on the list once.
//
// The answers are made up with page.route, which holds or answers /api/event's email rows and lets every other row
// through; the 10 seconds pass on Playwright's clock, so no test waits them out.

import { test, expect, TAGGED_QS, waitForRows, rowsOf, settle, sheetSettled, bbox, expectFocusTrapped } from './fixtures.mjs';
import { COMPUTER_UAS, REAL_UAS } from '../fixtures/user-agents.mjs';

const LINE = 'That didn’t send. Check your connection and try again.';
const DONE = (email) => `We’ll email ${email} when Parakeet is on Android, with your 2 free weeks.`;
const ADDRESS = 'left@example.com';

const field = (page) => page.locator('#email');
const send = (page) => page.locator('#email-form button[type="submit"]');
const line = (page) => page.locator('#not-sent');
const done = (page) => page.locator('#step-3');

// The email rows as they leave the page: `answer(route, n)` answers the n-th (from 1), and the rest go through.
async function answerEmails(page, answer) {
  const sent = [];
  await page.route('**/api/event', async (route) => {
    const row = JSON.parse(route.request().postData() || '{}');
    if (row.event !== 'email') return route.continue();
    sent.push(row);
    return answer(route, sent.length);
  });
  return sent;
}

async function openForm(page, harness, { clock = false } = {}) {
  if (clock) await page.clock.install();
  await page.goto(TAGGED_QS);
  await waitForRows(harness.blobs, { event: 'pageview' });
  await page.locator('[data-tap="android"]:visible').last().click();
  if (clock) await page.clock.runFor(1200);   // the sheet's slide and its settle window
  await sheetSettled(page);
}

async function expectNotSent(page, address = ADDRESS) {
  await expect(line(page)).toBeVisible();
  await expect(line(page)).toHaveText(LINE);
  await expect(field(page), 'the address stays in the field').toHaveValue(address);
  await expect(field(page)).toBeEditable();
  await expect(field(page)).not.toHaveAttribute('aria-invalid', 'true');
  await expect(send(page), 'Send can be pressed again').toBeEnabled();
  await expect(done(page), 'no "We’ll email …"').toBeHidden();
}

async function expectDone(page, address = ADDRESS) {
  await expect(page.getByText(DONE(address), { exact: true })).toBeVisible();
  await expect(line(page)).toBeHidden();
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeDisabled();
  await expect(send(page)).toBeDisabled();
}

test('while the page waits for the yes: no done line, the address stays and can’t be changed, and Send can’t be pressed twice, by a tap or by Enter', async ({ page, harness }) => {
  let answer;
  const sent = await answerEmails(page, (route) => { answer = () => route.continue(); });
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  await send(page).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.length).toBe(1);

  await expect(send(page)).toBeDisabled();
  expect(await send(page).evaluate((b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b).color]), 'Send in its disabled look').toEqual(['rgba(14, 27, 38, 0.1)', 'rgba(14, 27, 38, 0.48)']);
  await expect(send(page), 'the focus stays where it was pressed').toBeFocused();
  await send(page).click({ force: true });
  await send(page).dblclick({ force: true });
  await page.keyboard.press('Enter');
  await field(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('x');
  await page.waitForTimeout(300);
  expect(sent, 'one address on its way').toHaveLength(1);
  await expect(field(page)).toHaveValue(ADDRESS);
  await expect(done(page), 'nothing is said before the yes').toBeHidden();
  await expect(line(page)).toBeHidden();
  expect(rowsOf(harness.blobs, { event: 'email' }), 'nothing stored yet').toEqual([]);
  await expectFocusTrapped(page, ['Close', '#email', 'Send'], 'the sheet while it waits');

  await answer();
  await expectDone(page);
  expect(await settle(harness.blobs, { event: 'email' })).toHaveLength(1);
  expect(sent).toHaveLength(1);
});

// Every answer but the yes. 200 is a page in the answer's place; the 400 is one that isn't about the address.
for (const [name, answer] of [
  ['500', { status: 500, body: '{"error":"internal error"}' }],
  ['503, with the site’s own "not available" page', { status: 503, contentType: 'text/html', body: '<h1>Site not available</h1>' }],
  ['429, too many', { status: 429, body: '' }],
  ['403', { status: 403, body: '{"error":"forbidden"}' }],
  ['400 for something else', { status: 400, body: '{"error":"bad vid"}' }],
  ['200, a page in the answer’s place', { status: 200, contentType: 'text/html', body: '<h1>Welcome to the Wi-Fi</h1>' }]
]) {
  test(`answered ${name}: the address stays, with the line under it, and pressing Send again sends it`, async ({ page, harness }) => {
    const sent = await answerEmails(page, (route, n) => (n === 1 ? route.fulfill(answer) : route.continue()));
    await openForm(page, harness);
    await field(page).fill(ADDRESS);
    await send(page).click();
    await expectNotSent(page);
    await page.waitForTimeout(300);
    expect(sent, 'an answer ends the try').toHaveLength(1);
    expect(rowsOf(harness.blobs, { event: 'email' })).toEqual([]);

    await send(page).click();
    await expectDone(page);
    expect(await settle(harness.blobs, { event: 'email' })).toHaveLength(1);
  });
}

test('no yes within 10 seconds: the line shows at 10 and not before; a yes that comes later still counts while the address is there', async ({ page, harness }) => {
  let late;
  const sent = await answerEmails(page, (route) => { late = () => route.continue(); });
  await openForm(page, harness, { clock: true });
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expect.poll(() => sent.length).toBe(1);
  await page.clock.runFor(9900);
  await expect(line(page)).toBeHidden();
  await expect(send(page)).toBeDisabled();
  await page.clock.runFor(200);
  await expectNotSent(page);
  expect(sent).toHaveLength(1);

  await late();
  await expectDone(page);
});

test('a yes that comes too late changes nothing once the address in the field is another one', async ({ page, harness }) => {
  let late;
  await answerEmails(page, (route, n) => { if (n === 1) late = () => route.continue(); else return route.continue(); });
  await openForm(page, harness, { clock: true });
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expect.poll(() => typeof late).toBe('function');
  await page.clock.runFor(10_000);
  await expectNotSent(page);
  await field(page).fill('other@example.com');
  await late();
  await waitForRows(harness.blobs, { event: 'email', email: ADDRESS });
  await page.waitForTimeout(200);
  await expectNotSent(page, 'other@example.com');
  await send(page).click();
  await expectDone(page, 'other@example.com');
});

test('with no signal: three tries, then the line; back online, Send sends it', async ({ page, context, harness }) => {
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  const tries = [];
  page.on('requestfailed', (req) => { if (/"event":"email"/.test(req.postData() || '')) tries.push(Date.now()); });
  await context.setOffline(true);
  await send(page).click();
  await expectNotSent(page);
  expect(tries).toHaveLength(3);
  await context.setOffline(false);
  await send(page).click();
  await expectDone(page);
  expect(await settle(harness.blobs, { event: 'email' })).toHaveLength(1);
});

test('a connection that drops once is tried again, and the page says nothing until the yes', async ({ page, harness }) => {
  const sent = await answerEmails(page, (route, n) => (n === 1 ? route.abort('connectionreset') : route.continue()));
  await openForm(page, harness);
  await page.evaluate(() => {
    window.__seen = [];
    new MutationObserver(() => window.__seen.push(document.getElementById('not-sent').hidden)).observe(document.getElementById('not-sent'), { attributes: true });
  });
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expectDone(page);
  expect(sent).toHaveLength(2);
  expect(await page.evaluate(() => window.__seen.includes(false)), 'the line never showed').toBe(false);
});

test('an address the server turns away as wrong shakes the field, with no line and no done line', async ({ page, harness }) => {
  await answerEmails(page, (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'bad email' }, null, 2) }));
  await openForm(page, harness);
  await page.evaluate(() => {
    window.__shakes = 0;
    document.getElementById('email').addEventListener('animationstart', (ev) => { if (ev.animationName === 'shake') window.__shakes += 1; });
  });
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  await page.waitForFunction(() => window.__shakes === 1);
  await expect(field(page)).toHaveValue(ADDRESS);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toBeEditable();
  await expect(send(page)).toBeEnabled();
  await expect(line(page)).toBeHidden();
  await expect(done(page)).toBeHidden();
});

test('the real function’s own no for an address it turns away is the one the page shakes at', async ({ page, harness }) => {
  await openForm(page, harness);
  const answer = await page.evaluate(async () => {
    const r = await fetch('/api/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'email', vid: 'a'.repeat(24), email: 'not an address', plan: 'android' }) });
    return [r.status, (await r.text()).includes('"bad email"')];
  });
  expect(answer).toEqual([400, true]);
});

for (const [name, no] of [
  ['a connection that drops', (route) => route.abort('connectionreset')],
  ['a 500', (route) => route.fulfill({ status: 500, body: '' })],
  ['a 429, too many', (route) => route.fulfill({ status: 429, body: '' })]
]) {
  test(`closed while it waits, the address still goes: after ${name} it’s tried again, as every row is`, async ({ page, harness }) => {
    let answer;
    const sent = await answerEmails(page, (route, n) => { if (n === 1) answer = () => no(route); else return route.continue(); });
    await openForm(page, harness);
    await field(page).fill(ADDRESS);
    await send(page).click();
    await expect.poll(() => typeof answer).toBe('function');
    await page.locator('.sheet-x').click();
    await expect(page.locator('#sheet')).toBeHidden();
    await answer();
    await waitForRows(harness.blobs, { event: 'email', email: ADDRESS });
    expect(sent).toHaveLength(2);
    expect((await harness.admin({ table: 'emails' })).emails.map((e) => e.email)).toEqual([ADDRESS]);
  });
}

test('closed while it waits and opened again: the empty form, the late no shows nothing, and the address still goes', async ({ page, harness }) => {
  let answer;
  await answerEmails(page, (route, n) => { if (n === 1) answer = () => route.fulfill({ status: 500, body: '' }); else return route.continue(); });
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expect.poll(() => typeof answer).toBe('function');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet')).toBeHidden();
  await page.locator('.cta [data-tap="android"]:visible').click();
  await sheetSettled(page);
  await answer();
  await waitForRows(harness.blobs, { event: 'email', email: ADDRESS });
  await page.waitForTimeout(300);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeEditable();
  await expect(line(page)).toBeHidden();
  await expect(done(page)).toBeHidden();
});

// Send closes the phone's keyboard, so the sheet drops from under the finger, and the second half of a double tap lands
// beside it. The clock stands still, so the second tap comes in the same instant.
test('a double tap on Send doesn’t close the sheet; half a second later a press beside it does', async ({ page, harness }) => {
  await answerEmails(page, () => {});
  await openForm(page, harness, { clock: true });
  await field(page).fill(ADDRESS);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await send(page).click();
  const beside = () => page.locator('.sheet-backdrop').click({ position: { x: 12, y: 12 } });
  await beside();
  await page.clock.runFor(499);
  await beside();
  await expect(page.locator('#sheet')).toHaveClass(/open/);
  await expect(field(page)).toHaveValue(ADDRESS);
  await page.clock.runFor(1);
  await beside();
  await page.clock.runFor(400);
  await expect(page.locator('#sheet')).toBeHidden();
});

test('after a no, an address the page itself turns away shakes, and the line is gone', async ({ page, harness }) => {
  await answerEmails(page, (route) => route.fulfill({ status: 500, body: '' }));
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expectNotSent(page);
  await field(page).fill('left@example');
  await send(page).click();
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(line(page)).toBeHidden();
});

const focusIn = (page) => page.evaluate(() => (document.getElementById('sheet-panel').contains(document.activeElement) ? document.activeElement.id || document.activeElement.innerText.trim() : 'outside the sheet'));

test('sent with the keyboard’s own key on a phone: the keyboard closes and the focus stays in the sheet', async ({ page, harness }) => {
  await answerEmails(page, (route) => route.fulfill({ status: 500, body: '' }));
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  await field(page).press('Enter');
  expect(await focusIn(page)).toBe('sheet-panel');
  await expectNotSent(page);
  expect(await focusIn(page)).toBe('sheet-panel');
});

test.describe('on a computer', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, userAgent: COMPUTER_UAS.safari_mac });

  test('Enter in the field, and Enter again after a no: the focus waits on Send, and the address goes', async ({ page, harness }) => {
    const sent = await answerEmails(page, (route, n) => (n === 1 ? route.fulfill({ status: 500, body: '' }) : route.continue()));
    await openForm(page, harness);
    await field(page).fill(ADDRESS);
    await field(page).press('Enter');
    expect(await focusIn(page)).toBe('Send');
    await expectNotSent(page);
    expect(sent).toHaveLength(1);
    await page.keyboard.press('Enter');
    await expectDone(page);
    expect(sent).toHaveLength(2);
    expect(await focusIn(page)).toBe('sheet-panel');
  });
});

test('after the line, closing and opening gives the empty form without it', async ({ page, harness }) => {
  await answerEmails(page, (route) => route.fulfill({ status: 500, body: '' }));
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expectNotSent(page);
  await page.locator('.sheet-x').click();
  await expect(page.locator('#sheet')).toBeHidden();
  await page.locator('.cta [data-tap="android"]:visible').click();
  await expect(field(page)).toHaveValue('');
  await expect(line(page)).toBeHidden();
});

test('a browser without fetch keeps to the same: the line on a no, the done line on a yes', async ({ page, harness }) => {
  await page.addInitScript(() => { delete window.fetch; });
  await answerEmails(page, (route, n) => (n === 1 ? route.fulfill({ status: 500, body: '' }) : route.continue()));
  await openForm(page, harness);
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expectNotSent(page);
  await send(page).click();
  await expectDone(page);
  expect(await settle(harness.blobs, { event: 'email' })).toHaveLength(1);
});

test('a page loaded just before SITE-22 went live, which has no line, with the script of today: the sheet opens and the address goes', async ({ page, harness }) => {
  await page.route((url) => url.pathname === '/', async (route) => {
    const old = await route.fetch();
    await route.fulfill({ response: old, body: (await old.text()).replace(/<p[^>]*id="not-sent"[^]*?<\/p>/, '') });
  });
  const sent = await answerEmails(page, (route, n) => (n === 1 ? route.fulfill({ status: 500, body: '' }) : route.continue()));
  await openForm(page, harness);
  await expect(line(page)).toHaveCount(0);
  await field(page).fill(ADDRESS);
  await send(page).click();
  await expect.poll(() => sent.length).toBe(1);
  await expect(send(page), 'after a no, Send can be pressed again').toBeEnabled();
  await expect(done(page)).toBeHidden();
  await send(page).click();
  await expect(page.getByText(DONE(ADDRESS), { exact: true })).toBeVisible();
});

test('sent twice, once with capitals, it’s on the list once', async ({ page, harness }) => {
  await openForm(page, harness);
  for (const address of [ADDRESS, 'Left@Example.com']) {
    await field(page).fill(address);
    await send(page).click();
    await expectDone(page, address);
    harness.clock.advance(60_000);
    await page.locator('.sheet-x').click();
    await expect(page.locator('#sheet')).toBeHidden();
    await page.locator('.cta [data-tap="android"]:visible').click();
    await sheetSettled(page);
  }
  const table = await harness.admin({ table: 'emails' });
  expect(table.emails.map((e) => [e.email, e.plan])).toEqual([[ADDRESS, 'android']]);
});

/* ---------- how it looks and how it's heard, on the smallest phones ---------- */

for (const phone of [
  { name: 'a small iPhone', ua: REAL_UAS.tiktok_ios, viewport: { width: 320, height: 480 } },
  { name: 'an iPhone SE', ua: REAL_UAS.safari_ios, viewport: { width: 375, height: 553 } },
  { name: 'a small Android phone', ua: REAL_UAS.tiktok_android, viewport: { width: 360, height: 560 } }
]) {
  test.describe(`${phone.name}, ${phone.viewport.width}x${phone.viewport.height}`, () => {
    test.use({ userAgent: phone.ua, viewport: phone.viewport });

    test('the line sits between the field and Send in the small print’s look, in an alert, with everything in the window', async ({ page, harness }) => {
      await answerEmails(page, (route) => route.fulfill({ status: 500, body: '' }));
      await openForm(page, harness);
      await field(page).fill(ADDRESS);
      await send(page).click();
      await expectNotSent(page);
      await expect(page.getByRole('alert')).toHaveText(LINE);

      const [f, l, b, small, panel] = await Promise.all(['.field', '#not-sent', '#email-form .btn', '#email-form .sheet-small:last-child', '#sheet-panel'].map((sel) => bbox(page.locator(sel))));
      expect(l.top - f.bottom, '12 under the field').toBeCloseTo(12, 0);
      expect(b.top - l.bottom, 'the button 12 under the line').toBeCloseTo(12, 0);
      expect([l.left, l.right].map(Math.round), 'as wide as the field').toEqual([f.left, f.right].map(Math.round));
      const look = (sel) => page.locator(sel).evaluate((el) => {
        const cs = getComputedStyle(el);
        return [cs.fontSize, cs.lineHeight, cs.fontWeight, cs.color, cs.textAlign];
      });
      expect(await look('#not-sent'), 'the small print’s look').toEqual(await look('#email-form .sheet-small:last-child'));
      expect(panel.top, 'the sheet is whole in the window').toBeGreaterThanOrEqual(0);
      expect(small.bottom).toBeLessThanOrEqual(phone.viewport.height);
      expect(await page.locator('#sheet-panel').evaluate((el) => el.scrollHeight - el.clientHeight), 'nothing to scroll').toBeLessThanOrEqual(0);
    });
  });
}
