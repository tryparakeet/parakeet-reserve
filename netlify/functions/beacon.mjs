// The funnel beacon's receiver and its read, in two functions: this file answers /beacon (its config, below), and
// beacon-admin.mjs is the same handler at /admin/app. The contract is
// parakeet-app's docs/BEACON.md; the briefs are its docs/SITE-01-BEACON.md and, for the leftovers notes and their
// read, docs/SITE-05-LEFTOVERS-NOTES.md; for not_listed and its read, docs/SITE-09-THE-RECEIVER-TAKES-NOT-LISTED.md; for one write a batch, the copies
// left at the door and the read by day, offer and version, docs/SITE-18-A-NAME-THE-APP-ID-AND-A-CLEARER-COUNT.md; for
// shared, the kind of phone and their read, docs/SITE-20-SHARES-ANDROID-PHONES-AND-LIDL.md; for the notes of January's
// version, appstore, the count of what isn't taken and the read of real people, docs/SITE-30-WHAT-THE-COUNTS-PAGE-LEARNS.md.
//   POST /beacon                  the app's notes. The x-beacon-key header must be BEACON_KEY (401); a batch over 64 KB
//                                 or 200 notes, an install that isn't a lowercase UUID, a build that isn't release or
//                                 dev or a phone that isn't iphone or android is turned away (400); a batch with no
//                                 phone comes from an iPhone, since every build before it was one. Each note is checked
//                                 against BEACON.md §3: a note with an unknown name or prop, a missing prop or a value §3 doesn't allow is dropped, never the
//                                 batch, and so is one whose at is more than 90 days back or 1 day ahead. At most 2,000
//                                 notes per install per UTC day are kept. A batch's kept notes are one value in the
//                                 Blobs store "app-events", key day/hour/<ms>-<16 hex>-batch of the time it arrived:
//                                 { install, build, version, phone, received, notes: [{ name, at, props }, ...] },
//                                 with an appstore when the batch says true or false: whether the app is the App
//                                 Store's own build. Any other appstore is read as left out, never a 400. Then 204.
//                                 A batch from before SITE-20 has no phone, and is an iPhone's.
//                                 Before SITE-18 each note was a value of its own, key day/hour/<ms>-<16 hex>-<name>;
//                                 the read takes both (rowsOf).
//   GET  /admin/app?key=ADMIN_KEY BEACON.md §5's numbers from the release rows. An install first seen before LAUNCH_AT
//                                 is a test install and stays under before_launch for good, rows after LAUNCH_AT
//                                 included, as Gate 0 kept its prestart visitors (Umyt, Nov 17); while LAUNCH_AT is
//                                 empty, every install is there. Those two count iPhones alone; android has the same
//                                 two for Android phones. An install's phone is its latest note's. Dev rows are only
//                                 counted, whatever the phone.
//
// A row holds the install, the build, the version, the kind of phone, the note's name, at and props, and the time it
// arrived: never an IP address or a user agent.
//
// iOS often stops the app before it hears the 204, so it sends the batch again. The install's counter in "app-caps" (key
// day/install) is { n, last }: the notes kept that day, for the cap, and a short hash of each note of its last batch
// (noteHash: its name, at and props, and the build that sent it; of a note that was dropped, the note as it came). A note
// whose hash is there is a copy: it is left out and not counted toward the
// cap, and the answer is the same 204. While the day has no counter for the install, yesterday's is looked at, so a copy
// sent across midnight is known. A copy that comes later than that is stored again, and counts once everywhere but in
// by_name and in the count of what was taken and dropped. The counter is written only once the batch is stored, so a note known here is always one that is kept or
// was counted as dropped, and a note the cap turned away is never among them. It is written after the answer, with Netlify's waitUntil, the one
// thing the handler takes from what Netlify passes beside the request.
//
// What isn't taken is counted, since the app never sends it again (SITE-30): the notes that were dropped, and the batches
// refused whole (400; a wrong key isn't counted). Each time it's one value more in "app-events", key day/hour/<16 hex>-lost:
// { day, build, version, phone, appstore } as far as the batch says them, its day the one in Dallas, and dropped, how many
// by reason and by the note's and the prop's name ("value:heard:where": 2), or refused, the reason. Never a value, and no
// App ID, so beacon-delete.mjs has nothing to look for there. Anybody can send anything here, so a name that isn't ours is
// kept only when it looks like one, small letters and _, and only the day's first 20 ("app-caps", key day/names); the
// rest are one line, "?".
//
// Closed hours are summed once into "app-summaries" (key day/hour), and a closed day's hours are folded into one
// summary (key day/day), the way event.mjs keeps closed hours, so a read reads raw rows only for the hours still open.
// A summary keeps facts per install id, so it goes with the rows once 2 years old: prune() deletes both, and the daily
// counters after 2 days, every day from beacon-prune.mjs. A read leaves out any day older than that.
//
// createHandler({ getStore, env, now, logger }) builds the handler with its dependencies injected (the tests pass a
// memory store, an env object, a frozen clock and a quiet logger); the default export is the live one. The allowlists,
// checkNote(), the summary functions, stateOfZip3() and prune() are named exports for the tests and beacon-prune.mjs;
// createSums() and the helpers are for beacon-delete.mjs, which deletes one App ID's counts from the three stores.

import { getStore as blobStore } from '@netlify/blobs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import ZIP3_TABLE from './zip3-states.json' with { type: 'json' };

const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const EVENTS_STORE = 'app-events';
export const SUMMARIES_STORE = 'app-summaries';
export const CAPS_STORE = 'app-caps';

export const MAX_BODY = 64 * 1024; // bytes
export const MAX_NOTES = 200;
export const DAILY_CAP = 2000; // notes kept per install per UTC day
export const AT_BACK_MS = 90 * DAY;
export const AT_AHEAD_MS = DAY;
export const KEEP_YEARS = 2; // rows and summaries (BEACON.md §6)
export const CAP_KEEP_DAYS = 2; // the daily counters: today and yesterday, which the copies need too
export const MOST_NAMES = 20; // names that aren't ours, kept in a day of what was dropped: anybody can send anything
// Version of the hour and day summaries: every change to what a summary keeps bumps it, and the summaries kept are
// summed again from the rows. 2: the leftovers facts (SITE-05); a version-1 summary holds none, so its days are summed
// again from their rows, which are kept 2 years. 3: each offer's earliest trial_started and the latest version
// (SITE-18 §5), summed again the same way. 4: the shares and the kind of phone (SITE-20), summed again
// the same way.
export const SUMMARY_VERSION = 4;

const HOUR_GRACE_MS = 2 * MINUTE;
export const READ_CONCURRENCY = 32;
const WRITE_CONCURRENCY = 16;
const HOUR_CONCURRENCY = 4;
const DAY_CONCURRENCY = 32; // a read loads every kept day summary: about 730 at 2 years
const READ_BUDGET_MS = 8000;
export const PRUNE_BUDGET_MS = 20000; // a scheduled function gets 30 seconds

