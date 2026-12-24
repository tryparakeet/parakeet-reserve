// /admin/app/delete on a phone (parakeet-app's docs/SITE-19-DELETE-ONE-APP-IDS-COUNTS.md §1), with JavaScript off: the
// page's words and buttons from the empty field to "Deleted", the key and the id never in what it asks for or sends on,
// and nothing wider than the phone.

import { test, expect, ADMIN_KEY } from './fixtures.mjs';
import { installId, storeOld, noteRows, note } from '../helpers/beacon.mjs';
import { vid } from '../helpers/rows.mjs';

const ID = installId('the one');
const PATH = `/admin/app/delete?key=${ADMIN_KEY}`;

test.use({ javaScriptEnabled: false, harnessOptions: { now: '2026-12-23T18:30:00.000Z', beaconKey: 'dev' } });

async function seed(blobs) {
  for (const day of ['2026-12-21', '2026-12-22', '2026-12-23']) {
    for (const install of [ID, installId('another')]) {
      const received = `${day}T15:00:00.000Z`;
      await storeOld(blobs, { install, build: 'release', version: '1.1.0', received, notes: [note('open', { first: true }, received), note('list_opened', { week: '2026-12-21' }, received)] });
    }
  }
}

test('Find, then Delete, with a pasted id: the words, one button each time, and only the page\'s own stylesheet asked for, with no referrer', async ({ page, harness }) => {
  await seed(harness.blobs);
  const asked = [];
  page.on('request', (r) => asked.push([r.method(), new URL(r.url()).pathname, r.headers().referer]));
  const fits = async () => expect(await page.locator('body').evaluate((b) => b.getBoundingClientRect().width)).toBeLessThanOrEqual(375);

  await page.goto(PATH);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Delete one person’s counts');
  await expect(page.getByRole('button')).toHaveText(['Find']);
  const field = page.getByLabel('App ID, email address or visitor’s id');
  await field.fill(`  ${ID.toUpperCase()} `);
  await fits();
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.locator('p')).toHaveText([ID, 'This App ID has 6 notes, from Dec 21 to Dec 23, 2026.', 'Delete them? This can’t be undone.']);
  await expect(page.getByRole('button')).toHaveText(['Delete']);
  expect(page.url()).toBe(harness.origin + PATH);
  await fits();
  expect(noteRows(harness.blobs)).toHaveLength(12);

  // the address opened again asks for an id again, and has deleted nothing
  await page.goto(PATH);
  await expect(field).toHaveValue('');
  expect(noteRows(harness.blobs)).toHaveLength(12);

  await field.fill(ID);
  await field.press('Enter');
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('p')).toHaveText(['Deleted: 6 notes. If they still have the app, it keeps counting from now on.']);
  await expect(page.getByRole('button')).toHaveCount(0);
  await fits();
  expect(noteRows(harness.blobs)).toHaveLength(6);

  await page.goto(PATH);
  await field.fill(ID);
  await field.press('Enter');
  await expect(page.locator('p')).toHaveText(['Nothing is kept for this App ID.']);
  await field.fill('not an id');
  await field.press('Enter');
  await expect(page.locator('p')).toHaveText(['That isn’t a whole App ID, an email address or a visitor’s id.']);

  expect([...new Set(asked.map(([, path]) => path))].sort()).toEqual(['/admin/app/delete', '/styles.css']);
  expect(asked.map(([, , referer]) => referer).filter(Boolean)).toEqual([]);
});

test('an email address, then a visitor\'s id (SITE-22 §2): the same Find, then Delete; the address is off the Android list, and the others\' stay', async ({ page, request, harness }) => {
  const [ana, bea] = [vid('ana'), vid('bea')];
  for (const [who, email] of [[ana, 'Ana@example.com'], [bea, 'bea@example.com']]) {
    for (const body of [{ event: 'pageview' }, { event: 'tap', button: 'android' }, { event: 'email', email, plan: 'android' }]) {
      expect((await request.post('/api/event', { data: { vid: who, utm_source: 'tiktok', device: 'android', ...body } })).status()).toBe(204);
    }
  }
  const list = async () => (await harness.admin({ table: 'emails' })).emails.map((e) => e.email);
  expect(await list()).toEqual(['Ana@example.com', 'bea@example.com']);
  const fits = async () => expect(await page.locator('body').evaluate((b) => b.getBoundingClientRect().width)).toBeLessThanOrEqual(375);

  await page.goto(PATH);
  const field = page.getByLabel('App ID, email address or visitor’s id');
  await field.fill(' ana@EXAMPLE.com ');
  await fits();
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.locator('h2')).toHaveText('Email address');
  await expect(page.locator('p')).toHaveText([
    'ana@example.com', 'This address is on the Android list.', 'The visitor who left it has 3 rows, on Dec 23, 2026.', 'Delete them? This can’t be undone.'
  ]);
  await fits();
  expect(await list()).toHaveLength(2);
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('p')).toHaveText(['Deleted: the address and 3 rows. If they open the website again, it counts them from then on.']);
  await fits();
  expect(await list()).toEqual(['bea@example.com']);
  expect(harness.blobs.rows('events').map((r) => r.vid)).toEqual([bea, bea, bea]);

  await page.goto(PATH);
  await field.fill(bea);
  await field.press('Enter');
  await expect(page.locator('h2')).toHaveText('Visitor’s id');
  await expect(page.locator('p')).toHaveText([bea, 'This visitor has 3 rows, on Dec 23, 2026.', 'The address they left for Android goes too.', 'Delete them? This can’t be undone.']);
  await fits();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('p')).toHaveText([
    'Deleted: 1 address and 3 rows. If they open the website again, it counts them from then on.',
    'An address they left more than 90 days ago isn’t tied to their id any more: delete that one by the address.'
  ]);
  await fits();
  expect(await list()).toEqual([]);
  expect(harness.blobs.rows('events')).toEqual([]);

  await page.goto(PATH);
  await field.fill('ana@example.com');
  await field.press('Enter');
  await expect(page.locator('p')).toHaveText(['Nothing is kept for this address.']);
});

test('without the key it is the read\'s 401', async ({ request }) => {
  for (const q of ['', '?key=wrong']) {
    const [res, read] = [await request.get(`/admin/app/delete${q}`), await request.get(`/admin/app${q}`)];
    expect(res.status()).toBe(401);
    expect(await res.text()).toBe(await read.text());
  }
});
