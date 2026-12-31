// The website's counter, in two functions: this file answers /api/event (its config, below), and event-admin.mjs is the
// same handler at /admin.
//   POST /api/event            stores one raw row per event in Netlify Blobs (store "events", key day/hour/id-event)
//   GET  /admin?key=ADMIN_KEY  counts per day: uniques (by vid) per utm_source and blended, App Store taps, reserve taps, plan taps
//                              (plan_rate = plan taps / uniques is the measured number), the Android button's taps
//                              apart from them, a free week's Print and Send, the reservation emails and the Android ones
//                              apart, the video's final state per visitor, time on page. Then the same people by the
//                              utm_campaign of their link, those with no tag by the site they came from, and everybody by
//                              the page (parakeet-app's docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md §4)
//
// Rows are never deduped on write. Closed hours are summarised once (counts and vid lists only, no
// addresses) and cached in the "summaries" store. An address left for Android has a store of its own too,
// "android-emails" (SITE-22 §2), one entry an address, and the email table is read from there; until an old row
// goes, it also shows an address that is only in the rows. Deleting someone on request is
// beacon-delete.mjs's page: the address, their rows, and their id in the summaries.
// Rows and summaries go once they are 90 days old (SITE-22 §3): event-prune.mjs saves each day's totals in
// "day-totals" before, and /admin shows the day from them.
// Rows without utm_source are counted on their own, and visitors with a gate pageview received before GATE_START are
// stored but kept out of the counts. So is a browser that ever opened the test link (utm_campaign=smoke): it is ours, on
// every day, for as long as that visit is kept.
//
// createHandler({ getStore, env, now }) builds the handler with its dependencies injected (the tests pass a
// memory store, an env object and a frozen clock); the default export is the live one. The pure summary
// functions and the allowlists are named exports for the unit tests.

import { getStore as blobStore } from '@netlify/blobs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Gate 0 starts 2026-10-24 12:00 AM CDT (Sat), the earliest possible day 1. A visitor with a gate pageview
// received (server time) before it is excluded for good. It is also part of the per-hour summary cache's
// version (see hourSummary).
export const GATE_START = Date.parse('2026-10-24T05:00:00.000Z');
export const EVENTS = new Set(['pageview', 'tap', 'email', 'video', 'seen', 'leave']);
// android is the Android list's button: an Android phone's one button ("Email me when it's on Android"), and the
// "Android" text button beside Reserve on an iPhone and a computer (SITE-17), counted apart from the reserves
// whatever the device. app_store is Apple's badge and the computer's header button "Get it for iPhone" (SITE-16),
// both opening the App Store page; reserve and the plan taps are still taken from pages a browser kept from
// before launch. print and send are a free week's (SITE-30 §4.4): it was printed, by its button or by the browser's own
// print, and its list was sent or copied.
export const BUTTONS = new Set(['reserve', 'play', 'plan_yearly', 'plan_monthly', 'android', 'app_store', 'print', 'send']);
// The pages that count: those that load app.js (SITE-30 §4.1). A row says which one it's from; any other value, or none, as
// from a page a browser kept, is no page.
export const PAGES = new Set([
  '/', '/about', '/weeks', '/weeks/seven-dinners', '/weeks/no-meat', '/weeks/vegan', '/weeks/lent', '/weeks/dinner-tonight', '/weeks/potatoes-usa'
]);
// How a plan tap happened: the card was pressed, or "Hold my spot" was pressed with the preselected plan.
export const VIAS = new Set(['card', 'hold']);
// The plan chosen when the email was typed in; android is an address left for the day Parakeet is on Android,
// from any device since SITE-17, and is counted apart from the reservations.
export const PLANS = new Set(['yearly', 'monthly', 'android']);
const DEVICES = new Set(['ios', 'android', 'other']);
const INAPPS = new Set(['tiktok', 'instagram', 'facebook', 'none']);
const VIDEO_STATES = new Set(['playing', 'blocked']);
export const VID_RE = /^[a-z0-9]{24}$/;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BODY = 8192;
// The pageview's user agent is stored whole up to this length (app.js slices to the same number): the real
// in-app strings run to about 280 (TikTok iOS) and 360 (TikTok Android) characters with BytedanceWebview
// near the end, and BOT_UA's token can sit past 150 (Google's documented Googlebot-smartphone string), so
// a shorter cap would defeat the bot rule and the raw-ua check.
const UA_MAX = 400;
const COOKIE_MAX_AGE = 90 * 24 * 60 * 60;
const KEEP_DAYS = 90; // the rows and the summaries, as the privacy page says (event-prune.mjs)
// Version of the per-hour summary cache: every change to what a summary counts bumps it. 9 (SITE-17): an
// iPhone's and a computer's Android taps and addresses now arrive and are counted with an Android phone's;
// the counting itself never looked at the device and is unchanged, so 9 only rebuilds every cached hour once.
// 10 (SITE-16): the App Store taps (app_store) get their own visitor set and counter. 11 (SITE-30): Print and Send, the
// pages, the campaigns, where the visits with no tag came from, and the browsers that opened the test link.
export const SUMMARY_VERSION = 11;
// A pageview is a bot's on positive evidence only: wd true (navigator.webdriver), scr 0x0 or 2000x2000, a
// user agent that starts with "Instagram " plus a digit (Meta's link checkers carry the Instagram app's
// network label; every real in-app browser starts "Mozilla/5.0"), see APP_LABEL_UA, or a user agent
// matching BOT_UA ("Bulid/" is TikTok's link checker).
export const BOT_UA = /facebookexternalhit|Facebot|meta-external|Bytespider|TikTokSpider|Googlebot|AdsBot|HeadlessChrome|PhantomJS|Lighthouse|Bulid\//i;
export const APP_LABEL_UA = /^Instagram \d/;
// The addresses left for Android, one entry an address, under its hash: { email, day, utm_source }.
export const ADDRESSES_STORE = 'android-emails';
// What the daily clean-up keeps (event-prune.mjs): each day's totals, under the day, and the report of its last run.
export const TOTALS_STORE = 'day-totals';
export const REPORT_KEY = 'clean-up';
const HOUR_GRACE_MS = 2 * 60 * 1000;
const READ_CONCURRENCY = 32; // rows of one hour
export const HOUR_CONCURRENCY = 4;
const HOUR_STEP = 1000; // rows of an hour summed between two looks at the time
export const READS_AT_ONCE = READ_CONCURRENCY * HOUR_CONCURRENCY; // of rows, whatever their hours, and of all that isn't a row
const HOURS_AT_ONCE = 64; // summed at once: most have a few rows, and a new SUMMARY_VERSION sums every hour there is again
const ADMIN_BUDGET_MS = 8000;
const SITE_ORIGINS = ['https://tryparakeet.netlify.app'];
// Our own site, at each of its addresses and previews, isn't a site somebody came from.
const OUR_HOSTS = /^(?:(?:www\.)?tryparakeet\.app|(?:[a-z0-9-]+--)?tryparakeet\.netlify\.app|localhost|127\.0\.0\.1)$/;
const MOST_NAMES = 50; // sites, and campaigns, of a day: anybody can write anything there, and the rest are one line