// BEACON.md §3's values: parakeet-app's NIGHT_IDS, CHAIN_IDS and DIET_IDS (src/state/setupModel.ts) and PlanId
// (src/state/access.ts). CHAIN_IDS is the twelve chains of the app's ENGINE-14, in the app's order (SITE-02);
// Albertsons in Publix's place (SITE-07); and Lidl, last, before the app has it, so none of its notes is lost (SITE-20).
export const NIGHT_IDS = Object.freeze(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
export const CHAIN_IDS = Object.freeze(['walmart', 'kroger', 'target', 'aldi', 'heb', 'sprouts', 'wholefoods', 'traderjoes', 'meijer', 'wegmans', 'hyvee', 'albertsons', 'lidl']);
export const DIET_IDS = Object.freeze(['anything', 'pescatarian', 'vegetarian', 'vegan']);
export const PLAN_IDS = Object.freeze(['yearly', 'monthly']);
export const OFFERS = Object.freeze(['free_week', 'code']);
export const KINDS = Object.freeze(['first', 'this', 'next', 'rebuild']);
export const MARKS = Object.freeze(['up', 'down', 'none']);
export const BUILDS = Object.freeze(['release', 'dev']);
// BEACON.md §4's phone. A batch without one is an iPhone's: every build before SITE-20 was one.
export const PHONES = Object.freeze(['iphone', 'android']);
// How a week's grocery day moved (grocery_day's how): its list's first tick, or a tap in its picker (ENGINE-15).
export const HOWS = Object.freeze(['tick', 'tap']);
// Where a dinner was seen from its recipe's More menu (see_dish's where): its source's own page, or the web (UI-42),
// as parakeet-app's src/state/beaconNotes.ts gives them (its WHERES).
export const WHERES = Object.freeze(['source', 'web']);
// What people don't see on a list (not_listed, BEACON.md §3, Dec 11; SITE-09): the screen its "Don't see yours?" list
// is on, as parakeet-app's src/state/beaconNotes.ts gives them (UI-58 §3).
export const LIST_SCREENS = Object.freeze(['store', 'skip', 'appliance']);
// What was shared (shared's what, SITE-20 §1): a grocery list, or a recipe.
export const SHARED = Object.freeze(['list', 'recipe']);
// How a purchase ended that brought no plan (buy_stopped's how, SITE-30): the store's own sheet was closed, an approval or
// a payment is still going through, or the rest. grocery_day's how is another list (HOWS).
export const STOPS = Object.freeze(['cancelled', 'waiting', 'failed']);
// Where somebody first heard about Parakeet (heard's where, SITE-30), in the order of the app's own page.
export const HEARD_IDS = Object.freeze(['tiktok', 'instagram_facebook', 'youtube', 'app_store', 'friends_family', 'web_email_group', 'reddit', 'other']);
// A store's pick: the 101 ids of UI-58's store list (parakeet-app's docs/UI-58-DONT-SEE-YOURS.md, "The store list"; in
// the app, the store list UI-58 §1 puts in src/state or src/data), or other. The ids never change once shipped.
// Lidl is a chain too (CHAIN_IDS) and stays here, for the apps already out that list it as a store we don't have.
export const WANTED_STORES = Object.freeze([
  // Kroger's other names (19)
  'bakers', 'city_market', 'dillons', 'food_4_less', 'foods_co', 'fred_meyer', 'frys', 'gerbes', 'harris_teeter', 'jay_c',
  'king_soopers', 'marianos', 'metro_market', 'pay_less', 'pick_n_save', 'qfc', 'ralphs', 'ruler_foods', 'smiths',
  // Albertsons' other names (17)
  'acme', 'amigos', 'andronicos', 'balduccis', 'carrs', 'haggen', 'jewel_osco', 'kings', 'market_street', 'pavilions',
  'randalls', 'safeway', 'shaws', 'star_market', 'tom_thumb', 'united_supermarkets', 'vons',
  // big chains we don't price (12)
  'bjs', 'costco', 'food_lion', 'giant_company', 'giant_food', 'hannaford', 'martins', 'publix', 'sams_club', 'shoprite',
  'stop_and_shop', 'winn_dixie',
  // budget chains (15)
  'cardenas', 'dollar_general', 'el_super', 'family_dollar', 'fiesta_mart', 'food_bazaar', 'foodmaxx', 'grocery_outlet',
  'lidl', 'market_basket', 'northgate', 'save_a_lot', 'smart_and_final', 'vallarta', 'winco',
  // regionals and others (38)
  'amazon_fresh', 'bashas', 'big_y', 'brookshire_brothers', 'brookshires', 'c_town', 'coborns', 'cub', 'dierbergs',
  'fareway', 'festival_foods', 'food_city', 'fresh_market', 'fresh_thyme', 'gelsons', 'giant_eagle', 'h_mart', 'harps',
  'homeland', 'iga', 'ingles', 'key_food', 'lowes_foods', 'lucky', 'lunds_byerlys', 'natural_grocers', 'piggly_wiggly',
  'price_chopper', 'raleys', 'ranch_99', 'rouses', 'save_mart', 'schnucks', 'stater_bros', 'super_1', 'tops', 'weis',
  'woodmans'
]);
// An appliance's pick, in UI-58 §1's order, as BEACON.md §3 names them (in the app, src/state/beaconNotes.ts).
export const LIST_APPLIANCES = Object.freeze(['pressure_cooker', 'grill', 'microwave', 'rice_cooker', 'toaster_oven', 'other']);

// BEACON.md §3, note by note: each prop and the kind of value it takes (VALUES below). Every prop is required but
// open's first, which may be left out (read as false), and not_listed's zip3, which NOTE_CHECKS requires on a store
// note and turns away on the others; a budget is null for the cheapest week, and a zip3 may be null.
export const NOTES = deepFreeze({
  open: { first: 'bool?' },
  onboarding_page: { page: 'route' },
  onboarding_done: { chain: 'chain', zip3: 'zip3', people: 'people', nights: 'nights', diet: 'diet', budget: 'budget' },
  week_built: { week: 'week', kind: 'kind', nights: 'nights', total: 'dollars', budget: 'budget', chain: 'chain', zip3: 'zip3', dinners: 'dinners' },
  recipe_opened: { dinner: 'id', week: 'week' },
  see_dish: { dinner: 'id', where: 'where' },
  swap: { week: 'week', night: 'night', from: 'id', to: 'id' },
  thumb: { dinner: 'id', mark: 'mark' },
  hide: { dinner: 'id', on: 'bool' },
  cooked: { dinner: 'id', week: 'week', night: 'night', on: 'bool' },
  list_opened: { week: 'week' },
  list_tick: { week: 'week' },
  price_typed: { item: 'id', chain: 'chain' },
  grocery_day: { week: 'week', how: 'how', day: 'grocery_offset' },
  kitchen_opened: { left: 'left' },
  left_gone: { item: 'id', week: 'week', days_left: 'days', days_in: 'days' },
  left_expired: { item: 'id', week: 'week' },
  paywall_seen: { from: 'route' },
  plans_seen: { from: 'route' },
  trial_started: { plan: 'plan', offer: 'offer' },
  subscribed: { plan: 'plan' },
  restored: { found: 'bool' },
  notifications: { allowed: 'bool' },
  not_listed: { screen: 'list_screen', pick: 'id', zip3: 'zip3?' },
  shared: { what: 'shared', done: 'done' },
  // SITE-30: the app writes these from January's version on, and a note that isn't here is lost for good
  buy_pressed: { plan: 'plan' },
  buy_stopped: { plan: 'plan', how: 'stop' },
  no_prices: {},
  heard: { where: 'heard' }
});

// A recipe or ingredient id (recipes.json, ingredients.json): lowercase letters, digits, _ and -, not starting with _.
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
// A route's name: lowercase letters, digits and _ - / ( ) [ ] +, not starting with _.
const ROUTE_RE = /^[a-z0-9()[\]+\/-][a-z0-9_()[\]+\/-]{0,63}$/;
const ZIP3_RE = /^\d{3}$/;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const HOUR_RE = /^\d{2}$/;
const AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
export const INSTALL_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;

const oneOf = (list) => (v) => list.includes(v);
const isDollars = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000;
const wholeFrom = (least, most) => (v) => Number.isInteger(v) && v >= least && v <= most;
export const VALUES = Object.freeze({
  bool: (v) => typeof v === 'boolean',
  id: (v) => typeof v === 'string' && ID_RE.test(v),
  route: (v) => typeof v === 'string' && ROUTE_RE.test(v),
  week: (v) => isDay(v),
  night: oneOf(NIGHT_IDS),
  chain: oneOf(CHAIN_IDS),
  diet: oneOf(DIET_IDS),
  kind: oneOf(KINDS),
  mark: oneOf(MARKS),
  plan: oneOf(PLAN_IDS),
  offer: oneOf(OFFERS),
  zip3: (v) => v === null || (typeof v === 'string' && ZIP3_RE.test(v)),
  people: (v) => Number.isInteger(v) && v >= 1 && v <= 100,
  nights: (v) => Number.isInteger(v) && v >= 1 && v <= NIGHT_IDS.length,
  dollars: isDollars,
  budget: (v) => v === null || isDollars(v),
  dinners: (v) => Array.isArray(v) && v.length <= NIGHT_IDS.length && v.every((x) => typeof x === 'string' && ID_RE.test(x)),
  // the leftovers notes' values, with the ranges of the app's own allowlist (src/state/beaconNotes.ts, its CHECKS)
  how: oneOf(HOWS),
  grocery_offset: wholeFrom(-14, 6), // days from the week's first day to its grocery day, below 0 before it
  left: wholeFrom(0, 999), // how many items What's left shows
  days: wholeFrom(0, 366), // a leftovers note's whole days, either way: a frozen part keeps for months
  where: oneOf(WHERES), // see_dish's where (src/state/beaconNotes.ts, its WHERES)
  list_screen: oneOf(LIST_SCREENS), // not_listed's screen
  shared: oneOf(SHARED), // shared's what
  done: (v) => v === null || typeof v === 'boolean', // shared's: sent, saved or copied; null when the phone can't tell
  stop: oneOf(STOPS), // buy_stopped's how
  heard: oneOf(HEARD_IDS) // heard's where
});

// The notes whose props are checked together, once each prop is good on its own: a reason the note is dropped, as
// checkNote() gives them, or null. not_listed: its pick is one its screen takes (a store id or other, an item id or
// other, an appliance), and a zip3 comes with a store note only, since only a store's count is by place.
const PICKS = Object.freeze({
  store: (v) => v === 'other' || WANTED_STORES.includes(v),
  skip: (v) => ID_RE.test(v), // an item id, as price_typed's item, or other
  appliance: oneOf(LIST_APPLIANCES)
});
export const NOTE_CHECKS = Object.freeze({
  not_listed: (p) => {
    if (!PICKS[p.screen](p.pick)) return { drop: 'value', prop: 'pick' };
    if (p.screen === 'store' && !Object.hasOwn(p, 'zip3')) return { drop: 'missing', prop: 'zip3' };
    if (p.screen !== 'store' && Object.hasOwn(p, 'zip3')) return { drop: 'prop', prop: 'zip3' };
    return null;
  }
});

// The 50 states, for the states number. DC, the territories and military mail are listed by state but never counted
// as a state.
export const FIFTY_STATES = Object.freeze(['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY']);

// zip3-states.json's ranges, one prefix at a time.
const ZIP3_STATE = new Map();
for (const [first, last, state] of ZIP3_TABLE.ranges) {
  for (let p = Number(first); p <= Number(last); p++) ZIP3_STATE.set(String(p).padStart(3, '0'), state);
}

export function stateOfZip3(zip3) {
  return typeof zip3 === 'string' && ZIP3_STATE.has(zip3) ? ZIP3_STATE.get(zip3) : null;
}

export function createHandler({ getStore = blobStore, env = process.env, now = Date.now, logger = console } = {}) {
  const { daySummaries } = createSums({ now, logger });

  async function handler(req, context) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');
    // Netlify takes an address in capitals for the function's too, and its limit may not: none of ours has any.
    if (/[A-Z%]/.test(path)) return json({ error: 'not found' }, 404);
    const isRead = req.method === 'GET' || path.endsWith('/admin/app');
    try {
      if (isRead) return await read(req, url);
      if (req.method === 'POST') return await receive(req, context);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: noStore() });
      return json({ error: 'method not allowed' }, 405, { Allow: 'POST' });
    } catch (err) {
      logger.error(err);
      return json({ error: 'internal error' }, 500);
    }
  }

  /* ---------------- POST /beacon ---------------- */

  async function receive(req, context) {
    const expected = env.BEACON_KEY;
    if (!expected) return json({ error: 'BEACON_KEY is not set in the Netlify environment' }, 503);
    if (!safeEqual(req.headers.get('x-beacon-key') || '', expected)) return json({ error: 'unauthorized' }, 401);

    const refuse = async (error, data) => {
      await countLost({ ...senderOf(data), refused: error }, context);
      return json({ error }, 400);
    };
    if (Number(req.headers.get('content-length')) > MAX_BODY) return refuse('too large');
    let bytes;
    try { bytes = new Uint8Array(await req.arrayBuffer()); } catch { return refuse('bad body'); }
    if (bytes.byteLength > MAX_BODY) return refuse('too large');
    let data;
    try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { return refuse('bad json'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return refuse('bad json');
    if (typeof data.install !== 'string' || !INSTALL_RE.test(data.install)) return refuse('bad install', data);
    if (!BUILDS.includes(data.build)) return refuse('bad build', data);
    const sender = senderOf(data);
    if (!sender.phone) return refuse('bad phone', data);
    if (!Array.isArray(data.events)) return refuse('bad events', data);
    if (data.events.length > MAX_NOTES) return refuse('too many notes', data);

    const at = now();
    const received = new Date(at).toISOString();
    const day = received.slice(0, 10);
    const hour = received.slice(11, 13);
    const kept = [];
    const lost = []; // [what a dropped note is counted under, its hash]
    for (const raw of data.events) {
      const checked = checkNote(raw, at);
      if (checked.note) kept.push(checked.note);
      else lost.push([dropKey(checked), shortHash([data.build, raw])]);
    }

    let stored = 0;
    let copies = 0;
    const dropped = {};
    if (data.events.length) {
      const caps = getStore({ name: CAPS_STORE, consistency: 'strong' });
      const { used, known } = await countedFor(caps, day, data.install);
      const fresh = kept.filter((note) => !known.has(noteHash(note, data.build)));
      copies = kept.length - fresh.length;
      const notes = fresh.slice(0, Math.max(0, DAILY_CAP - used));
      if (notes.length) {
        const events = getStore({ name: EVENTS_STORE, consistency: 'strong' });
        // a write that fails is a 500: the app keeps the batch and sends it again
        await events.setJSON(
          `${day}/${hour}/${at}-${randomBytes(8).toString('hex')}-batch`,
          { install: data.install, ...sender, received, notes }
        );
        stored = notes.length;
      }
      const missed = lost.filter(([, hash]) => !known.has(hash));
      for (const [key] of missed) count(dropped, key);
      if (fresh.length > notes.length) dropped.cap = fresh.length - notes.length;
      if (notes.length || missed.length) {
        const turnedAway = new Set(fresh.slice(notes.length));
        const last = kept.filter((note) => !turnedAway.has(note)).map((note) => noteHash(note, data.build));
        const counting = caps.setJSON(`${day}/${data.install}`, { n: used + notes.length, last: [...last, ...lost.map(([, hash]) => hash)] });
        if (context && typeof context.waitUntil === 'function') {
          // the answer doesn't wait for the counter; one that isn't written only lets a copy be stored again
          context.waitUntil(counting.catch((err) => logger.error('beacon: the counter was not written', err)));
        } else {
          await counting;
        }
      }
    }
    if (Object.keys(dropped).length) {
      // Netlify's function log shows why notes were dropped (reasons, names and props, never a value), so a note the
      // app and this file disagree on is seen there too.
      logger.log(`beacon: kept ${stored} of ${data.events.length} (${data.build})${copies ? `, ${copies} stored before` : ''}; dropped ${JSON.stringify(sorted(dropped))}`);
      await countLost({ ...sender, dropped }, context);
    }
    return new Response(null, { status: 204, headers: noStore() });
  }

  // What wasn't taken: a batch's dropped notes, or a batch refused whole, whose notes the app throws away too. Each is a
  // value of its own beside the batches, by the day in Dallas and what the batch says of its app and phone: no App ID is
  // in it, nor the minute it came. The names that aren't ours are held to the day's list in "app-caps". The answer doesn't
  // wait for any of it, and is the same when it can't be written.
  async function countLost(what, context) {
    const at = now();
    const day = dayInDallas(at);
    const key = `${new Date(at).toISOString().slice(0, 13).replace('T', '/')}/${randomBytes(8).toString('hex')}-lost`;
    const counting = (async () => {
      const value = { day, ...what };
      const caps = getStore({ name: CAPS_STORE, consistency: 'strong' });
      let names = [];
      let before = 0;
      if (Object.keys(what.dropped || {}).some(strangerIn)) {
        const kept = await twice(() => caps.get(`${day}/names`, { type: 'json' }));
        if (Array.isArray(kept)) names = kept;
        before = names.length;
        value.dropped = keepNames(what.dropped, names);
      }
      await twice(() => getStore({ name: EVENTS_STORE, consistency: 'strong' }).setJSON(key, value));
      if (names.length > before) await twice(() => caps.setJSON(`${day}/names`, names));
    })().catch((err) => logger.error('beacon: what was not taken was not counted', err));
    if (context && typeof context.waitUntil === 'function') context.waitUntil(counting);
    else await counting;
  }

  // The install's counter for the day: how many of its notes are kept, and the hashes of its last batch's notes, which
  // are yesterday's while the day has none. A counter that can't be read counts as none.
  async function countedFor(caps, day, install) {
    const get = (d) => caps.get(`${d}/${install}`, { type: 'json' }).catch(() => null);
    const today = await get(day);
    const from = today || await get(dayBefore(day));
    return {
      used: today && Number.isInteger(today.n) && today.n > 0 ? today.n : 0,
      known: new Set(from && Array.isArray(from.last) ? from.last : [])
    };
  }

  /* ---------------- GET /admin/app ---------------- */

  async function read(req, url) {
    if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405, { Allow: 'GET' });
    const expected = env.ADMIN_KEY;
    if (!expected) return json({ error: 'ADMIN_KEY is not set in the Netlify environment' }, 503);
    if (!safeEqual(url.searchParams.get('key') || '', expected)) return json({ error: 'unauthorized' }, 401);
    const launch = launchAt(env.LAUNCH_AT);
    if (launch.error) return json({ error: launch.error }, 503);

    const deadline = now() + READ_BUDGET_MS;
    const events = getStore({ name: EVENTS_STORE, consistency: 'strong' });
    const summaries = getStore({ name: SUMMARIES_STORE, consistency: 'strong' });
    const from = keptFrom(now());
    const days = (await listDirs(events, '')).filter((d) => DAY_RE.test(d) && d >= from).sort();
    const pending = [];
    const total = newSummary();
    for (const s of await daySummaries(events, summaries, days, deadline, pending)) mergeSummary(total, s);

    return json({
      version: SUMMARY_VERSION,
      generated: new Date(now()).toISOString(),
      launch_at: launch.at === null ? null : new Date(launch.at).toISOString(),
      partial: pending.length > 0 || total.failed > 0,
      pending: pending.sort(),
      ...finalizeRead(total, { launchAt: launch.at, now: now() })
    }, 200, noStore());
  }

  return handler;
}

