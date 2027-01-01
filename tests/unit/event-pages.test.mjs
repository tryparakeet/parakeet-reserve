// What the website's counter has learnt with SITE-30 (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §4.1 to
// §4.4): each row's page, where the visits with no tag came from, the campaign in a link, and a free week's Print and Send,
// in /admin and in the day's saved totals, with the same visitors left out as of the other numbers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../../netlify/functions/event.mjs';
import { cleanUp } from '../../netlify/functions/event-prune.mjs';
import { createTestHandler, post, adminGet, SECOND, DAY } from '../helpers/http.mjs';
import { vid } from '../helpers/rows.mjs';
import { installId } from '../helpers/beacon.mjs';
import { BOT_UAS, REAL_UAS } from '../fixtures/user-agents.mjs';

const T0 = '2027-01-05T15:00:00.000Z';
const GOOGLE = 'https://www.google.com/';
const HOME = 'https://tryparakeet.app/';
const WEEK = '/weeks/no-meat';

// A handler, and send(who, event, more): one row of that visitor, ten seconds after the last one.
function counter(t0 = T0) {
  const t = createTestHandler({ t0 });
  t.send = async (who, event, more = {}) => {
    t.clock.advance(10 * SECOND);
    const res = await post(t.handler, { event, vid: vid(who), ...(event === 'pageview' ? { ua: REAL_UAS.safari_ios, scr: '390x844' } : {}), ...more });
    assert.equal(res.status, 204, await res.text());
  };
  t.read = async (params) => { const out = await (await adminGet(t.handler, params)).json(); assert.equal(out.partial, false); return out; };
  t.csv = async () => (await (await adminGet(t.handler, { format: 'csv' })).text()).trim().split('\r\n').map((line) => line.split(','));
  // the totals the clean-up saves the night after, as /admin shows them then
  t.saved = async () => {
    t.clock.advance(2 * DAY);
    await cleanUp({ getStore: t.blobs.getStore, now: t.clock.now, logger: { log() {}, error() {} } });
    const { v, gs, ...totals } = t.blobs.dump(mod.TOTALS_STORE)[T0.slice(0, 10)];
    return totals;
  };
  return t;
}
const page = (uniques, app_store_taps = 0, print_taps = 0, send_taps = 0) => ({ uniques, app_store_taps, print_taps, send_taps });

test('each row keeps its page, one of the nine; any other value, or none, is no page and never refused', async () => {
  const t = counter();
  for (const [i, said] of [...mod.PAGES, undefined, null, '', '/privacy', '/weeks/', '/WEEKS', 'weeks', 7, {}, ['/'], 'x'.repeat(3000)].entries()) await t.send(`p ${i}`, 'pageview', { page: said });
  const pages = t.blobs.rows('events').map((r) => r.page);
  assert.deepEqual([pages.slice(0, 9), new Set(pages.slice(9))], [[...mod.PAGES], new Set([''])]);
  assert.equal(mod.PAGES.size, 9);
  // a tap, a leave, a Print and a Send say theirs too
  for (const [event, more] of [['tap', { button: 'print' }], ['tap', { button: 'send' }], ['tap', { button: 'app_store' }], ['leave', { seconds: 9 }]]) await t.send('p 0', event, { ...more, page: WEEK });
  assert.deepEqual(t.blobs.rows('events').slice(-4).map((r) => [r.event, r.page]), [['tap', WEEK], ['tap', WEEK], ['tap', WEEK], ['leave', WEEK]]);
  const { total } = await t.read();
  assert.equal(total.no_tag.uniques, 20, 'every one is counted');
  assert.deepEqual(total.pages['no page'], page(11));
  assert.deepEqual(total.pages[WEEK], page(2, 1, 1, 1), 'its own visitor, and the home\'s who went on to it');
  assert.deepEqual(Object.keys(total.pages), [...mod.PAGES, 'no page'], 'in the pages\' order');
});