// Per-bucket counts. VID_SETS are unique-visitor lists (one entry per vid; they move with the visitor when
// the flags are resolved at read); COUNTERS count rows and stay where the rows were stored. Every button
// has a set and a counter (a unit test checks BUTTONS against both lists). email and n_email are the
// reservation emails; an email with plan android goes to email_android and n_email_android instead.
export const VID_SETS = ['pv', 'tap', 'reserve', 'play', 'plan_yearly', 'plan_monthly', 'android', 'app_store', 'print', 'send', 'email', 'email_android', 'seen', 'video_playing', 'video_blocked'];
export const COUNTERS = ['n_pv', 'n_tap', 'n_tap_reserve', 'n_tap_play', 'n_tap_plan_yearly', 'n_tap_plan_monthly', 'n_tap_android', 'n_tap_app_store', 'n_tap_print', 'n_tap_send', 'n_email', 'n_email_android', 'n_video_playing', 'n_video_blocked'];

export function createHandler({ getStore = blobStore, env = process.env, now = Date.now } = {}) {
  const { store, daysWithRows, keptHours, sumHours, emailRows, readRows, savedTotals } = createReads({ getStore, now });

  async function handler(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');
    // Netlify takes an address in capitals for the function's too, and its limit may not: none of ours has any.
    if (/[A-Z%]/.test(path)) return json({ error: 'not found' }, 404);
    const isAdmin = req.method === 'GET' || path.endsWith('/admin');
    try {
      if (isAdmin) return await admin(req, url);
      if (req.method === 'POST') return await event(req);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: noStore() });
      return json({ error: 'method not allowed' }, 405, { Allow: 'POST' });
    } catch (err) {
      console.error(err);
      return json({ error: 'internal error' }, 500);
    }
  }

  /* ---------------- POST /api/event ---------------- */

  async function event(req) {
    const origin = req.headers.get('origin');
    if (origin && !allowedOrigin(origin)) return json({ error: 'forbidden' }, 403);

    let text;
    try { text = await req.text(); } catch { return json({ error: 'bad body' }, 400); }
    if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
    let data;
    try { data = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return json({ error: 'bad json' }, 400);

    const name = str(data.event, 16);
    if (!EVENTS.has(name)) return json({ error: 'bad event' }, 400);
    const vid = str(data.vid, 64);
    if (!VID_RE.test(vid)) return json({ error: 'bad vid' }, 400);

    const at = new Date(now());
    const received = at.toISOString();
    const row = {
      event: name,
      vid,
      ts: validTs(data.ts) || received,
      received,
      utm_source: clean(data.utm_source, 100),
      utm_medium: clean(data.utm_medium, 100),
      utm_campaign: clean(data.utm_campaign, 100),
      utm_content: clean(data.utm_content, 100),
      device: DEVICES.has(data.device) ? data.device : 'other',
      inapp: INAPPS.has(data.inapp) ? data.inapp : 'none',
      ref: refOrigin(data.ref),
      page: PAGES.has(data.page) ? data.page : ''
    };
    row.flag = flagOf(row);

    if (name === 'pageview') {
      row.ua = clean(data.ua, UA_MAX);
      row.wd = data.wd === true;
      row.scr = clean(data.scr, 12);
    } else if (name === 'email') {
      const email = clean(data.email, 254);
      if (!looksLikeEmail(email)) return json({ error: 'bad email' }, 400);
      row.email = email;
      if (absent(data.plan)) row.plan = '';
      else if (!PLANS.has(data.plan)) return json({ error: 'bad plan' }, 400);
      else row.plan = data.plan;
    } else if (name === 'video') {
      if (!VIDEO_STATES.has(data.video)) return json({ error: 'bad video state' }, 400);
      row.video = data.video;
    } else if (name === 'leave') {
      const s = Number(data.seconds);
      row.seconds = Number.isFinite(s) ? Math.min(Math.max(Math.round(s), 0), 7 * 24 * 3600) : 0;
      // the video's final state rides on the leave beacon ("video_final" is the brief's name for it);
      // anything but a known state is dropped, the seconds still count
      const state = VIDEO_STATES.has(data.video) ? data.video : data.video_final;
      if (VIDEO_STATES.has(state)) row.video = state;
    } else if (name === 'tap') {
      if (!BUTTONS.has(data.button)) return json({ error: 'bad button' }, 400);
      row.button = data.button;
      if (data.button.startsWith('plan_')) {
        if (absent(data.via)) row.via = '';
        else if (!VIAS.has(data.via)) return json({ error: 'bad via' }, 400);
        else row.via = data.via;
      }
    }

    const day = received.slice(0, 10);
    const hour = received.slice(11, 13);
    const key = `${day}/${hour}/${at.getTime()}-${randomBytes(4).toString('hex')}-${name}`;
    const saving = [store('events').setJSON(key, row)];
    // The page says "We'll email …" on this answer (SITE-22 §1), so an address left for Android is in its own store
    // before it goes, and a write that fails is a 500.
    if (row.plan === 'android') saving.push(keepAddress(getStore, { email: row.email, day, utm_source: row.utm_source }));
    await Promise.all(saving);

    return new Response(null, {
      status: 204,
      headers: {
        ...noStore(),
        'Set-Cookie': `pk_v=${vid}; Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=Lax; Secure`
      }
    });
  }

  function allowedOrigin(origin) {
    const allowed = new Set(SITE_ORIGINS);
    for (const v of [env.URL, env.DEPLOY_PRIME_URL, env.DEPLOY_URL]) if (v) allowed.add(v.replace(/\/$/, ''));
    if (allowed.has(origin)) return true;
    try {
      const h = new URL(origin).hostname;
      return h === 'localhost' || h === '127.0.0.1';
    } catch { return false; }
  }

  /* ---------------- GET /admin ---------------- */

  async function admin(req, url) {
    if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405, { Allow: 'GET' });
    const expected = env.ADMIN_KEY;
    if (!expected) return json({ error: 'ADMIN_KEY is not set in the Netlify environment' }, 503);
    if (!safeEqual(url.searchParams.get('key') || '', expected)) return json({ error: 'unauthorized' }, 401);

    const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'json';
    const table = url.searchParams.get('table') || 'summary';
    const only = dayParam(url.searchParams.get('day'));
    const from = only || dayParam(url.searchParams.get('from'));
    const to = only || dayParam(url.searchParams.get('to'));
    const deadline = now() + ADMIN_BUDGET_MS;

    const within = (d) => (!from || d >= from) && (!to || d <= to);

    if (table === 'raw') {
      if (!only) return json({ error: 'table=raw needs day=YYYY-MM-DD' }, 400);
      const read = await readRows(store('events'), await listKeys(store('events'), `${only}/`), deadline);
      read.rows.sort(byReceived);
      const partial = read.failed > 0 || read.skipped > 0;
      if (format === 'csv') return csv(read.rows, RAW_COLUMNS, `parakeet-raw-${only}.csv`, partial);
      return json({ day: only, partial, failed: read.failed, skipped: read.skipped, rows: read.rows }, 200, noStore());
    }

    const rowDays = await daysWithRows();
    const { hours, kept } = await keptHours(rowDays, deadline);
    if (table === 'emails') {
      const { list, partial } = await emailTable(hours, kept, within, deadline);
      if (format === 'csv') return csv(list, EMAIL_COLUMNS, 'parakeet-emails.csv', partial);
      return json({ generated: new Date(now()).toISOString(), partial, emails: list }, 200, noStore());
    }

    // A day over 90 days old is gone, or on its way (event-prune.mjs): its saved totals are all there is of it.
    const saved = await savedTotals();
    const keptDays = rowDays.filter((day) => !saved.days.get(day)?.state);
    const days = [...new Set([...rowDays, ...saved.days.keys()])].filter(within).sort();
    // Who came before the start, and which browsers are ours, is the same on every day, so their ids come from every hour
    // that's kept, those of days outside the requested range too.
    const read = hours.filter((at) => keptDays.includes(at.slice(0, 10)));
    const [emails, { sums, pending }] = await Promise.all([emailTable(hours, kept, within, deadline), sumHours(read, kept, deadline)]);
    const perDay = new Map(keptDays.filter(within).map((day) => [day, newSummary(day, '')]));
    const prestart = new Set();
    const ours = new Set();
    let failed = saved.unread.length;
    for (const at of read) {
      const s = sums.get(at);
      if (!s) continue;
      failed += s.failed || 0;
      for (const v of s.pre) prestart.add(v);
      for (const v of s.own) ours.add(v);
      if (perDay.has(s.day)) mergeSummary(perDay.get(s.day), s);
    }
    // All days: from the first after the last that went, as an older one may be waiting (event-prune.mjs)
    const went = days.filter((day) => saved.days.get(day)?.state).pop() || '';
    const counted = [...perDay.keys()].filter((day) => day > went);
    const total = newSummary('', ''); // with the marks there are now: `known` is for a day that was saved
    for (const day of counted) mergeSummary(total, { ...perDay.get(day), known: null });
    const partial = pending.length > 0 || failed > 0 || emails.partial;

    const out = {
      version: SUMMARY_VERSION,
      gate_start: new Date(GATE_START).toISOString(),
      generated: new Date(now()).toISOString(),
      from: days[0] || null,
      to: days[days.length - 1] || null,
      partial,
      pending,
      clean_up: cleanUpReport(saved, keptDays),
      // a day that is over is shown from its saved totals, and any other from its rows; so is one whose totals count a
      // browser that opened the test link since, until the clean-up has counted it again
      days: days.map((day) => {
        const [totals, rows] = [saved.days.get(day), perDay.get(day)];
        return totals && (!rows || holdsTrue(totals, [rows], ours)) ? pick(totals, DAY_FIELDS) : finalizeDay(rows, prestart, ours);
      }),
      total: { day: 'all', from: counted[0] || null, ...pick(finalizeDay(total, prestart, ours), DAY_FIELDS.slice(1)) },
      emails: emails.list
    };

    if (format === 'csv') return csv(summaryRows(out), SUMMARY_COLUMNS, 'parakeet-summary.csv', partial);
    return json(out, 200, noStore());
  }

  // The email table: every address left for Android once, with the day it first came and that visit's utm_source, from
  // its own store and from the rows; and the reservations from before launch, which are only in the rows. An address in
  // both is there as the clean-up will leave it (keepAddress), so the table is the same before and after a row goes.
  async function emailTable(hours, kept, within, deadline) {
    const addresses = store(ADDRESSES_STORE);
    const [entries, sent] = await Promise.all([
      listKeys(addresses, '').then((keys) => readRows(addresses, keys, deadline, READS_AT_ONCE)),
      emailRows(hours.filter((at) => !kept.has(at) || hasEmail(kept.get(at))), deadline)
    ]);
    const android = new Map(entries.rows.map((e) => [e.email.toLowerCase(), e]));
    const list = [];
    for (const r of sent.rows) {
      const entry = { email: r.email, day: r.received.slice(0, 10), utm_source: r.utm_source };
      if (r.plan !== 'android') { list.push({ ...entry, plan: r.plan }); continue; }
      const there = android.get(r.email.toLowerCase());
      if (!there || entry.day < there.day) android.set(r.email.toLowerCase(), entry);
    }
    for (const entry of android.values()) list.push({ ...entry, plan: 'android' });
    return {
      list: list.filter((e) => within(e.day)).map((e) => pick(e, EMAIL_COLUMNS)).sort(byDay),
      partial: entries.failed + entries.skipped + sent.failed + sent.skipped > 0
    };
  }

  return handler;
}