// The days' summaries, for the read and for beacon-delete.mjs, which finds an App ID in them.
export function createSums({ now, logger }) {
  // Each day's summary: a closed day's own when it was kept, else its hours, summed (and kept once the day is closed
  // and every hour was read).
  async function daySummaries(events, summaries, days, deadline, pending) {
    const out = [];
    const closedDays = days.filter((d) => isClosed(`${d}T00:00:00Z`, DAY));
    const { out: kept } = await mapLimit(closedDays, DAY_CONCURRENCY, (d) => summaries.get(`${d}/day`, { type: 'json' }).catch(() => null));
    const done = new Set();
    closedDays.forEach((d, i) => {
      if (kept[i] && kept[i].v === SUMMARY_VERSION) { out.push(kept[i]); done.add(d); }
    });
    for (const day of days) {
      if (done.has(day)) continue;
      if (now() > deadline) { pending.push(day); continue; }
      out.push(await daySummary(events, summaries, day, deadline, pending));
    }
    return out;
  }

  async function daySummary(events, summaries, day, deadline, pending) {
    const hours = (await listDirs(events, `${day}/`)).filter((h) => HOUR_RE.test(h)).sort();
    const merged = newSummary(day, '');
    let whole = true;
    const { out: parts } = await mapLimit(hours, HOUR_CONCURRENCY, async (hour) => {
      if (now() > deadline) { pending.push(`${day}/${hour}`); whole = false; return null; }
      try {
        const s = await hourSummary(events, summaries, day, hour, deadline);
        if (s.skipped) { pending.push(`${day}/${hour}`); whole = false; }
        return s;
      } catch (err) {
        logger.error('hour failed', day, hour, err);
        const s = newSummary(day, hour);
        s.failed = 1;
        return s;
      }
    });
    for (const s of parts) if (s) mergeSummary(merged, s);
    if (whole && merged.failed === 0 && isClosed(`${day}T00:00:00Z`, DAY)) await summaries.setJSON(`${day}/day`, merged).catch(() => {});
    return merged;
  }

  async function hourSummary(events, summaries, day, hour, deadline) {
    const key = `${day}/${hour}`;
    const closed = isClosed(`${day}T${hour}:00:00Z`, HOUR);
    if (closed) {
      const kept = await summaries.get(key, { type: 'json' }).catch(() => null);
      if (kept && kept.v === SUMMARY_VERSION) return kept;
    }
    const keys = await listKeys(events, `${key}/`);
    const got = await readRows(events, keys, deadline);
    const s = newSummary(day, hour);
    for (const row of got.rows) addRow(s, row);
    s.failed = got.failed;
    if (got.skipped) s.skipped = got.skipped;
    if (closed && got.failed === 0 && got.skipped === 0) await summaries.setJSON(key, s).catch(() => {});
    return s;
  }

  // Reads the rows under each key (rowsOf) with bounded concurrency, one retry per key, and the read's deadline; reports what it could not read.
  async function readRows(store, keys, deadline) {
    const got = { rows: [], failed: 0, skipped: 0 };
    await mapLimit(keys, READ_CONCURRENCY, async (key) => {
      if (now() > deadline) { got.skipped += 1; return; }
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          got.rows.push(...rowsOf(await store.get(key, { type: 'json' })));
          return;
        } catch (err) {
          if (attempt === 1) { logger.error('read failed', key, err); got.failed += 1; }
        }
      }
    });
    return got;
  }

  // An hour or a day is closed a little after it ends: a request that started inside it may still be writing.
  function isClosed(startIso, length) {
    const start = Date.parse(startIso);
    return Number.isFinite(start) && now() > start + length + HOUR_GRACE_MS;
  }

  return { daySummaries, isClosed };
}