test('visits, App Store taps, Print and Send by page: each visitor once a page, with a tag or without; a stay alone is nobody', async () => {
  const t = counter();
  const link = { utm_source: 'print', utm_campaign: 'no-meat' };
  await t.send('a', 'pageview', { page: '/', ...link });
  await t.send('a', 'pageview', { page: WEEK, ...link });
  await t.send('a', 'pageview', { page: WEEK, ...link });
  await t.send('a', 'tap', { page: WEEK, button: 'print', ...link });
  await t.send('a', 'tap', { page: WEEK, button: 'print', ...link });
  await t.send('b', 'pageview', { page: WEEK });
  await t.send('b', 'tap', { page: WEEK, button: 'send' });
  await t.send('b', 'tap', { page: WEEK, button: 'app_store' });
  await t.send('b', 'pageview', { page: '/about' });
  await t.send('c', 'leave', { page: '/weeks/vegan', seconds: 30 }); // its pageview got lost
  const { total } = await t.read();
  assert.deepEqual(total.pages, { '/': page(1), '/about': page(1), [WEEK]: page(2, 1, 1, 1) });
  // the same taps with the others: by visitor and by row
  const of = (b) => [b.uniques, b.print_taps, b.send_taps, b.app_store_taps, b.taps, b.tap_events_print, b.tap_events_send, b.tap_events];
  assert.deepEqual([of(total.sources.print), of(total.blended), of(total.no_tag)], [[1, 1, 0, 0, 1, 2, 0, 2], [1, 1, 0, 0, 1, 2, 0, 2], [1, 0, 1, 1, 1, 0, 1, 2]]);
});

test('the visits with no tag, by the first site they came from that isn\'t ours; no site is a line of its own, by the page they landed on', async () => {
  const t = counter();
  // from the home to a week: never our own site, at any of its addresses
  for (const [i, own] of [HOME, 'https://www.tryparakeet.app/x', 'https://tryparakeet.netlify.app/', 'https://deploy-preview-31--tryparakeet.netlify.app/', 'http://localhost:8888/', 'http://127.0.0.1:40123/'].entries()) {
    await t.send(`own ${i}`, 'pageview', { page: '/' });
    await t.send(`own ${i}`, 'pageview', { page: WEEK, ref: own });
  }
  // one from Google that went on to a week, and one that came by itself first and from two sites after
  await t.send('google', 'pageview', { page: '/', ref: GOOGLE });
  await t.send('google', 'pageview', { page: WEEK, ref: HOME });
  await t.send('later', 'pageview', { page: '/weeks/lent' });
  await t.send('later', 'pageview', { page: '/', ref: 'https://t.co/abc' });
  await t.send('later', 'pageview', { page: '/', ref: GOOGLE });
  // no site: a mail app's readers land on a week; and one tap whose pageview was lost
  for (const who of ['mail 1', 'mail 2']) await t.send(who, 'pageview', { page: WEEK });
  await t.send('mail 2', 'pageview', { page: '/' });
  await t.send('mail 3', 'tap', { page: '/about', button: 'app_store', ref: '' });
  // a look-alike isn't ours, and neither is somebody else's site on Netlify; what isn't a site is none
  await t.send('fake', 'pageview', { page: '/', ref: 'https://nottryparakeet.app/' });
  await t.send('netlify', 'pageview', { page: '/', ref: 'https://other.netlify.app/' });
  await t.send('odd', 'pageview', { page: '/', ref: 'android-app://com.example.mail/' });
  // with a tag: neither here nor there
  await t.send('tagged', 'pageview', { page: '/', ref: 'https://www.instagram.com/', utm_source: 'instagram' });
  await t.send('google', 'pageview', { page: '/', ref: 'https://www.bing.com/' });

  const { no_tag, excluded } = (await t.read()).total;
  assert.deepEqual(no_tag.sites, { 'google.com': 1, 'nottryparakeet.app': 1, 'other.netlify.app': 1, 't.co': 1 });
  assert.equal(no_tag.sites_beyond_50, 0);
  assert.deepEqual(no_tag.no_site, { uniques: 10, by_page: { '/': 7, '/weeks/no-meat': 2, '/about': 1 } });
  assert.equal(no_tag.uniques, 14);
  assert.deepEqual(Object.keys(excluded), ['ours', 'bot', 'prestart'], 'and they aren\'t among the excluded');
});

test('no tag and no site by day: each day by itself, and the all-days line by the very first page and site', async () => {
  const t = counter();
  await t.send('a', 'pageview', { page: WEEK });
  await t.send('b', 'pageview', { page: WEEK });
  t.clock.advance(DAY);
  await t.send('a', 'pageview', { page: '/' });
  await t.send('b', 'pageview', { page: '/', ref: GOOGLE });
  const { days, total } = await t.read();
  assert.deepEqual(days.map((d) => [d.no_tag.sites, d.no_tag.no_site]), [
    [{}, { uniques: 2, by_page: { [WEEK]: 2 } }],
    [{ 'google.com': 1 }, { uniques: 1, by_page: { '/': 1 } }]
  ]);
  assert.deepEqual([total.no_tag.sites, total.no_tag.no_site], [{ 'google.com': 1 }, { uniques: 1, by_page: { [WEEK]: 1 } }]);
});