export default createHandler();

// Netlify reads this from the source when it builds, so it's plain values. A function with a `path` has no other address:
// /.netlify/functions/event is gone, and with it the way around the limit, 120 requests a minute from one address (SITE-22
// §7). The Free plan takes two limits, this and beacon.mjs's, so each is on a function with one path.
export const config = {
  path: '/api/event',
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};

/* ---------------- the stores, as /admin and the clean-up (event-prune.mjs) read them ---------------- */

export function createReads({ getStore, now, logger = console }) {
  const store = (name) => getStore({ name, consistency: 'strong' });
  return { store, daysWithRows, keptHours, sumHours, emailRows, readRows, savedTotals };

  async function daysWithRows() { return (await listDirs(store('events'), '')).filter((d) => DAY_RE.test(d)).sort(); }

  // The hours of these days that have rows ("2026-10-24/06"), and the summaries kept of the closed ones, read together: an
  // hour whose summary is missing, from other code or out of time isn't in `kept`.
  async function keptHours(days, deadline) {
    const hours = (await mapLimit(days, READS_AT_ONCE, async (day) => (await listDirs(store('events'), `${day}/`)).map((hour) => `${day}/${hour}`))).flat().sort();
    const kept = new Map();
    await mapLimit(hours, READS_AT_ONCE, async (at) => {
      if (!hourClosed(at, now()) || now() > deadline) return;
      const s = await store('summaries').get(at, { type: 'json' }).catch(() => null);
      if (isCurrent(s)) kept.set(at, s);
    });
    return { hours, kept };
  }

  // These hours' summaries: the kept ones, and the rest summed now, as many at once as there is room for their rows;
  // `pending` are the hours there was no time for.
  async function sumHours(hours, kept, deadline) {
    const sums = new Map();
    const pending = [];
    const room = roomFor(READS_AT_ONCE);
    await mapLimit(hours, HOURS_AT_ONCE, async (at) => {
      let s = kept.get(at) || null;
      if (!s && now() <= deadline) {
        try {
          s = await sumHour(at, deadline, room);
        } catch (err) {
          logger.error('hour failed', at, err);
          s = { ...newSummary(...at.split('/')), failed: 1 };
        }
      }
      if (s) sums.set(at, s);
      else pending.push(at);
    });
    return { sums, pending: pending.sort() };
  }

  // An hour summed from its rows, and kept once it is closed. An hour too big for the time left is kept as far as it got,
  // with a version nothing takes for whole, and the next read goes on from there; it is null until it is whole.
  async function sumHour(at, deadline, room) {
    const [events, summaries] = [store('events'), store('summaries')];
    const closed = hourClosed(at, now());
    const keep = (s) => (closed && !s.failed ? summaries.setJSON(at, s).catch(() => {}) : null);
    const had = closed ? await summaries.get(at, { type: 'json' }).catch(() => null) : null;
    if (isCurrent(had)) return had; // it couldn't be read a moment ago
    const begun = had && had.v === 0 && had.of === SUMMARY_VERSION && had.gs === GATE_START;
    const { of, upto = '', ...s } = begun ? { ...had, v: SUMMARY_VERSION } : newSummary(...at.split('/'));
    const keys = (await listKeys(events, `${at}/`)).filter((key) => key > upto).sort();
    const reads = Math.min(READ_CONCURRENCY, keys.length);
    await room.take(reads);
    try {
      for (let i = 0; i < keys.length; i += HOUR_STEP) {
        const read = await readRows(events, keys.slice(i, i + HOUR_STEP), deadline);
        if (read.skipped) {
          if (i) await keep({ ...s, v: 0, of: SUMMARY_VERSION, upto: keys[i - 1] });
          return null;
        }
        for (const row of read.rows) addRow(s, row);
        s.failed += read.failed;
      }
    } finally {
      room.give(reads);
    }
    await keep(s);
    return s;
  }

  // The email rows of these hours, oldest first; an hour there was no time to list is counted as skipped.
  async function emailRows(hours, deadline) {
    const events = store('events');
    let skipped = 0;
    const keys = (await mapLimit(hours, READS_AT_ONCE, async (at) => {
      if (now() > deadline) { skipped += 1; return []; }
      return (await listKeys(events, `${at}/`)).filter((key) => [null, 'email'].includes(keyEvent(key)));
    })).flat();
    const read = await readRows(events, keys, deadline, READS_AT_ONCE);
    return { ...read, skipped: read.skipped + skipped, rows: read.rows.filter((r) => r.event === 'email').sort(byReceived) };
  }

  // Reads rows with bounded concurrency, one retry per key, and a deadline; reports what it could not read.
  async function readRows(store, keys, deadline, limit = READ_CONCURRENCY) {
    const out = { rows: [], failed: 0, skipped: 0 };
    await mapLimit(keys, limit, async (key) => {
      if (now() > deadline) { out.skipped += 1; return; }
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const row = await store.get(key, { type: 'json' });
          if (row && typeof row === 'object') out.rows.push(row);
          return;
        } catch (err) {
          if (attempt === 0 && now() <= deadline) continue;
          logger.error('read failed', key.includes('/') ? key : 'an address', err); // never an address's hash
          out.failed += 1;
          return;
        }
      }
    });
    return out;
  }

  // What the clean-up keeps: the days' totals, by day, and the report of its last run; `unread` are the keys that failed.
  async function savedTotals() {
    const days = new Map();
    const unread = [];
    let report = null;
    await mapLimit(await listKeys(store(TOTALS_STORE), ''), READS_AT_ONCE, async (key) => {
      try {
        const value = await store(TOTALS_STORE).get(key, { type: 'json' });
        if (key === REPORT_KEY) report = value;
        else if (value && DAY_RE.test(key)) days.set(key, value);
      } catch (err) {
        logger.error('read failed', `${TOTALS_STORE} ${key}`, err);
        unread.push(key);
      }
    });
    return { days, report, unread };
  }
}