export default createHandler();

// Netlify reads this from the source when it builds, so it's plain values. A function with a `path` has no other address:
// /.netlify/functions/beacon is gone, and with it the way around the limit, 120 requests a minute from one address
// (parakeet-app's docs/SITE-22-THE-HUNTS-FIXES.md §7). Over it Netlify answers 429, and the app keeps its notes for its
// next chance. event.mjs has the other of the Free plan's two limits.
export const config = {
  path: '/beacon',
  rateLimit: { windowLimit: 120, windowSize: 60, aggregateBy: ['ip', 'domain'] }
};

/* ---------------- the notes ---------------- */

// What a batch says of its app and its phone, each only in our own words: '' for what it doesn't say, and an appstore
// only when it is true or false, since anything else is read as left out (BEACON.md §4). A batch with no phone comes from
// an iPhone: every build before SITE-20 was one.
function senderOf(data) {
  if (!data) return { build: '', version: '', phone: '' };
  const { build, version, phone = 'iphone', appstore } = data;
  return {
    build: BUILDS.includes(build) ? build : '',
    version: typeof version === 'string' && VERSION_RE.test(version) ? version : '',
    phone: PHONES.includes(phone) ? phone : '',
    ...(typeof appstore === 'boolean' ? { appstore } : {})
  };
}