test('who comes back with no tag after a link is its source\'s, so they are no longer among those with no tag', async () => {
  const t = counter();
  await t.send('a', 'pageview', { page: '/', utm_source: 'tiktok', utm_campaign: 'jan' });
  await t.send('a', 'pageview', { page: WEEK, ref: GOOGLE });
  const { total } = await t.read();
  assert.deepEqual([total.blended.uniques, total.no_tag.uniques, total.no_tag.sites, total.no_tag.no_site.uniques], [1, 0, {}, 0]);
  assert.deepEqual(total.pages, { '/': page(1), [WEEK]: page(1) }, 'the pages they came to are');
});

test('the visits by a link, by its campaign beside its source', async () => {
  const t = counter();
  await t.send('a', 'pageview', { utm_source: 'print', utm_campaign: 'no-meat' });
  await t.send('b', 'pageview', { utm_source: 'sent', utm_campaign: 'no-meat' });
  await t.send('b', 'pageview', { utm_source: 'sent', utm_campaign: 'lent' });
  await t.send('b', 'tap', { utm_source: 'sent', utm_campaign: 'lent', button: 'app_store' });
  await t.send('c', 'pageview', { utm_source: 'typed' });
  await t.send('d', 'pageview', { utm_campaign: 'vegan' }); // no source: no tag, as ever
  await t.send('e', 'leave', { utm_source: 'print', utm_campaign: 'potatoes-usa', seconds: 5 });
  const { total } = await t.read();
  assert.deepEqual(total.campaigns, { 'no-meat': 2, lent: 1, none: 1 });
  assert.deepEqual([total.campaigns_beyond_50, Object.keys(total.sources)], [0, ['print', 'sent', 'typed']]);
  assert.equal(total.no_tag.uniques, 1);
});

test('50 sites and 50 campaigns a day, the ones with the most visitors; the rest are one line, each visitor in it once', async () => {
  const t = counter();
  for (const n of ['b', 'a']) await t.send(`often ${n}`, 'pageview', { ref: 'https://z.example/' });
  for (let i = 0; i < 53; i++) await t.send(`site ${i}`, 'pageview', { ref: `https://s${String(i).padStart(2, '0')}.example/` });
  for (let i = 0; i < 53; i++) await t.send('one', 'pageview', { utm_source: 'x', utm_campaign: `c${String(i).padStart(2, '0')}` });
  await t.send('two', 'pageview', { utm_source: 'x', utm_campaign: 'c52' });
  const check = (d) => {
    assert.equal(Object.keys(d.no_tag.sites).length, 50);
    assert.deepEqual([Object.entries(d.no_tag.sites)[0], d.no_tag.sites['s48.example'], d.no_tag.sites['s49.example'], d.no_tag.sites_beyond_50], [['z.example', 2], 1, undefined, 4]);
    assert.equal(Object.keys(d.campaigns).length, 50);
    assert.deepEqual([Object.entries(d.campaigns)[0], d.campaigns.c48, d.campaigns.c49, d.campaigns_beyond_50], [['c52', 2], 1, undefined, 1]);
  };
  check((await t.read()).days[0]);
  check(await t.saved());
});

test('bots, ours and those from before the start are left out of the new numbers too, and ours can be read under "ours"', async () => {
  const t = counter('2026-10-23T12:00:00.000Z');
  await t.send('early', 'pageview', { page: '/', utm_source: 'tiktok', utm_campaign: 'gate0' });
  t.clock.set(T0);
  await t.send('ours', 'pageview', { page: '/', utm_source: 'own', utm_campaign: 'smoke' });
  for (const who of ['early', 'ours', 'bot', 'somebody']) {
    const ua = who === 'bot' ? { ua: BOT_UAS.headless_chrome } : {};
    await t.send(who, 'pageview', { page: WEEK, ref: GOOGLE, ...ua });
    await t.send(who, 'pageview', { page: WEEK, utm_source: 'print', utm_campaign: 'no-meat', ...ua });
    for (const button of ['print', 'send', 'app_store']) await t.send(who, 'tap', { page: WEEK, button });
  }
  await t.send('nobody\'s', 'pageview', { page: '/', ref: 'https://t.co/' });
  const check = (d) => {
    assert.deepEqual(d.pages, { '/': page(1), [WEEK]: page(1, 1, 1, 1) });
    assert.deepEqual([d.campaigns, d.no_tag.sites, d.no_tag.no_site.uniques], [{ 'no-meat': 1 }, { 't.co': 1 }, 0]);
    for (const who of ['ours', 'bot', 'prestart']) assert.deepEqual([d.excluded[who].uniques, d.excluded[who].print_taps, d.excluded[who].send_taps, d.excluded[who].app_store_taps], [1, 1, 1, 1], who);
  };
  const { days, total } = await t.read();
  for (const d of [days[1], total]) check(d);
  check(await t.saved());
});