export function flagOf(row) {
  if (row.utm_campaign.toLowerCase() === 'smoke') return 'smoke';
  if (!row.utm_source) return 'no_utm';
  return 'gate';
}

export function keyEvent(key) {
  const m = /-([a-z]+)$/.exec(key);
  return m && EVENTS.has(m[1]) ? m[1] : null;
}

/* ---------------- summaries ---------------- */

export function hourStart(at) { return Date.parse(`${at.replace('/', 'T')}:00:00Z`); }

// An hour ("2026-10-24/06") is closed a little after it ends: a request that started inside it may still be writing.
export function hourClosed(at, nowMs) { return nowMs > hourStart(at) + 3600 * 1000 + HOUR_GRACE_MS; }

// The first day kept at a given time: the UTC date 90 days before. All of every earlier day is more than 90 days old.
export function visitsKeptFrom(nowMs) { return new Date(nowMs - KEEP_DAYS * 24 * 3600 * 1000).toISOString().slice(0, 10); }

// A kept summary counts as this code counts; a new GATE_START rebuilds them all too.
export function isCurrent(s) { return Boolean(s) && s.v === SUMMARY_VERSION && s.gs === GATE_START; }

// Whether a day's saved totals still say what its rows do: they count as this code counts, and none of the day's visitors has
// opened the test link since. That can be on any later day, and every day it came before is counted again (SITE-30 §4.5).
// `summaries` are the day's, by the hour or as one.
export function holdsTrue(totals, summaries, ours) {
  const known = new Set(summaries.flatMap((s) => s.known.own));
  return isCurrent(totals) && summaries.every((s) => [...visitorsIn(s, ours)].every((v) => known.has(v)));
}

// Those of these visitors that a summary has, wherever it holds an id: every row puts its visitor in one of a bucket's lists
// or in its `leave`.
export function visitorsIn(s, vids) {
  const lists = [
    s.pre, s.own, ...Object.values(s.known || {}), Object.keys(s.untagged || {}), ...Object.values(s.campaigns || {}),
    ...Object.values(s.pages || {}).flatMap((p) => Object.values(p)),
    ...Object.values(s.buckets || {}).flatMap((b) => [...[...VID_SETS, 'bots'].map((set) => b[set]), Object.keys(b.leave || {})])
  ];
  const found = new Set();
  for (const list of lists) for (const v of list || []) if (vids.has(v)) found.add(v);
  return found;
}

// Whether any row a summary counts is an email's.
export function hasEmail(s) { return Object.values(s.buckets || {}).some((b) => b.n_email + b.n_email_android > 0); }

export function newSummary(day, hour) {
  return {
    v: SUMMARY_VERSION, gs: GATE_START, day, hour, rows: 0, failed: 0, pre: [], own: [], known: { pre: [], own: [] },
    pages: {}, campaigns: {}, untagged: {}, buckets: Object.create(null)
  };
}

// buckets are keyed by flag|source; leave maps vid -> largest seconds seen (one beacon per hide, cumulative).
// A gate bucket also splits its rows by creative under content["c:" + utm_content] ("c:none" when empty),
// each entry having the same shape as the bucket's own counts. pre lists the vids with a gate pageview
// received before GATE_START, and own those that opened the test link. known, which the clean-up puts with a day's last hour,
// has that day's visitors its totals were saved without: a mark goes 90 days after its own visit, and the days saved with it
// stay as they are, also when they are counted again.
//
// Beside the buckets, for the people a day ends up counting (SITE-30 §4), each by the rows that make somebody a unique (a
// pageview, a tap, an email): pages has, for each page ("" is none), who came to it and who tapped what there; campaigns,
// under "c:" + utm_campaign, who came by a tagged link with it; and untagged, for each vid with no tag, its first page and
// the first site it came from that isn't ours, each with its time.

const NO_PAGE = 'no page';
const PAGE_TAPS = ['app_store', 'print', 'send'];
const COUNTS_AS_SOMEBODY = new Set(['pageview', 'tap', 'email']);

function newPage() {
  return { came: [], ...Object.fromEntries(PAGE_TAPS.map((button) => [button, []])) };
}

function newCounts() {
  const c = {};
  for (const set of VID_SETS) c[set] = [];
  for (const n of COUNTERS) c[n] = 0;
  c.leave = {};
  c.device = { ios: 0, android: 0, other: 0 };
  c.inapp = { tiktok: 0, instagram: 0, facebook: 0, none: 0 };
  return c;
}

export function newBucket() {
  return { ...newCounts(), bots: [], content: {} };
}