// One note against §3 and the time the batch arrived: { note } with only §3's props, or { drop, name, prop } with
// the reason it was dropped. A name §3 doesn't have is handed over as it came: dropKey() says how it's kept.
export function checkNote(raw, receivedMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { drop: 'shape' };
  const name = raw.name;
  if (typeof name !== 'string' || !Object.hasOwn(NOTES, name)) return { drop: 'name', name: typeof name === 'string' ? name : '' };
  // Date.parse rolls a day that doesn't exist (Feb 30) into the next month, so the date is checked as a day first
  const t = typeof raw.at === 'string' && AT_RE.test(raw.at) && isDay(raw.at.slice(0, 10)) ? Date.parse(raw.at) : NaN;
  if (!Number.isFinite(t)) return { drop: 'at', name };
  if (t < receivedMs - AT_BACK_MS || t > receivedMs + AT_AHEAD_MS) return { drop: 'when', name };
  const given = raw.props === undefined || raw.props === null ? {} : raw.props;
  if (typeof given !== 'object' || Array.isArray(given)) return { drop: 'props', name };
  const spec = NOTES[name];
  for (const key of Object.keys(given)) if (!Object.hasOwn(spec, key)) return { drop: 'prop', name, prop: key };
  const props = {};
  for (const [key, kind] of Object.entries(spec)) {
    const optional = kind.endsWith('?');
    if (!Object.hasOwn(given, key)) {
      if (optional) continue;
      return { drop: 'missing', name, prop: key };
    }
    if (!VALUES[optional ? kind.slice(0, -1) : kind](given[key])) return { drop: 'value', name, prop: key };
    props[key] = Array.isArray(given[key]) ? [...given[key]] : given[key];
  }
  const whole = Object.hasOwn(NOTE_CHECKS, name) ? NOTE_CHECKS[name](props) : null;
  if (whole) return { ...whole, name };
  return { note: { name, at: new Date(t).toISOString(), props } };
}

// A kept note's short hash, by which a copy of it is known: of its name, at and props as checkNote() gives them, so the
// same note always has the same one, and of the build, so a release build's note is never left out for the same one a
// dev build on that phone sent before it, whose row is only counted.
export function noteHash(note, build) {
  return shortHash([build, note.name, note.at, note.props]);
}

function shortHash(what) {
  return createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
}

// The rows a stored value holds: a batch's notes, each as the row it was before SITE-18, or a row stored on its own; none
// for what wasn't taken (countLost). A batch from before SITE-20 has no phone and is an iPhone's, as is a row stored on its
// own (addFact); a row has an appstore only when its batch said one.
export function rowsOf(value) {
  if (!value || typeof value !== 'object' || value.dropped || value.refused) return [];
  if (!Array.isArray(value.notes)) return [value];
  const { install, build, version, phone = 'iphone', appstore, received } = value;
  const said = appstore === undefined ? {} : { appstore };
  return value.notes.filter((n) => n && typeof n === 'object').map(({ name, at, props }) => ({ install, build, version, phone, ...said, name, at, props, received }));
}

// What a dropped note is counted under, in the log and in the store: the reason, the note's name and the prop's, never a
// value. A name that isn't one of ours shows as it is only when it looks like one, small letters and _, 32 at most; any
// other is "?", and so are those past the day's MOST_NAMES (keepNames).
const OUR_NAMES = new Set(Object.entries(NOTES).flatMap(([name, props]) => [name, ...Object.keys(props)]));
const LIKE_OURS = /^[a-z_]{1,32}$/;

function dropKey({ drop, name, prop }) {
  const word = (s) => (OUR_NAMES.has(s) || LIKE_OURS.test(s) ? s : '?');
  return [drop, ...[name, prop].filter((s) => typeof s === 'string').map(word)].join(':');
}

// The name in such a key that isn't one of ours: an unknown note's, or an unknown prop's of a note we have. Else null.
function strangerIn(key) {
  const [reason, name, prop] = key.split(':');
  const given = reason === 'name' ? name : reason === 'prop' ? prop : null;
  return given && given !== '?' && !OUR_NAMES.has(given) ? given : null;
}

// The drops with no more names that aren't ours than `names` has room for: it takes the new ones until it's full, and
// what's past them goes under "?".
function keepNames(dropped, names) {
  const out = {};
  for (const [key, n] of Object.entries(dropped)) {
    const stranger = strangerIn(key);
    if (stranger && !names.includes(stranger) && names.length < MOST_NAMES) names.push(stranger);
    count(out, stranger && !names.includes(stranger) ? key.replace(/[^:]+$/, '?') : key, n);
  }
  return out;
}

/* ---------------- summaries ---------------- */

// The rows of an hour or a day, summed: the dev rows counted by name, and for each release install the facts §5 is
// read from. Each fact is an earliest time, a latest [time, value] or a set keyed by the note's time, so the same note
// summed twice (a batch the app sent again) changes nothing, and summaries merge in any order.
export function newSummary(day = '', hour = '') {
  return { v: SUMMARY_VERSION, day, hour, rows: 0, failed: 0, dev: { rows: 0, by_name: {}, installs: {} }, installs: {} };
}

export function newFacts() {
  return {
    seen: null, // the earliest time a row of the install arrived: before LAUNCH_AT, a test install
    first: null, // the earliest at of any note
    first_open: null, // the earliest open with first: true
    by_name: {}, // rows by note name
    pages: {}, // onboarding page -> its earliest at
    setup: null, // the earliest onboarding_done
    chain: null, // [at, chain], the latest of onboarding_done and week_built
    zip3: null, // [at, zip3], the latest of the two (a null zip3 leaves it)
    weeks: {}, // week -> [the first build's at, the last build's at, the last build's total]
    list: null, // the earliest list_opened
    cooked: {}, // "week night" -> [at, on], the last mark
    prices: {}, // "at item chain" -> 1: each price typed, once
    thumbs: {}, // dinner -> [at, mark], the last
    hides: {}, // dinner -> [at, on], the last
    swaps: {}, // "at week night from to" -> from: each swap, once
    paywall: null, // the earliest paywall_seen
    trials: {}, // offer -> its earliest trial_started
    subscribed: null, // the earliest subscribed
    lists: {}, // week -> 1: each week with a list_opened
    ticks: {}, // week -> 1: each week with a list_tick
    kitchen: {}, // at -> left: each kitchen_opened, once
    gone: {}, // "week item" -> [at, days_in], its first left_gone
    expired: {}, // "week item" -> 1: each item with a left_expired
    grocery: {}, // "at week" -> how: each grocery_day, once
    grocery_days: {}, // week -> [at, day], its last grocery_day
    not_listed: {}, // "screen pick" -> [at, zip3 or null], its last not_listed
    shares: {}, // "at what done" -> [what, done]: each shared, once
    version: null, // ["at received", version], the latest note's: of two at the same time, the one that arrived later
    phone: null // ["at received", phone], the latest note's, the same way
  };
}

export function addRow(s, row) {
  if (!row || typeof row !== 'object' || typeof row.install !== 'string' || !INSTALL_RE.test(row.install)) return;
  if (!Object.hasOwn(NOTES, row.name) || typeof row.at !== 'string') return;
  s.rows += 1;
  if (row.build === 'dev') {
    s.dev.rows += 1;
    count(s.dev.by_name, row.name);
    s.dev.installs[row.install] = 1;
    return;
  }
  if (row.build !== 'release') return;
  if (!own(s.installs, row.install)) s.installs[row.install] = newFacts();
  addFact(s.installs[row.install], row);
}