test('what is saved for good: every new number, as /admin showed it, and no address and no id in a site\'s or a campaign\'s name', async () => {
  const t = counter();
  const ID = 'a1b2c3d4e5f6a7b8c9d0e1f2';
  for (const [i, more] of [
    { ref: `https://${ID}.example/` }, { ref: `https://${installId('x')}.example/` }, { ref: 'https://203.0.113.7/' }, { ref: 'https://[2001:db8::7]/' }, { ref: GOOGLE },
    { utm_source: 'sent', utm_campaign: 'someone@example.com' }, { utm_source: 'sent', utm_campaign: ID }, { utm_source: 'sent', utm_campaign: installId('y') }, { utm_source: 'sent', utm_campaign: 'lent' }
  ].entries()) await t.send(`v ${i}`, 'pageview', { page: WEEK, ...more });
  const live = (await t.read()).days[0];
  assert.equal(live.no_tag.sites['[2001:db8::7]'], 1, 'while the rows are there, a name is what the link said');
  const saved = await t.saved();
  assert.deepEqual([saved.no_tag.sites, saved.campaigns], [{ other: 4, 'google.com': 1 }, { other: 3, lent: 1 }]);
  assert.doesNotMatch(JSON.stringify(saved), new RegExp(`@|${ID}|${installId('x')}|${installId('y')}|203\\.|2001:|Mozilla|https?:`));
  const names = ({ no_tag: { sites, ...no_tag }, campaigns, sources, ...d }) => ({ ...d, no_tag });
  assert.deepEqual(names(saved), names(live), 'only the names changed');
  assert.deepEqual((await t.read()).days[0], saved, 'and /admin shows the day from it');
});

test('a site or a campaign named like something in JavaScript is a name like any other', async () => {
  const t = counter();
  for (const name of ['__proto__', 'constructor', 'toString']) {
    await t.send(`site ${name}`, 'pageview', { ref: `https://${name}/` });
    await t.send(`campaign ${name}`, 'pageview', { utm_source: 'x', utm_campaign: name });
  }
  const entries = (o) => Object.entries(o).sort();
  for (const d of [(await t.read()).days[0], await t.saved()]) {
    assert.deepEqual(entries(d.no_tag.sites), [['__proto__', 1], ['constructor', 1], ['tostring', 1]]);
    assert.deepEqual(entries(d.campaigns), [['__proto__', 1], ['constructor', 1], ['toString', 1]]);
  }
});

test('the file has them too: a line for each campaign, site and page, and one for those beyond', async () => {
  const t = counter();
  await t.send('a', 'pageview', { page: WEEK, utm_source: 'print', utm_campaign: '=1+1' });
  await t.send('a', 'tap', { page: WEEK, button: 'print', utm_source: 'print', utm_campaign: '=1+1' });
  await t.send('b', 'pageview', { page: '/', ref: GOOGLE });
  await t.send('c', 'pageview', { page: WEEK });
  const [columns, ...lines] = await t.csv();
  assert.deepEqual(columns, mod.SUMMARY_COLUMNS);
  const day = lines.filter((l) => l[0] === '2027-01-05').map((l) => Object.fromEntries(columns.map((c, i) => [c, l[i]])));
  const [first, second] = ['scope', 'source'].map((c) => day.map((l) => l[c]));
  assert.deepEqual(first.map((scope, i) => `${scope}|${second[i]}`), [
    'gate|print', 'gate|print', 'gate|blended', 'excluded|ours', 'excluded|bot', 'excluded|prestart', 'no_tag|',
    "campaign|'=1+1", 'campaigns_beyond_50|', 'no_tag_site|google.com', 'no_tag_sites_beyond_50|', 'no_tag_no_site|/weeks/no-meat', 'page|/', 'page|/weeks/no-meat'
  ]);
  const line = (scope, source) => day.find((l) => l.scope === scope && l.source === source);
  assert.deepEqual([line('page', WEEK).uniques, line('page', WEEK).print_taps, line('page', WEEK).send_taps, line('page', WEEK).taps], ['2', '1', '0', '']);
  assert.deepEqual([line('gate', 'blended').print_taps, line('gate', 'blended').tap_events_print, line('no_tag', '').uniques, line('no_tag_site', 'google.com').uniques], ['1', '1', '2', '1']);
  for (const l of lines) assert.equal(l.length, columns.length);
});