function contentKey(row) {
  return 'c:' + (row.utm_content || 'none');
}

function bucketKey(row) {
  const flag = row.flag || flagOf(row);
  const source = flag === 'no_utm' ? '' : String(row.utm_source || '');
  return `${flag}|${encodeSafe(source)}`;
}

function encodeSafe(s) {
  try { return encodeURIComponent(s); } catch { return encodeURIComponent(s.replace(/[\uD800-\uDFFF]/g, '�')); }
}

function splitBucketKey(key) {
  const i = key.indexOf('|');
  let source = key.slice(i + 1);
  try { source = decodeURIComponent(source); } catch { /* keep as is */ }
  return [key.slice(0, i), source];
}

export function addRow(s, row) {
  s.rows += 1;
  const key = bucketKey(row);
  const flag = row.flag || flagOf(row);
  const b = s.buckets[key] || (s.buckets[key] = newBucket());
  addCounts(b, row);
  if (row.event === 'pageview' && isBotPageview(row)) pushUnique(b.bots, row.vid);
  if (flag === 'smoke') pushUnique(s.own, row.vid);
  if (flag === 'gate') {
    const ck = contentKey(row);
    addCounts(b.content[ck] || (b.content[ck] = newCounts()), row);
    if (row.event === 'pageview' && Date.parse(row.received) < GATE_START) pushUnique(s.pre, row.vid);
  }
  if (!COUNTS_AS_SOMEBODY.has(row.event) || !row.vid) return;
  const page = PAGES.has(row.page) ? row.page : '';
  const p = s.pages[page] || (s.pages[page] = newPage());
  pushUnique(p.came, row.vid);
  if (row.event === 'tap' && PAGE_TAPS.includes(row.button)) pushUnique(p[row.button], row.vid);
  if (flag === 'gate') {
    const ck = `c:${row.utm_campaign || 'none'}`;
    pushUnique(s.campaigns[ck] || (s.campaigns[ck] = []), row.vid);
  } else if (flag === 'no_utm') {
    const site = siteOf(row.ref);
    addUntagged(s, row.vid, { page: [row.received, page], ...(site ? { site: [row.received, site] } : {}) });
  }
}

// What a visitor with no tag did first: the earliest by its time, and of two at once the first by name.
function addUntagged(s, vid, seen) {
  const had = s.untagged[vid] || (s.untagged[vid] = {});
  for (const what of Object.keys(seen)) {
    const [a, b] = [had[what], seen[what]];
    if (!a || b[0] < a[0] || (b[0] === a[0] && b[1] < a[1])) had[what] = b;
  }
}

// The site of a referrer's origin, as its name ("google.com"); '' for none, and for our own.
function siteOf(ref) {
  let host = '';
  try { host = new URL(ref).hostname; } catch { return ''; }
  return OUR_HOSTS.test(host) ? '' : host.replace(/^www\./, '');
}

function addCounts(b, row) {
  switch (row.event) {
    case 'pageview':
      pushUnique(b.pv, row.vid); b.n_pv += 1;
      if (b.device[row.device] !== undefined) b.device[row.device] += 1;
      if (b.inapp[row.inapp] !== undefined) b.inapp[row.inapp] += 1;
      break;
    case 'tap':
      pushUnique(b.tap, row.vid); b.n_tap += 1;
      if (BUTTONS.has(row.button)) { pushUnique(b[row.button], row.vid); b['n_tap_' + row.button] += 1; }
      break;
    case 'email':
      if (row.plan === 'android') { pushUnique(b.email_android, row.vid); b.n_email_android += 1; }
      else { pushUnique(b.email, row.vid); b.n_email += 1; }
      break;
    case 'video':
      addVideo(b, row.vid, row.video);
      break;
    case 'seen':
      pushUnique(b.seen, row.vid);
      break;
    case 'leave': {
      const sec = Number(row.seconds) || 0;
      if (row.vid && !(b.leave[row.vid] >= sec)) b.leave[row.vid] = sec;
      addVideo(b, row.vid, row.video); // the final state carried by the leave beacon, when present
      break;
    }
    default:
      break;
  }
}

// One video state per row: the vid joins the state's visitor list, the state's row counter grows.
function addVideo(b, vid, state) {
  if (!VIDEO_STATES.has(state)) return;
  pushUnique(b['video_' + state], vid);
  b['n_video_' + state] += 1;
}

export function isBotPageview(row) {
  const ua = row.ua || '';
  return row.wd === true || row.scr === '0x0' || row.scr === '2000x2000' || APP_LABEL_UA.test(ua) || BOT_UA.test(ua);
}

function mergeCounts(a, b) {
  for (const set of VID_SETS) for (const v of b[set] || []) pushUnique(a[set], v);
  for (const n of COUNTERS) a[n] += b[n] || 0;
  for (const vid of Object.keys(b.leave || {})) if (!(a.leave[vid] >= b.leave[vid])) a.leave[vid] = b.leave[vid];
  for (const k of Object.keys(a.device)) a.device[k] += (b.device && b.device[k]) || 0;
  for (const k of Object.keys(a.inapp)) a.inapp[k] += (b.inapp && b.inapp[k]) || 0;
}

function mergeBucket(a, b) {
  mergeCounts(a, b);
  for (const v of b.bots || []) pushUnique(a.bots, v);
  for (const ck of Object.keys(b.content || {})) mergeCounts(a.content[ck] || (a.content[ck] = newCounts()), b.content[ck]);
}

export function mergeSummary(target, s) {
  if (!s) return;
  target.rows += s.rows || 0;
  target.failed += s.failed || 0;
  for (const v of s.pre || []) pushUnique(target.pre, v);
  for (const v of s.own || []) pushUnique(target.own, v);
  for (const list of ['pre', 'own']) for (const v of (s.known || {})[list] || []) pushUnique(target.known[list], v);
  for (const [page, p] of Object.entries(s.pages || {})) {
    const to = target.pages[page] || (target.pages[page] = newPage());
    for (const list of Object.keys(to)) for (const v of p[list]) pushUnique(to[list], v);
  }
  for (const [ck, vids] of Object.entries(s.campaigns || {})) {
    const to = target.campaigns[ck] || (target.campaigns[ck] = []);
    for (const v of vids) pushUnique(to, v);
  }
  for (const [vid, seen] of Object.entries(s.untagged || {})) addUntagged(target, vid, seen);
  for (const key of Object.keys(s.buckets || {})) {
    if (!target.buckets[key]) target.buckets[key] = newBucket();
    mergeBucket(target.buckets[key], s.buckets[key]);
  }
}