function addFact(f, row) {
  const at = row.at;
  const p = row.props && typeof row.props === 'object' ? row.props : {};
  f.seen = earliest(f.seen, typeof row.received === 'string' ? row.received : at);
  f.first = earliest(f.first, at);
  f.version = later(f.version, [`${at} ${row.received}`, typeof row.version === 'string' ? row.version : '']);
  f.phone = later(f.phone, [`${at} ${row.received}`, PHONES.includes(row.phone) ? row.phone : 'iphone']);
  count(f.by_name, row.name);
  switch (row.name) {
    case 'open':
      if (p.first === true) f.first_open = earliest(f.first_open, at);
      break;
    case 'onboarding_page':
      if (typeof p.page === 'string') f.pages[p.page] = earliest(own(f.pages, p.page), at);
      break;
    case 'onboarding_done':
      f.setup = earliest(f.setup, at);
      place(f, at, p);
      break;
    case 'week_built':
      if (typeof p.week === 'string') f.weeks[p.week] = mergeWeek(own(f.weeks, p.week), [at, at, dollars(p.total)]);
      place(f, at, p);
      break;
    case 'list_opened':
      f.list = earliest(f.list, at);
      if (typeof p.week === 'string') f.lists[p.week] = 1;
      break;
    case 'list_tick':
      if (typeof p.week === 'string') f.ticks[p.week] = 1;
      break;
    case 'kitchen_opened':
      if (Number.isInteger(p.left)) f.kitchen[at] = p.left;
      break;
    case 'left_gone':
      if (typeof p.week === 'string' && typeof p.item === 'string') {
        const k = `${p.week} ${p.item}`;
        f.gone[k] = sooner(own(f.gone, k), [at, p.days_in]);
      }
      break;
    case 'left_expired':
      if (typeof p.week === 'string' && typeof p.item === 'string') f.expired[`${p.week} ${p.item}`] = 1;
      break;
    case 'grocery_day':
      if (typeof p.week === 'string' && HOWS.includes(p.how)) {
        f.grocery[`${at} ${p.week}`] = p.how;
        if (Number.isInteger(p.day)) f.grocery_days[p.week] = later(own(f.grocery_days, p.week), [at, p.day]);
      }
      break;
    case 'cooked':
      if (typeof p.week === 'string' && typeof p.night === 'string') {
        const k = `${p.week} ${p.night}`;
        f.cooked[k] = later(own(f.cooked, k), [at, p.on === true]);
      }
      break;
    case 'price_typed':
      f.prices[`${at} ${p.item} ${p.chain}`] = 1;
      break;
    case 'thumb':
      if (typeof p.dinner === 'string') f.thumbs[p.dinner] = later(own(f.thumbs, p.dinner), [at, p.mark]);
      break;
    case 'hide':
      if (typeof p.dinner === 'string') f.hides[p.dinner] = later(own(f.hides, p.dinner), [at, p.on === true]);
      break;
    case 'swap':
      if (typeof p.from === 'string') f.swaps[`${at} ${p.week} ${p.night} ${p.from} ${p.to}`] = p.from;
      break;
    case 'not_listed':
      if (LIST_SCREENS.includes(p.screen) && typeof p.pick === 'string') {
        const k = `${p.screen} ${p.pick}`;
        f.not_listed[k] = later(own(f.not_listed, k), [at, typeof p.zip3 === 'string' ? p.zip3 : null]);
      }
      break;
    case 'shared':
      if (SHARED.includes(p.what) && VALUES.done(p.done)) f.shares[`${at} ${p.what} ${p.done}`] = [p.what, p.done];
      break;
    case 'paywall_seen':
      f.paywall = earliest(f.paywall, at);
      break;
    case 'trial_started':
      if (OFFERS.includes(p.offer)) f.trials[p.offer] = earliest(own(f.trials, p.offer), at);
      break;
    case 'subscribed':
      f.subscribed = earliest(f.subscribed, at);
      break;
    default:
      break;
  }
}

// The store chain and the ZIP3 a note carries: the install's place, the latest wins.
function place(f, at, p) {
  if (CHAIN_IDS.includes(p.chain)) f.chain = later(f.chain, [at, p.chain]);
  if (typeof p.zip3 === 'string') f.zip3 = later(f.zip3, [at, p.zip3]);
}

function mergeFacts(a, b) {
  for (const k of ['seen', 'first', 'first_open', 'setup', 'list', 'paywall', 'subscribed']) a[k] = earliest(a[k], b[k]);
  for (const k of ['chain', 'zip3', 'version', 'phone']) a[k] = later(a[k], b[k]);
  for (const [name, n] of Object.entries(b.by_name || {})) count(a.by_name, name, n);
  for (const map of ['pages', 'trials']) for (const [k, at] of Object.entries(b[map] || {})) a[map][k] = earliest(own(a[map], k), at);
  for (const [week, w] of Object.entries(b.weeks || {})) a.weeks[week] = mergeWeek(own(a.weeks, week), w);
  for (const map of ['cooked', 'thumbs', 'hides', 'grocery_days', 'not_listed']) for (const [k, x] of Object.entries(b[map] || {})) a[map][k] = later(own(a[map], k), x);
  for (const map of ['prices', 'swaps', 'lists', 'ticks', 'kitchen', 'expired', 'grocery', 'shares']) for (const [k, x] of Object.entries(b[map] || {})) a[map][k] = x;
  for (const [k, x] of Object.entries(b.gone || {})) a.gone[k] = sooner(own(a.gone, k), x);
  return a;
}

export function mergeSummary(target, s) {
  if (!s) return target;
  target.rows += s.rows || 0;
  target.failed += s.failed || 0;
  const dev = s.dev || {};
  target.dev.rows += dev.rows || 0;
  for (const [name, n] of Object.entries(dev.by_name || {})) count(target.dev.by_name, name, n);
  for (const id of Object.keys(dev.installs || {})) target.dev.installs[id] = 1;
  for (const [id, f] of Object.entries(s.installs || {})) {
    if (own(target.installs, id)) mergeFacts(target.installs[id], f);
    else target.installs[id] = mergeFacts(newFacts(), f);
  }
  return target;
}

/* ---------------- the read ---------------- */

// The read's JSON from the summed facts: launch and before_launch (BEACON.md §5, each the same shape) for iPhones, the
// same two for Android phones under android, and dev.
export function finalizeRead(summary, { launchAt = null, now = Date.now() } = {}) {
  const groups = Object.fromEntries(PHONES.map((phone) => [phone, { launch: [], before: [] }]));
  for (const f of Object.values(summary.installs)) {
    const seen = typeof f.seen === 'string' ? Date.parse(f.seen) : NaN;
    const { launch, before } = groups[f.phone ? f.phone[1] : 'iphone'];
    if (launchAt !== null && Number.isFinite(seen) && seen >= launchAt) launch.push(f);
    else before.push(f);
  }
  const both = ({ launch, before }) => ({ launch: numbers(launch, now), before_launch: numbers(before, now) });
  return {
    ...both(groups.iphone),
    android: both(groups.android),
    dev: { rows: summary.dev.rows, installs: Object.keys(summary.dev.installs).length, by_name: sorted(summary.dev.by_name) }
  };
}

// §5's numbers for a group of installs. The funnel and the goals count from each install's first open: its open with
// first: true, or its earliest note when that one never came; by_day counts each install once, on that open's day in
// Dallas, whatever day a later step came. A goal over N days counts only the installs whose N
// days are over; a week of weeks_built_by_week counts only the installs that have lived through it.
export function numbers(installs, nowMs) {
  const byName = {};
  let rows = 0;
  let weeksPlanned = 0;
  let dinnersCooked = 0;
  let pricesTyped = 0;
  let cents = 0;
  let builders = 0;
  const byState = {};
  let unmatched = 0;
  const likes = {};
  const dinners = {};
  const chains = Object.fromEntries(CHAIN_IDS.map((c) => [c, 0]));
  const funnel = {};
  const price14 = { reached: 0, of: 0 };
  const cooked7 = { reached: 0, of: 0 };
  const paywall = { seen: 0, free_week_started: 0, code_started: 0, subscribed: 0 };
  const byDay = {};
  const byVersion = {};
  const byWeek = Array.from({ length: 8 }, (_, i) => ({ week: i + 1, of: 0, built: 0, weeks: 0 }));
  const dinner = (id) => own(dinners, id) || (dinners[id] = { swapped_away: 0, hidden: 0, thumbs_down: 0 });
  const ticked = { ticked: 0, of: 0 };
  const kitchen = { empty: 0, of: 0 };
  const items = { ended: 0, gone: 0, gone_within_a_day: 0, expired: 0 };
  const goneWithinADayByItem = {};
  const expiredByItem = {};
  const grocery = { tick: 0, tap: 0 };
  const groceryDays = Array.from({ length: GROCERY_LAST - GROCERY_FIRST + 1 }, (_, i) => ({ day: GROCERY_FIRST + i, weeks: 0 }));
  const notListed = Object.fromEntries(LIST_SCREENS.map((screen) => [screen, {}]));
  const storesByState = {};
  const shares = Object.fromEntries(SHARED.map((what) => [what, { times: 0, done: 0, unknown: 0, installs: 0 }]));

  for (const f of installs) {
    for (const [name, n] of Object.entries(f.by_name)) { count(byName, name, n); rows += n; }
    const weeks = Object.values(f.weeks);
    weeksPlanned += weeks.length;
    if (weeks.length) builders += 1;
    for (const w of weeks) cents += Math.round(w[2] * 100);
    const cookedOn = Object.values(f.cooked).filter((c) => c[1] === true);
    dinnersCooked += cookedOn.length;
    const priceAts = Object.keys(f.prices).map((k) => k.split(' ')[0]);
    pricesTyped += priceAts.length;
    if (f.zip3) {
      const state = stateOfZip3(f.zip3[1]);
      if (state) count(byState, state);
      else unmatched += 1;
    }
    if (f.chain && Object.hasOwn(chains, f.chain[1])) chains[f.chain[1]] += 1;
    for (const [id, [, mark]] of Object.entries(f.thumbs)) {
      if (mark === 'up') count(likes, id);
      else if (mark === 'down') dinner(id).thumbs_down += 1;
    }
    for (const [id, [, on]] of Object.entries(f.hides)) if (on) dinner(id).hidden += 1;
    for (const from of Object.values(f.swaps)) dinner(from).swapped_away += 1;
    if (f.paywall) paywall.seen += 1;
    if (f.trials.free_week) paywall.free_week_started += 1;
    if (f.trials.code) paywall.code_started += 1;
    if (f.subscribed) paywall.subscribed += 1;
    addLeftovers(f, { ticked, kitchen, items, goneWithinADayByItem, expiredByItem, grocery, groceryDays });
    addNotListed(f, notListed, storesByState);
    addShares(f, shares);
    count(byVersion, (f.version && f.version[1]) || 'unknown');

    const open = Date.parse(f.first_open || f.first);
    if (!Number.isFinite(open)) continue;
    const cohort = mondayOf(open);
    const c = own(funnel, cohort) || (funnel[cohort] = { opened: 0, setup_done: 0, week_built: 0, list_opened: 0, dinner_cooked: 0, second_week_built: 0, onboarding_pages: {} });
    c.opened += 1;
    if (f.setup) c.setup_done += 1;
    if (weeks.length >= 1) c.week_built += 1;
    if (f.list) c.list_opened += 1;
    if (cookedOn.length) c.dinner_cooked += 1;
    if (weeks.length >= 2) c.second_week_built += 1;
    for (const page of Object.keys(f.pages)) count(c.onboarding_pages, page);

    const day = dayInDallas(open);
    const d = own(byDay, day) || (byDay[day] = { opened: 0, store_page: 0, setup_done: 0, week_built: 0, paywall_seen: 0, free_week: 0, code: 0, subscribed: 0 });
    d.opened += 1;
    if (own(f.pages, 'store')) d.store_page += 1;
    if (f.setup) d.setup_done += 1;
    if (weeks.length >= 1) d.week_built += 1;
    if (f.paywall) d.paywall_seen += 1;
    if (f.trials.free_week) d.free_week += 1;
    if (f.trials.code) d.code += 1;
    if (f.subscribed) d.subscribed += 1;

    if (nowMs - open >= 14 * DAY) {
      price14.of += 1;
      if (priceAts.some((at) => Date.parse(at) - open <= 14 * DAY)) price14.reached += 1;
    }
    if (nowMs - open >= 7 * DAY) {
      cooked7.of += 1;
      if (cookedOn.some(([at]) => Date.parse(at) - open <= 7 * DAY)) cooked7.reached += 1;
    }
    for (const b of byWeek) {
      const start = open + (b.week - 1) * 7 * DAY;
      const end = start + 7 * DAY;
      if (nowMs < end) continue;
      b.of += 1;
      const firstBuilt = weeks.filter((w) => { const t = Date.parse(w[0]); return t >= start && t < end; }).length;
      if (firstBuilt) { b.built += 1; b.weeks += firstBuilt; }
    }
  }

  const cohorts = {};
  for (const k of Object.keys(funnel).sort()) cohorts[k] = { ...funnel[k], onboarding_pages: sorted(funnel[k].onboarding_pages) };
  return {
    installs: installs.length,
    rows,
    by_name: sorted(byName),
    social_proof: {
      weeks_planned: weeksPlanned,
      dinners_cooked: dinnersCooked,
      shelf_prices_checked: pricesTyped,
      groceries_planned_dollars: cents / 100,
      people_who_built_a_week: builders,
      states: { count: FIFTY_STATES.filter((s) => own(byState, s)).length, by_state: sorted(byState), unmatched },
      likes: sorted(likes)
    },
    funnel: cohorts,
    by_day: sorted(byDay),
    installs_by_version: byVersionOrder(byVersion),
    goals: {
      price_typed_within_14_days: { ...price14, rate: rate(price14.reached, price14.of) },
      dinner_cooked_within_7_days: { ...cooked7, rate: rate(cooked7.reached, cooked7.of) },
      paywall,
      weeks_built_by_week: byWeek,
      installs_by_chain: chains,
      dinners: sorted(dinners)
    },
    leftovers: {
      weeks_with_a_tick: { ...ticked, rate: rate(ticked.ticked, ticked.of) },
      kitchen_opened_empty: { ...kitchen, rate: rate(kitchen.empty, kitchen.of) },
      items: { ...items, rate_gone_within_a_day: rate(items.gone_within_a_day, items.ended), rate_expired: rate(items.expired, items.ended) },
      gone_within_a_day_by_item: byCount(goneWithinADayByItem),
      expired_by_item: byCount(expiredByItem),
      grocery_days: { moved_by_tick: grocery.tick, picked_by_tap: grocery.tap, days_from_first_day: groceryDays },
      note: LEFTOVERS_NOTE
    },
    not_listed: {
      store: {
        picks: byCount(notListed.store),
        by_state: Object.fromEntries(Object.keys(storesByState).sort().map((s) => [s, byCount(storesByState[s])]))
      },
      skip: { picks: byCount(notListed.skip) },
      appliance: { picks: byCount(notListed.appliance) }
    },
    shares
  };
}

// The shares, as SITE-20 §1 reads them, a list's and a recipe's apart: times, the share sheets closed; done, those the
// phone says were sent, saved or copied; unknown, those it can't tell; installs, those with at least one that wasn't
// closed without.
function addShares(f, shares) {
  const shared = new Set();
  for (const [what, done] of Object.values(f.shares || {})) {
    shares[what].times += 1;
    if (done === true) shares[what].done += 1;
    if (done === null) shares[what].unknown += 1;
    if (done !== false) shared.add(what);
  }
  for (const what of shared) shares[what].installs += 1;
}