// The same summary with no address and no id in its names. A link's utm tags can say anything, so a source, a creative or a
// campaign with an @ in it, or in the shape of a visitor's id or an App ID, is counted under "other": what is made from this
// stays. So is a site with one of those among its parts, or whose name is an IP address.
export function plainNames(s) {
  const anId = (name) => VID_RE.test(name) || /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(name);
  const plain = (name) => (/@/.test(name) || anId(name) ? 'other' : name);
  const plainSite = (host) => (/@|^\[|^[\d.]+$/.test(host) || host.split('.').some(anId) ? 'other' : host);
  const out = { ...s, buckets: Object.create(null), campaigns: {}, untagged: {} };
  for (const [ck, vids] of Object.entries(s.campaigns)) {
    const name = `c:${plain(ck.slice(2))}`;
    const to = out.campaigns[name] || (out.campaigns[name] = []);
    for (const v of vids) pushUnique(to, v);
  }
  for (const [vid, { page, site }] of Object.entries(s.untagged)) out.untagged[vid] = { page, ...(site ? { site: [site[0], plainSite(site[1])] } : {}) };
  for (const key of Object.keys(s.buckets)) {
    const [flag, source] = splitBucketKey(key);
    const b = { ...s.buckets[key], content: Object.create(null) };
    for (const [ck, counts] of Object.entries(s.buckets[key].content)) {
      const name = `c:${plain(ck.slice(2))}`;
      mergeCounts(b.content[name] || (b.content[name] = newCounts()), counts);
    }
    const name = `${flag}|${encodeSafe(plain(source))}`;
    mergeBucket(out.buckets[name] || (out.buckets[name] = newBucket()), b);
  }
  return out;
}

// The read contract. Per-visitor numbers come from the vid lists, per-row numbers from the counters.
// plan_rate is the measured number of Gate 0. From launch (SITE-16) the App Store taps, app_store_taps and
// app_store_rate (over uniques, as reserve_rate is) and tap_events_app_store, sit beside the reserve and plan
// columns, which stay for the rows from before launch. The Android button's taps (android_taps, tap_events_android)
// and a free week's Print and Send (print_taps and send_taps, and their tap_events) sit beside the reserve taps and never in
// them or in the plan taps; like every button they are in taps and tap_events. emails and email_events are the reservation
// emails only; the Android addresses (plan android, from any device) are android_emails and email_events_android beside
// them, and still make their visitor a unique. video is per visitor and playing wins: a visitor whose clip played on any
// load counts as playing; blocked is the visitors with only blocked loads; both is the overlap. video_events counts the rows
// (about one per load) beside it.
export function finalizeBucket(b) {
  const uniques = uniquesOf(b).size;
  const rate = (n) => (uniques ? Number((n / uniques).toFixed(4)) : 0);
  const planTaps = new Set([...b.plan_yearly, ...b.plan_monthly]).size;
  const playing = new Set(b.video_playing);
  const blockedOnly = b.video_blocked.filter((v) => !playing.has(v)).length;
  return {
    uniques,
    reserve_taps: b.reserve.length,
    reserve_rate: rate(b.reserve.length),
    app_store_taps: b.app_store.length,
    app_store_rate: rate(b.app_store.length),
    android_taps: b.android.length,
    plan_taps: planTaps,
    plan_yearly_taps: b.plan_yearly.length,
    plan_monthly_taps: b.plan_monthly.length,
    plan_rate: rate(planTaps),
    play_taps: b.play.length,
    print_taps: b.print.length,
    send_taps: b.send.length,
    taps: b.tap.length,
    emails: b.email.length,
    android_emails: b.email_android.length,
    pageviews: b.n_pv,
    seen: b.seen.length,
    video: { playing: b.video_playing.length, blocked: blockedOnly, both: b.video_blocked.length - blockedOnly },
    video_events: { playing: b.n_video_playing, blocked: b.n_video_blocked },
    tap_events: b.n_tap,
    tap_events_reserve: b.n_tap_reserve,
    tap_events_app_store: b.n_tap_app_store,
    tap_events_android: b.n_tap_android,
    tap_events_play: b.n_tap_play,
    tap_events_print: b.n_tap_print,
    tap_events_send: b.n_tap_send,
    tap_events_plan_yearly: b.n_tap_plan_yearly,
    tap_events_plan_monthly: b.n_tap_plan_monthly,
    email_events: b.n_email,
    email_events_android: b.n_email_android,
    leave: leaveStats(b.leave),
    device: { ...b.device },
    inapp: { ...b.inapp }
  };
}

function uniquesOf(b) { return new Set([...b.pv, ...b.tap, ...b.email, ...b.email_android]); }

function finalizeSource(b) {
  const content = Object.create(null);
  for (const ck of Object.keys(b.content || {}).sort()) content[ck.slice(2)] = finalizeBucket(b.content[ck]);
  return { ...finalizeBucket(b), content };
}

function leaveStats(map) {
  const values = Object.values(map || {});
  const sum = values.reduce((t, v) => t + v, 0);
  return { n: values.length, avg_seconds: values.length ? Math.round(sum / values.length) : 0 };
}

// Flags are decided per visitor, not per row, in the order bot > ours > prestart > gate > no_utm: first every vid whose
// pageview carried bot evidence goes to the bot bucket with all its rows; every other vid in `ours` (it opened the test link,
// on any day) to ours; every other one in `prestart` (a gate pageview received before GATE_START, on any day) to the
// prestart bucket, with all its rows, rows after the start included. Then a vid with a gate pageview keeps that source for
// its no_utm rows (gate buckets keep each other's vids), and a no_utm vid with no home stays. Unique-vid lists and the
// per-vid leave map move; per-row event counts stay where the rows were stored.
export function resolveVisitors(original, prestart, ours) {
  const buckets = Object.create(null);
  for (const key of Object.keys(original)) buckets[key] = JSON.parse(JSON.stringify(original[key]));
  const keys = Object.keys(buckets).sort();
  const withFlag = (flag) => keys.filter((key) => splitBucketKey(key)[0] === flag);

  const [bot, own, pre] = [newBucket(), newBucket(), newBucket()];
  const botVids = new Set(keys.flatMap((key) => buckets[key].bots));
  for (const key of keys) {
    moveVids(buckets[key], bot, botVids);
    moveVids(buckets[key], own, ours);
    moveVids(buckets[key], pre, prestart);
  }

  const home = Object.create(null); // vid -> the first gate bucket with a pageview of it
  for (const key of withFlag('gate')) for (const v of buckets[key].pv) if (!home[v]) home[v] = key;
  for (const key of withFlag('no_utm')) {
    const b = buckets[key];
    const byTarget = new Map();
    for (const v of [...VID_SETS.flatMap((set) => b[set]), ...Object.keys(b.leave)]) {
      if (!home[v]) continue;
      if (!byTarget.has(home[v])) byTarget.set(home[v], new Set());
      byTarget.get(home[v]).add(v);
    }
    // the untagged rows join the creative of the visitor's gate pageview; with more than one, the first in alphabetical order
    for (const [target, vids] of byTarget) moveVids(b, buckets[target], vids, (v) => homeCreative(buckets[target], v));
  }
  return { buckets, bot, ours: own, prestart: pre };
}

function homeCreative(bucket, vid) {
  for (const ck of Object.keys(bucket.content || {}).sort()) if (setOf(bucket.content[ck].pv).has(vid)) return ck;
  return 'c:none';
}

// Moves vids from one bucket to another: top-level lists and the leave map go to `to`; their entries in
// `from`'s creatives are dropped; when `pick` is given (a gate target) they also join to.content[pick(vid)].
function moveVids(from, to, vids, pick) {
  if (!vids.size) return;
  const sub = (v) => {
    const ck = pick(v);
    return to.content[ck] || (to.content[ck] = newCounts());
  };
  for (const set of [...VID_SETS, 'bots']) {
    const keep = [];
    for (const v of from[set] || []) {
      if (!vids.has(v)) { keep.push(v); continue; }
      pushUnique(to[set], v);
      if (pick && set !== 'bots') pushUnique(sub(v)[set], v);
    }
    from[set] = keep;
  }
  for (const v of Object.keys(from.leave || {})) {
    if (!vids.has(v)) continue;
    if (!(to.leave[v] >= from.leave[v])) to.leave[v] = from.leave[v];
    if (pick) { const c = sub(v); if (!(c.leave[v] >= from.leave[v])) c.leave[v] = from.leave[v]; }
    delete from.leave[v];
  }
  for (const ck of Object.keys(from.content || {})) {
    const c = from.content[ck];
    for (const set of VID_SETS) c[set] = (c[set] || []).filter((v) => !vids.has(v));
    for (const v of Object.keys(c.leave || {})) if (vids.has(v)) delete c.leave[v];
  }
}

// What a day has in /admin, and in its saved totals.
const DAY_FIELDS = ['day', 'rows', 'sources', 'blended', 'campaigns', 'campaigns_beyond_50', 'no_tag', 'pages', 'excluded'];

// `prestart` and `ours` are the ids known from every hour that's kept; the day's own, and those its totals were saved with,
// count too.
export function finalizeDay(s, prestart = [], ours = []) {
  const own = new Set([...ours, ...s.own, ...s.known.own]);
  const early = new Set([...prestart, ...s.known.pre]);
  const resolved = resolveVisitors(s.buckets, early, own);
  const sources = Object.create(null);
  const blended = newBucket();
  const noTag = newBucket();
  for (const [key, b] of Object.entries(resolved.buckets)) {
    const [flag, source] = splitBucketKey(key);
    if (flag === 'gate') {
      sources[source] = finalizeSource(b);
      mergeBucket(blended, b);
    } else {
      mergeBucket(flag === 'smoke' ? resolved.ours : noTag, b);
    }
  }
  const leftOut = new Set([...resolved.bot.bots, ...own, ...early]);
  const counted = (vids) => vids.filter((v) => !leftOut.has(v));
  const [campaigns, campaignsBeyond] = most(Object.entries(s.campaigns).map(([ck, vids]) => [ck.slice(2), counted(vids)]));
  return {
    day: s.day || 'all',
    rows: s.rows,
    sources,
    blended: finalizeBucket(blended),
    campaigns,
    campaigns_beyond_50: campaignsBeyond,
    no_tag: { ...finalizeBucket(noTag), ...cameFrom(s.untagged, uniquesOf(noTag)) },
    pages: finalizePages(s.pages, counted),
    excluded: { ours: finalizeBucket(resolved.ours), bot: finalizeBucket(resolved.bot), prestart: finalizeBucket(resolved.prestart) }
  };
}

// Where the visitors with no tag came from: how many from each site, and how many said none, by the page they landed on.
// A mail app mostly says none.
function cameFrom(untagged, uniques) {
  const sites = Object.create(null);
  const none = Object.create(null);
  for (const v of uniques) {
    const { page, site } = untagged[v];
    const [lists, name] = site ? [sites, site[1]] : [none, page[1] || NO_PAGE];
    (lists[name] || (lists[name] = [])).push(v);
  }
  const [bySite, beyond] = most(Object.entries(sites));
  const [byPage] = most(Object.entries(none));
  return { sites: bySite, sites_beyond_50: beyond, no_site: { uniques: Object.values(none).flat().length, by_page: byPage } };
}

// The visitors of each page and who tapped what there, the pages in PAGES' order.
function finalizePages(pages, counted) {
  const out = {};
  for (const page of [...PAGES, '']) {
    const p = pages[page];
    if (!p || !counted(p.came).length) continue;
    out[page || NO_PAGE] = { uniques: counted(p.came).length, ...Object.fromEntries(PAGE_TAPS.map((button) => [`${button}_taps`, counted(p[button]).length])) };
  }
  return out;
}

// How many visitors each of these names has, the 50 with the most, and how many the others have together.
function most(lists) {
  const ordered = lists.filter(([, vids]) => vids.length).sort(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1));
  const named = Object.create(null);
  for (const [name, vids] of ordered.slice(0, MOST_NAMES)) named[name] = vids.length;
  return [named, new Set(ordered.slice(MOST_NAMES).flatMap(([, vids]) => vids)).size];
}

// What the clean-up did, for /admin: its last run and how many rows it deleted, the first day that still has its rows, and
// the days and rows gone in all. `days_waiting` are the days it couldn't save or delete yet; they keep their rows.
function cleanUpReport({ days, report }, keptDays) {
  const gone = [...days.values()].filter((totals) => totals.state === 'gone');
  return {
    last_run: report ? report.last_run : null,
    last_run_finished: report ? report.finished : null,
    last_run_rows_deleted: report ? report.rows_deleted : null,
    first_day_kept: keptDays[0] || null,
    days_deleted: gone.length,
    rows_deleted: gone.reduce((n, totals) => n + totals.rows, 0),
    days_saved: days.size,
    days_waiting: report ? report.days_waiting : []
  };
}

/* ---------------- CSV ---------------- */

export const RAW_COLUMNS = ['received', 'event', 'vid', 'flag', 'ts', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'device', 'inapp', 'ref', 'page', 'button', 'via', 'email', 'plan', 'video', 'seconds', 'ua', 'wd', 'scr'];
export const EMAIL_COLUMNS = ['day', 'email', 'utm_source', 'plan'];
export const SUMMARY_COLUMNS = ['day', 'scope', 'source', 'content', 'uniques', 'reserve_taps', 'reserve_rate', 'app_store_taps', 'app_store_rate', 'android_taps', 'plan_taps', 'plan_yearly_taps', 'plan_monthly_taps', 'plan_rate', 'play_taps', 'print_taps', 'send_taps', 'taps', 'emails', 'android_emails', 'pageviews', 'seen', 'video_playing', 'video_blocked', 'video_both', 'video_events_playing', 'video_events_blocked', 'tap_events', 'tap_events_reserve', 'tap_events_app_store', 'tap_events_android', 'tap_events_play', 'tap_events_print', 'tap_events_send', 'tap_events_plan_yearly', 'tap_events_plan_monthly', 'email_events', 'email_events_android', 'leave_n', 'leave_avg_seconds', 'ios', 'android', 'other', 'inapp_tiktok', 'inapp_instagram', 'inapp_facebook', 'inapp_none'];