// BEACON.md §5's "What people don't see (Dec 11)", as SITE-09 §2 reads it: each install once per screen and pick,
// however often it picked it; a store pick also in the state of its last note's zip3, and in no state when that zip3 is
// null or in no state.
function addNotListed(f, notListed, storesByState) {
  for (const [k, [, zip3]] of Object.entries(f.not_listed || {})) {
    const screen = k.slice(0, k.indexOf(' '));
    const pick = k.slice(k.indexOf(' ') + 1);
    if (!Object.hasOwn(notListed, screen)) continue;
    count(notListed[screen], pick);
    const state = screen === 'store' ? stateOfZip3(zip3) : null;
    if (state) count(own(storesByState, state) || (storesByState[state] = {}), pick);
  }
}

// BEACON.md §5's leftovers, as SITE-05 §2 reads them: the read's own words on what it can't see.
const LEFTOVERS_NOTE = "Items still showing aren't counted, and an install away longer than an item's keeping time sends no left_expired for it.";
const GROCERY_FIRST = -14;
const GROCERY_LAST = 6;

// One install's leftovers facts, added to the group's counts. A week counts in weeks_with_a_tick only when its list was
// opened. An item is each week and item once: it ended with a left_gone or a left_expired; with a left_expired it is
// expired, whatever else came; else it is gone, and gone within a day when its first left_gone's days_in is 0 or 1.
// A week's grocery day is its last grocery_day's day.
function addLeftovers(f, c) {
  for (const week of Object.keys(f.lists || {})) {
    c.ticked.of += 1;
    if (own(f.ticks || {}, week)) c.ticked.ticked += 1;
  }
  for (const left of Object.values(f.kitchen || {})) {
    c.kitchen.of += 1;
    if (left === 0) c.kitchen.empty += 1;
  }
  const gone = f.gone || {};
  const expired = f.expired || {};
  for (const k of new Set([...Object.keys(gone), ...Object.keys(expired)])) {
    const item = k.slice(k.indexOf(' ') + 1);
    c.items.ended += 1;
    if (own(expired, k)) {
      c.items.expired += 1;
      count(c.expiredByItem, item);
    } else {
      c.items.gone += 1;
      const daysIn = gone[k][1];
      if (daysIn === 0 || daysIn === 1) {
        c.items.gone_within_a_day += 1;
        count(c.goneWithinADayByItem, item);
      }
    }
  }
  for (const how of Object.values(f.grocery || {})) if (own(c.grocery, how) !== null) c.grocery[how] += 1;
  for (const [, day] of Object.values(f.grocery_days || {})) {
    if (Number.isInteger(day) && day >= GROCERY_FIRST && day <= GROCERY_LAST) c.groceryDays[day - GROCERY_FIRST].weeks += 1;
  }
}

/* ---------------- 2 years ---------------- */

// The first day kept at a given time: the same date 2 years before, in UTC. The rows and summaries of every earlier
// day are deleted by prune() and left out of every read.
export function keptFrom(nowMs) {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear() - KEEP_YEARS, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10);
}

// Deletes the rows and the hour and day summaries of every day before keptFrom(now), and the daily counters of every
// day before yesterday. It stops at its budget, and the next run goes on from there (beacon-prune.mjs, daily).
export async function prune({ getStore = blobStore, now = Date.now, budgetMs = PRUNE_BUDGET_MS, logger = console } = {}) {
  const deadline = now() + budgetMs;
  const today = new Date(now());
  const before = keptFrom(now());
  const capsBefore = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (CAP_KEEP_DAYS - 1))).toISOString().slice(0, 10);
  const out = { kept_from: before, deleted: { summaries: 0, caps: 0, rows: 0 }, done: true };
  const work = [[SUMMARIES_STORE, before, 'summaries'], [CAPS_STORE, capsBefore, 'caps'], [EVENTS_STORE, before, 'rows']];
  for (const [name, until, field] of work) {
    const store = getStore({ name, consistency: 'strong' });
    const days = (await listDirs(store, '')).filter((d) => DAY_RE.test(d) && d < until).sort();
    for (const day of days) {
      if (now() > deadline) { out.done = false; break; }
      const keys = await listKeys(store, `${day}/`);
      const { out: gone, error } = await mapLimit(keys, WRITE_CONCURRENCY, async (key) => {
        if (now() > deadline) return false;
        await store.delete(key);
        return true;
      });
      out.deleted[field] += gone.filter((g) => g === true).length;
      if (error) logger.error('prune', name, day, error);
      if (error || gone.some((g) => g !== true)) { out.done = false; break; }
    }
  }
  return out;
}

/* ---------------- helpers ---------------- */

function launchAt(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return { at: null };
  const t = /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s) : NaN;
  if (!Number.isFinite(t)) return { error: 'LAUNCH_AT is not a date (ISO 8601, such as 2027-01-12T00:00:00-06:00)' };
  return { at: t };
}

function isDay(v) {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

function dayBefore(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
}

// The Monday (UTC) of the week a time falls in: the funnel's cohorts.
function mondayOf(ms) {
  const d = new Date(ms);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7))).toISOString().slice(0, 10);
}

// The day a time falls on in Dallas (America/Chicago), its clock changes included: by_day's days.
const DALLAS = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' });
export function dayInDallas(ms) {
  const parts = Object.fromEntries(DALLAS.formatToParts(ms).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function own(o, k) { return Object.hasOwn(o, k) ? o[k] : null; }

function count(o, k, n = 1) { o[k] = (own(o, k) || 0) + n; }

// A store call, and once more when it fails: a write under the same key can't count twice.
function twice(call) { return call().catch(call); }

function earliest(a, b) {
  if (a === null || a === undefined) return b === undefined ? null : b;
  if (b === null || b === undefined) return a;
  return b < a ? b : a;
}

// [at, value] pairs: the later at wins; on the same at, the larger as JSON, so the order of summing never matters.
function later(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  if (a[0] !== b[0]) return b[0] > a[0] ? b : a;
  return JSON.stringify(b) > JSON.stringify(a) ? b : a;
}

// [at, value] pairs: the earlier at wins; on the same at, the smaller as JSON, so the order of summing never matters.
function sooner(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  if (a[0] !== b[0]) return b[0] < a[0] ? b : a;
  return JSON.stringify(b) < JSON.stringify(a) ? b : a;
}

// A count per name, largest first, ties in name order.
function byCount(o) {
  const out = {};
  for (const [k, n] of Object.entries(o).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) out[k] = n;
  return out;
}

// A count per app version, the oldest first (1.9.0 before 1.10.0), unknown last.
function byVersionOrder(o) {
  const out = {};
  const old = (a, b) => (a === 'unknown') - (b === 'unknown') || a.localeCompare(b, 'en', { numeric: true });
  for (const k of Object.keys(o).sort(old)) out[k] = o[k];
  return out;
}

// A week's builds as [the first's at, the last's at, the last's total].
function mergeWeek(a, b) {
  if (!a) return b;
  if (!b) return a;
  const last = later([a[1], a[2]], [b[1], b[2]]);
  return [a[0] < b[0] ? a[0] : b[0], last[0], last[1]];
}

function dollars(v) { return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0; }

function rate(n, of) { return of ? Number((n / of).toFixed(4)) : 0; }

function sorted(o) {
  const out = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}

function deepFreeze(o) {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
}

export async function listDirs(store, prefix) {
  const res = await store.list({ prefix, directories: true });
  return (res.directories || []).map((d) => d.slice(prefix.length).replace(/\/$/, '')).filter(Boolean);
}

export async function listKeys(store, prefix) {
  const res = await store.list({ prefix });
  return (res.blobs || []).map((b) => b.key);
}

// Runs fn over items, at most `limit` at a time: { out, error } with the first error thrown, if any.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let error = null;
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i], i); } catch (err) { if (!error) error = err; out[i] = undefined; }
    }
  });
  await Promise.all(workers);
  return { out, error };
}

export function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function noStore() {
  return { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
}

export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...noStore(), ...extra }
  });
}