// A line for each source and creative, for the visitors with no tag and for each of the excluded, with all the numbers; then
// one for each campaign, site and page, with the few it has.
export function summaryRows(out) {
  const rows = [];
  const flat = (day, scope, source, content, f) => rows.push({
    day, scope, source, content,
    uniques: f.uniques, reserve_taps: f.reserve_taps, reserve_rate: f.reserve_rate,
    app_store_taps: f.app_store_taps, app_store_rate: f.app_store_rate, android_taps: f.android_taps,
    plan_taps: f.plan_taps, plan_yearly_taps: f.plan_yearly_taps, plan_monthly_taps: f.plan_monthly_taps, plan_rate: f.plan_rate,
    play_taps: f.play_taps, print_taps: f.print_taps, send_taps: f.send_taps, taps: f.taps, emails: f.emails, android_emails: f.android_emails, pageviews: f.pageviews, seen: f.seen,
    video_playing: f.video.playing, video_blocked: f.video.blocked, video_both: f.video.both,
    video_events_playing: f.video_events.playing, video_events_blocked: f.video_events.blocked,
    tap_events: f.tap_events, tap_events_reserve: f.tap_events_reserve,
    tap_events_app_store: f.tap_events_app_store, tap_events_android: f.tap_events_android,
    tap_events_play: f.tap_events_play, tap_events_print: f.tap_events_print, tap_events_send: f.tap_events_send,
    tap_events_plan_yearly: f.tap_events_plan_yearly, tap_events_plan_monthly: f.tap_events_plan_monthly,
    email_events: f.email_events, email_events_android: f.email_events_android,
    leave_n: f.leave.n, leave_avg_seconds: f.leave.avg_seconds,
    ios: f.device.ios, android: f.device.android, other: f.device.other,
    inapp_tiktok: f.inapp.tiktok, inapp_instagram: f.inapp.instagram, inapp_facebook: f.inapp.facebook, inapp_none: f.inapp.none
  });
  // Once a day's rows are gone, the all-days rows say from which day they count, since a person can't be told apart across
  // days any more; there are none when the rows of every day asked for are gone.
  const { from, ...total } = out.total;
  if (from && from !== out.from) total.day = `all from ${from}`;
  for (const d of from || !out.days.length ? [...out.days, total] : out.days) {
    for (const source of Object.keys(d.sources)) {
      flat(d.day, 'gate', source, '', d.sources[source]);
      for (const c of Object.keys(d.sources[source].content)) flat(d.day, 'gate', source, c, d.sources[source].content[c]);
    }
    flat(d.day, 'gate', 'blended', '', d.blended);
    for (const [why, f] of Object.entries(d.excluded)) flat(d.day, 'excluded', why, '', f);
    if (!d.no_tag) continue; // a day that went with the totals of a version before 11 says no more
    flat(d.day, 'no_tag', '', '', d.no_tag);
    const visitors = (scope, uniques) => Object.entries(uniques).forEach(([source, n]) => rows.push({ day: d.day, scope, source, content: '', uniques: n }));
    visitors('campaign', d.campaigns);
    visitors('campaigns_beyond_50', { '': d.campaigns_beyond_50 });
    visitors('no_tag_site', d.no_tag.sites);
    visitors('no_tag_sites_beyond_50', { '': d.no_tag.sites_beyond_50 });
    visitors('no_tag_no_site', d.no_tag.no_site.by_page);
    for (const [source, f] of Object.entries(d.pages)) rows.push({ day: d.day, scope: 'page', source, content: '', ...f });
  }
  return rows;
}

// A file that isn't whole says "partial" in its name and in its last line (SITE-22 §2): the header is seen by no one.
function csv(rows, columns, filename, partial) {
  const lines = [columns.join(',')];
  for (const row of rows) lines.push(columns.map((c) => cell(row[c])).join(','));
  if (partial) lines.push(['partial: some rows are missing. Open it again in a minute.', ...columns.slice(1).map(() => '')].join(','));
  return new Response(lines.join('\r\n') + '\r\n', {
    status: 200,
    headers: {
      ...noStore(),
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${partial ? filename.replace(/\.csv$/, '-partial.csv') : filename}"`,
      'X-Partial': partial ? 'true' : 'false'
    }
  });
}

function cell(value) {
  if (value === undefined || value === null) return '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ---------------- helpers ---------------- */

export async function listDirs(store, prefix) {
  const res = await store.list({ prefix, directories: true });
  return (res.directories || []).map((d) => d.slice(prefix.length).replace(/\/$/, '')).filter(Boolean);
}

export async function listKeys(store, prefix) {
  const res = await store.list({ prefix });
  return (res.blobs || []).map((b) => b.key);
}

// Runs fn over items, at most `limit` at a time; the first error is thrown, once the calls under way are done.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  const errors = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && !errors.length) {
      const i = next++;
      try { out[i] = await fn(items[i], i); } catch (err) { errors.push(err); }
    }
  });
  await Promise.all(workers);
  if (errors.length) throw errors[0];
  return out;
}

// Room for so many at once: take(n) waits until n are free, in the order they asked, and give(n) hands them back. For
// beacon.mjs too.
export function roomFor(size) {
  const line = [];
  let free = size;
  const letIn = () => {
    while (line.length && line[0].n <= free) {
      const { n, go } = line.shift();
      free -= n;
      go();
    }
  };
  return {
    take: (n) => new Promise((go) => { line.push({ n, go }); letIn(); }),
    give: (n) => { free += n; letIn(); }
  };
}

// The key an address has in ADDRESSES_STORE: its hash, so an address is one entry whatever its capitals, and no address
// is in a key.
export function addressKey(email) { return createHash('sha256').update(email.toLowerCase()).digest('hex'); }

// One entry an address: { email, day, utm_source }, the day it first came (UTC, as /admin's) and that visit's source. An
// address already there stays as it is, unless this one came on an earlier day (an old row, copied by the clean-up). It
// comes back once the entry is in the store and throws when it can't be sure: a plain write, since one with onlyIfNew
// answers as if it were written even when the store fails (@netlify/blobs 11.1.4).
export async function keepAddress(getStore, { email, day, utm_source }) {
  const store = getStore({ name: ADDRESSES_STORE, consistency: 'strong' });
  const there = await store.get(addressKey(email), { type: 'json' });
  if (!there || day < there.day) await store.setJSON(addressKey(email), { email, day, utm_source });
}

function byReceived(a, b) { return a.received < b.received ? -1 : a.received > b.received ? 1 : 0; }

function byDay(a, b) {
  const [x, y] = [a, b].map((e) => `${e.day} ${e.email.toLowerCase()}`);
  return x < y ? -1 : x > y ? 1 : 0;
}

// A visitor list's Set, kept beside it, so a look for one visitor takes the same time in a list of 50,000 (SITE-22 §4). It
// is made again when the list was changed elsewhere.
const SETS = new WeakMap();
function setOf(list) {
  let set = SETS.get(list);
  if (!set || set.size !== list.length) SETS.set(list, set = new Set(list));
  return set;
}

function pushUnique(list, v) {
  if (!v || setOf(list).has(v)) return;
  SETS.get(list).add(v);
  list.push(v);
}

function pick(row, columns) {
  const o = {};
  for (const c of columns) if (row[c] !== undefined) o[c] = row[c];
  return o;
}

function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }

// An optional field that was not sent: undefined, null or the empty string.
function absent(v) { return v === undefined || v === null || v === ''; }

function clean(v, max) {
  if (typeof v !== 'string') return '';
  // control characters become spaces; lone surrogates (invalid UTF-16) become U+FFFD so the value is always encodable
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, (m, lead) => (lead || '') + '�')
    .trim().slice(0, max);
}

function refOrigin(v) {
  if (typeof v !== 'string' || !v) return '';
  try {
    const o = new URL(v).origin;
    return o === 'null' ? '' : o.slice(0, 200);
  } catch { return ''; }
}

function validTs(v) {
  if (typeof v !== 'string' || v.length > 40) return '';
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}

export function looksLikeEmail(v) {
  return typeof v === 'string' && v.length >= 3 && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

function dayParam(v) { return typeof v === 'string' && DAY_RE.test(v) ? v : ''; }

function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

function noStore() {
  return { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...noStore(), ...extra }
  });
}
