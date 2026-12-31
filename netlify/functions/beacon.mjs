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
//   GET  /admin/app?key=ADMIN_KEY BEACON.md §5's numbers from the release rows, of four groups, iPhones and Android phones
//                                 apart in each (groupOf): real people; people with a code; ours, which are the test
//                                 builds and the App IDs of the short list; and the installs first seen before
//                                 LAUNCH_AT, which stay test installs for good, rows after LAUNCH_AT included, as Gate 0
//                                 kept its prestart visitors (Umyt, Nov 17). While LAUNCH_AT is empty, every install is
//                                 one of those. The goal's numbers stand on top, and what was dropped below them. An
//                                 install's phone is its latest note's. Dev rows are only counted, whatever the phone.
//
// The short list is the store "app-ours", an App ID a key; beacon-ours.mjs shows it and changes it.
//
// A row holds the install, the build, the version, the kind of phone, the note's name, at and props, and the time it
// arrived: never an IP address or a user agent.
//
// iOS often stops the app before it hears the 204, so it sends the batch again. The install's counter in "app-caps" (key
// day/install) is { n, last }: the notes kept that day, for the cap, and a short hash of each note of its last batch
// (noteHash: its name, at and props, and the build that sent it; of a note that was dropped, the note as it came). A note
// whose hash is there is a copy: it is left out and not counted toward the cap, and the answer is the same 204. While the
// day has no counter for the install, yesterday's is looked at, so a copy sent across midnight is known. A copy that comes
// later than that is stored again, and counts once everywhere but in by_name and in the count of what was taken and
// dropped. The counter is written only once the batch is stored, so a note known here is always one that is kept or was
// counted as dropped, and a note the cap turned away is never among them. It is written after the answer, with Netlify's
// waitUntil, the one thing the handler takes from what Netlify passes beside the request. A drop whose count can't be written
// either time (countLost) is only in Netlify's log: a note's own way never hangs on these counts.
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
// createSums() and the helpers are for beacon-ours.mjs, and for beacon-delete.mjs, which deletes one App ID's counts and
// takes it off the short list.

import { getStore as blobStore } from '@netlify/blobs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { roomFor } from './event.mjs';
import ZIP3_TABLE from './zip3-states.json' with { type: 'json' };

const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const EVENTS_STORE = 'app-events';
export const SUMMARIES_STORE = 'app-summaries';
export const CAPS_STORE = 'app-caps';
export const OURS_STORE = 'app-ours'; // the App IDs marked as ours, one key each (beacon-ours.mjs)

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
// the same way. 5: which build an install is, how its purchases went, its answers and its days, and what came from each
// build and what of it was lost (SITE-30), summed again the same way.
export const SUMMARY_VERSION = 5;

// January's version of the app. From it on a code's free time is noted right: 1.1.2 noted one real free week as a code's
// (parakeet-app's REVIEW-2). And from it on the app notes a press on a plan's button, and an iPhone says its build.
export const JANUARY = '1.2.0';
// The day what isn't taken began to be counted, in Dallas (SITE-30): before it only Netlify's log said so.
export const LOST_SINCE = '2027-01-01';

const HOUR_GRACE_MS = 2 * MINUTE;
export const READ_CONCURRENCY = 32;
const WRITE_CONCURRENCY = 16;
const HOUR_CONCURRENCY = 4;
const DAYS_AT_ONCE = 16; // summed at once: most have a few batches, and a new SUMMARY_VERSION sums every day there is again
const READS_AT_ONCE = READ_CONCURRENCY * HOUR_CONCURRENCY; // of batches, whatever their days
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
  const { everyDay } = createSums({ now, logger });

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
      else lost.push([dropKey(checked), droppedHash(raw, dropKey(checked), data.build)]);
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

    // the marks are read each time and never summed, so one that's added or taken away counts at once, for every day
    const [ours, { total, pending }] = await Promise.all([idsOfOurs(getStore), everyDay(getStore)]);
    return json({
      version: SUMMARY_VERSION,
      generated: new Date(now()).toISOString(),
      launch_at: launch.at === null ? null : new Date(launch.at).toISOString(),
      partial: pending.length > 0 || total.failed > 0,
      pending,
      ...finalizeRead(total, { launchAt: launch.at, now: now(), ours })
    }, 200, noStore());
  }

  return handler;
}

// The App IDs marked as ours. A list that can't be read is an error, not an empty one: ours would count as real people.
export async function idsOfOurs(getStore) {
  const keys = await twice(() => listKeys(getStore({ name: OURS_STORE, consistency: 'strong' }), ''));
  return new Set(keys.filter((key) => INSTALL_RE.test(key)));
}

// The days' summaries, for the read, for beacon-ours.mjs, and for beacon-delete.mjs, which finds an App ID in them.
export function createSums({ now, logger }) {
  // Every day that's kept, in one summary, and the days and hours there was no time for.
  async function everyDay(getStore) {
    const deadline = now() + READ_BUDGET_MS;
    const events = getStore({ name: EVENTS_STORE, consistency: 'strong' });
    const summaries = getStore({ name: SUMMARIES_STORE, consistency: 'strong' });
    const from = keptFrom(now());
    const days = (await listDirs(events, '')).filter((d) => DAY_RE.test(d) && d >= from).sort();
    const pending = [];
    const total = newSummary();
    for (const s of await daySummaries(events, summaries, days, deadline, pending)) mergeSummary(total, s);
    return { total, pending: pending.sort() };
  }

  // Each day's summary: a closed day's own when it was kept, else its hours, summed (and kept once the day is closed
  // and every hour was read), as many at once as there is room for their batches.
  async function daySummaries(events, summaries, days, deadline, pending) {
    const out = [];
    const closedDays = days.filter((d) => isClosed(`${d}T00:00:00Z`, DAY));
    const { out: kept } = await mapLimit(closedDays, DAY_CONCURRENCY, (d) => summaries.get(`${d}/day`, { type: 'json' }).catch(() => null));
    const done = new Set();
    closedDays.forEach((d, i) => {
      if (kept[i] && kept[i].v === SUMMARY_VERSION) { out.push(kept[i]); done.add(d); }
    });
    const room = roomFor(READS_AT_ONCE);
    const { out: summed, error } = await mapLimit(days.filter((d) => !done.has(d)), DAYS_AT_ONCE, async (day) => {
      if (now() > deadline) { pending.push(day); return null; }
      return daySummary(events, summaries, day, deadline, pending, room);
    });
    if (error) throw error;
    return [...out, ...summed.filter(Boolean)];
  }

  async function daySummary(events, summaries, day, deadline, pending, room) {
    const hours = (await listDirs(events, `${day}/`)).filter((h) => HOUR_RE.test(h)).sort();
    const merged = newSummary(day, '');
    let whole = true;
    const { out: parts } = await mapLimit(hours, HOUR_CONCURRENCY, async (hour) => {
      if (now() > deadline) { pending.push(`${day}/${hour}`); whole = false; return null; }
      try {
        const s = await hourSummary(events, summaries, day, hour, deadline, room);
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

  async function hourSummary(events, summaries, day, hour, deadline, room) {
    const key = `${day}/${hour}`;
    const closed = isClosed(`${day}T${hour}:00:00Z`, HOUR);
    if (closed) {
      const kept = await summaries.get(key, { type: 'json' }).catch(() => null);
      if (kept && kept.v === SUMMARY_VERSION) return kept;
    }
    const keys = await listKeys(events, `${key}/`);
    const reads = Math.min(READ_CONCURRENCY, keys.length);
    await room.take(reads);
    const got = await readValues(events, keys, deadline).finally(() => room.give(reads));
    const s = newSummary(day, hour);
    for (const value of got.values) {
      for (const row of rowsOf(value)) addRow(s, row);
      addLost(s, value);
    }
    s.failed = got.failed;
    if (got.skipped) s.skipped = got.skipped;
    if (closed && got.failed === 0 && got.skipped === 0) await summaries.setJSON(key, s).catch(() => {});
    return s;
  }

  // Reads the value under each key with bounded concurrency, one retry per key, and the read's deadline; reports what it could not read.
  async function readValues(store, keys, deadline) {
    const got = { values: [], failed: 0, skipped: 0 };
    await mapLimit(keys, READ_CONCURRENCY, async (key) => {
      if (now() > deadline) { got.skipped += 1; return; }
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          got.values.push(await store.get(key, { type: 'json' }));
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

  return { everyDay, daySummaries, isClosed };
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

// A dropped note's, of the note as it came; one nested too deep to be written out has that of what it is counted under.
function droppedHash(raw, key, build) {
  try { return shortHash([build, raw]); } catch { return shortHash([build, key]); }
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
// summed twice (a batch the app sent again) changes nothing, and summaries merge in any order. Beside them, what came from
// each build and what of it was lost (countLost), with no install: "day build version phone appstore" as a JSON list, the
// day the one in Dallas, -> how many notes were taken, how many were dropped by what, and how many batches were refused.
export function newSummary(day = '', hour = '') {
  return { v: SUMMARY_VERSION, day, hour, rows: 0, failed: 0, dev: { rows: 0, by_name: {}, installs: {} }, installs: {}, builds: {} };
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
    phone: null, // ["at received", phone], the latest note's, the same way
    // SITE-30 §2
    appstore: null, // ["at received", appstore], the latest note's whose batch said one, the same way
    test_build: null, // 1 once a batch said appstore false: ours for good, whatever a later one says
    codes: {}, // at -> [received, version]: each code's trial_started, and the version of the batch that brought it first
    starts: {}, // "at free_week plan", "at code plan" or "at paid plan" -> 1: each trial_started and subscribed, once
    presses: {}, // at -> 1: each buy_pressed, once
    stops: {}, // "at how" -> 1: each buy_stopped, once
    no_prices: {}, // at -> 1: each no_prices, once
    paywalls: {}, // at -> 1, or 2 when JANUARY or a later version noted it: each paywall_seen, once
    plans_sheets: {}, // at -> 1 or 2, the same way: each plans_seen, once
    heard: null, // [at, where], the last
    home: null, // [at, { people, nights, diet, budget }], the last onboarding_done's
    reminders: null, // [at, allowed], the last notifications
    first_week: null, // [at, { total, budget, chain }], the earliest week_built of kind first
    open_days: {} // day in Dallas -> 1: each day with an open, and never the time
  };
}

export function addRow(s, row) {
  if (!row || typeof row !== 'object' || typeof row.install !== 'string' || !INSTALL_RE.test(row.install)) return;
  if (!Object.hasOwn(NOTES, row.name) || typeof row.at !== 'string') return;
  s.rows += 1;
  if (BUILDS.includes(row.build)) buildOf(s, dallasDay(typeof row.received === 'string' ? row.received : row.at), row).taken += 1;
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
  if (typeof row.appstore === 'boolean') f.appstore = later(f.appstore, [`${at} ${row.received}`, row.appstore]);
  if (row.appstore === false) f.test_build = 1;
  count(f.by_name, row.name);
  switch (row.name) {
    case 'open':
      if (p.first === true) f.first_open = earliest(f.first_open, at);
      f.open_days[dallasDay(at)] = 1;
      break;
    case 'onboarding_page':
      if (typeof p.page === 'string') f.pages[p.page] = earliest(own(f.pages, p.page), at);
      break;
    case 'onboarding_done':
      f.setup = earliest(f.setup, at);
      f.home = later(f.home, [at, { people: p.people, nights: p.nights, diet: p.diet, budget: p.budget }]);
      place(f, at, p);
      break;
    case 'week_built':
      if (typeof p.week === 'string') f.weeks[p.week] = mergeWeek(own(f.weeks, p.week), [at, at, dollars(p.total)]);
      if (p.kind === 'first') f.first_week = sooner(f.first_week, [at, { total: p.total, budget: p.budget, chain: p.chain }]);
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
      f.paywalls[at] = Math.max(own(f.paywalls, at) || 1, isFrom(JANUARY, row.version) ? 2 : 1);
      break;
    case 'plans_seen':
      f.plans_sheets[at] = Math.max(own(f.plans_sheets, at) || 1, isFrom(JANUARY, row.version) ? 2 : 1);
      break;
    case 'no_prices':
      f.no_prices[at] = 1;
      break;
    case 'buy_pressed':
      f.presses[at] = 1;
      break;
    case 'buy_stopped':
      if (STOPS.includes(p.how)) f.stops[`${at} ${p.how}`] = 1;
      break;
    case 'trial_started':
      if (!OFFERS.includes(p.offer)) break;
      f.starts[`${at} ${p.offer} ${p.plan}`] = 1;
      if (p.offer === 'code') f.codes[at] = sooner(own(f.codes, at), [`${row.received}`, typeof row.version === 'string' ? row.version : '']);
      break;
    case 'subscribed':
      f.starts[`${at} paid ${p.plan}`] = 1;
      break;
    case 'heard':
      if (HEARD_IDS.includes(p.where)) f.heard = later(f.heard, [at, p.where]);
      break;
    case 'notifications':
      f.reminders = later(f.reminders, [at, p.allowed === true]);
      break;
    default:
      break;
  }
}

// The line of a summary for a day and the build a row, a dropped note or a refused batch came from.
function buildOf(s, day, { build, version, phone, appstore }) {
  const key = JSON.stringify([
    day, build, typeof version === 'string' ? version : '', phone === undefined ? 'iphone' : phone, typeof appstore === 'boolean' ? appstore : null
  ]);
  return own(s.builds, key) || (s.builds[key] = { taken: 0, dropped: {}, refused: {} });
}

// What a value says was lost of a batch (countLost), added to its build's line.
function addLost(s, value) {
  if (!value || typeof value !== 'object' || !(value.dropped || value.refused)) return;
  const line = buildOf(s, value.day, value);
  for (const [key, n] of Object.entries(value.dropped || {})) count(line.dropped, key, n);
  if (value.refused) count(line.refused, value.refused);
}

// The store chain and the ZIP3 a note carries: the install's place, the latest wins.
function place(f, at, p) {
  if (CHAIN_IDS.includes(p.chain)) f.chain = later(f.chain, [at, p.chain]);
  if (typeof p.zip3 === 'string') f.zip3 = later(f.zip3, [at, p.zip3]);
}

function mergeFacts(a, b) {
  for (const k of ['seen', 'first', 'first_open', 'setup', 'list', 'test_build']) a[k] = earliest(a[k], b[k]);
  for (const k of ['chain', 'zip3', 'version', 'phone', 'appstore', 'heard', 'home', 'reminders']) a[k] = later(a[k], b[k]);
  a.first_week = sooner(a.first_week, b.first_week);
  for (const [name, n] of Object.entries(b.by_name || {})) count(a.by_name, name, n);
  for (const [k, at] of Object.entries(b.pages || {})) a.pages[k] = earliest(own(a.pages, k), at);
  for (const [week, w] of Object.entries(b.weeks || {})) a.weeks[week] = mergeWeek(own(a.weeks, week), w);
  for (const map of ['cooked', 'thumbs', 'hides', 'grocery_days', 'not_listed']) for (const [k, x] of Object.entries(b[map] || {})) a[map][k] = later(own(a[map], k), x);
  for (const map of [
    'prices', 'swaps', 'lists', 'ticks', 'kitchen', 'expired', 'grocery', 'shares', 'starts', 'presses', 'stops', 'no_prices', 'open_days'
  ]) for (const [k, x] of Object.entries(b[map] || {})) a[map][k] = x;
  for (const map of ['paywalls', 'plans_sheets']) for (const [k, n] of Object.entries(b[map] || {})) a[map][k] = Math.max(own(a[map], k) || 1, n);
  for (const map of ['gone', 'codes']) for (const [k, x] of Object.entries(b[map] || {})) a[map][k] = sooner(own(a[map], k), x);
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
  for (const [key, line] of Object.entries(s.builds || {})) {
    const sum = own(target.builds, key) || (target.builds[key] = { taken: 0, dropped: {}, refused: {} });
    sum.taken += line.taken;
    for (const [k, n] of Object.entries(line.dropped)) count(sum.dropped, k, n);
    for (const [k, n] of Object.entries(line.refused)) count(sum.refused, k, n);
  }
  return target;
}

/* ---------------- the read ---------------- */

// Who an install is (BEACON.md §5, Dec 30): the groups of the read, each apart from the others.
export const GROUPS = Object.freeze(['real_people', 'people_with_a_code', 'ours', 'before_launch']);

// A test install from before LAUNCH_AT stays one for good. Then ours: a batch of it once said appstore false, or its App ID
// is on the short list. Then a code's: one noted by JANUARY or a later version. Everyone else is a real person, and so is
// one whose code an older version noted: it reads as a free week until it's marked as ours.
function groupOf(id, f, { launchAt, ours }) {
  const seen = typeof f.seen === 'string' ? Date.parse(f.seen) : NaN;
  if (launchAt === null || !Number.isFinite(seen) || seen < launchAt) return 'before_launch';
  if (f.test_build || ours.has(id)) return 'ours';
  return Object.values(f.codes).some(([, version]) => isFrom(JANUARY, version)) ? 'people_with_a_code' : 'real_people';
}

// An install as its group reads it: its facts, with the plans it started, by their times, the earliest first. An older
// version's code is a free week for real people and people with a code; ours and the test installs keep it as it was noted.
// A free week comes once, however often it was noted.
function asRead(f, group) {
  const asFreeWeek = group === 'real_people' || group === 'people_with_a_code';
  const starts = [];
  for (const [at, kind, plan] of Object.keys(f.starts).sort().map((k) => k.split(' '))) {
    const free = kind === 'free_week' || (kind === 'code' && asFreeWeek && !isFrom(JANUARY, f.codes[at][1]));
    if (free && starts.some((s) => s.kind === 'free_week')) continue;
    starts.push({ at, kind: free ? 'free_week' : kind, plan });
  }
  const first = (kind) => (starts.find((s) => s.kind === kind) || { at: null }).at;
  return {
    ...f, starts, plan: starts.length ? starts[0].at : null,
    free_week: first('free_week'), code: first('code'), paid: first('paid'), paywall: Object.keys(f.paywalls).sort()[0] || null
  };
}

// The read's JSON from the summed facts: the goal's numbers, what was lost, how long the list of App IDs is, then
// BEACON.md §5's numbers for each group, iPhones and Android phones apart, each the same shape; and dev.
export function finalizeRead(summary, { launchAt = null, now = Date.now(), ours = new Set() } = {}) {
  const groups = Object.fromEntries(GROUPS.map((group) => [group, Object.fromEntries(PHONES.map((phone) => [phone, []]))]));
  for (const [id, f] of Object.entries(summary.installs)) {
    const group = groupOf(id, f, { launchAt, ours });
    groups[group][f.phone ? f.phone[1] : 'iphone'].push(asRead(f, group));
  }
  const goal = {};
  for (const group of GROUPS.filter((g) => g !== 'before_launch')) {
    const people = PHONES.flatMap((phone) => groups[group][phone]);
    goal[group] = {
      installs: people.length,
      reached_the_plans_screen: people.filter((p) => p.paywall).length,
      started_the_free_week: people.filter((p) => p.free_week).length,
      paid: people.filter((p) => p.paid).length
    };
  }
  return {
    goal,
    dropped: lostOf(summary.builds),
    app_ids: { that_may_be_ours: listOfOurs(summary, { launchAt, ours }).maybe.length, that_are_ours: ours.size, the_list: '/admin/app/ours' },
    ...Object.fromEntries(GROUPS.map((group) => [group, Object.fromEntries(PHONES.map((phone) => [phone, numbers(groups[group][phone], now)]))])),
    dev: { rows: summary.dev.rows, installs: Object.keys(summary.dev.installs).length, by_name: sorted(summary.dev.by_name) }
  };
}

// The short list of §1, for the owner alone: each App ID, its first open and when a free time of it began, nothing else, the
// newest first. `maybe` are those that count as real people while an older version noted a code for them; `ours`, those that
// were marked, with nothing beside an App ID that isn't in the counts.
export function listOfOurs(summary, { launchAt = null, ours = new Set() } = {}) {
  const line = (id) => {
    const f = own(summary.installs, id);
    if (!f) return { id, opened: null, began: null };
    const times = (kind) => Object.keys(f.starts).filter((k) => k.split(' ')[1] === kind).sort().map((k) => k.split(' ')[0]);
    return { id, opened: f.first_open || f.first, began: [...times('code'), ...times('free_week')][0] || null };
  };
  const when = (one) => one.began || one.opened || '';
  const newest = (a, b) => (when(a) === when(b) ? (a.id < b.id ? -1 : 1) : when(a) > when(b) ? -1 : 1);
  const maybe = Object.entries(summary.installs)
    .filter(([id, f]) => Object.keys(f.codes).length && groupOf(id, f, { launchAt, ours }) === 'real_people')
    .map(([id]) => line(id));
  return { maybe: maybe.sort(newest), ours: [...ours].map(line).sort(newest) };
}

// What was lost of what came from each build (countLost), since it's counted: a line for each version, kind of phone and
// appstore, the newest version first, dev builds apart. A line says how many notes were taken too, so no notes at all
// can't be read as none dropped; and the days that lost any, by reason and name. A day holds MOST_NAMES names that aren't
// ours here too, the ones that came most: two batches at the same moment can each have found room for one.
function lostOf(builds) {
  const lines = Object.entries(builds).map(([key, line]) => {
    const [day, build, version, phone, appstore] = JSON.parse(key);
    return { key, day, build, version, phone, appstore, ...line };
  }).filter(({ day }) => day >= LOST_SINCE);

  const names = new Map(); // day -> Map: name -> how many
  for (const { day, dropped } of lines) {
    if (!names.has(day)) names.set(day, new Map());
    for (const [key, n] of Object.entries(dropped)) {
      const name = strangerIn(key);
      if (name) names.get(day).set(name, (names.get(day).get(name) || 0) + n);
    }
  }
  const kept = (day) => [...names.get(day)].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MOST_NAMES).map(([name]) => name);

  const byVersion = (a, b) => (a.version === '') - (b.version === '') || b.version.localeCompare(a.version, 'en', { numeric: true });
  const place = (list, x) => (list.includes(x) ? list.indexOf(x) : list.length);
  lines.sort((a, b) => byVersion(a, b) || place(PHONES, a.phone) - place(PHONES, b.phone)
    || place([false, true], a.appstore) - place([false, true], b.appstore) || (a.key < b.key ? -1 : 1));
  const out = { counted_since: LOST_SINCE, builds: {}, dev_builds: {} };
  let any = false;
  for (const { day, build, version, phone, appstore, taken, dropped, refused } of lines) {
    const of = [
      version || 'no version', { iphone: 'iPhone', android: 'Android' }[phone] || 'unknown phone',
      ...(appstore === null ? [] : [appstore ? 'from the App Store (appstore true)' : 'a test build (appstore false)']), ...(build ? [] : ['unknown build'])
    ].join(', ');
    const lineOf = build === 'dev' ? out.dev_builds : out.builds;
    const line = own(lineOf, of) || (lineOf[of] = { last_day: day, notes_taken: 0, notes_dropped: 0, batches_refused: 0 });
    line.last_day = day;
    line.notes_taken += taken;
    const lost = keepNames(dropped, kept(day));
    for (const n of Object.values(lost)) line.notes_dropped += n;
    for (const n of Object.values(refused)) line.batches_refused += n;
    const what = {
      ...(Object.keys(lost).length ? { dropped: byCount(lost) } : {}),
      ...(Object.keys(refused).length ? { refused: byCount(refused) } : {})
    };
    if (!Object.keys(what).length) continue;
    any = true;
    (line.days = line.days || {})[day] = what;
  }
  return any ? { ...out, reasons: LOST_REASONS } : out;
}

const LOST_REASONS = {
  name: 'a note we don’t have',
  prop: 'a note with a part we don’t have',
  missing: 'a part is missing',
  value: 'a part says something we don’t take',
  at: 'its time isn’t a time',
  when: 'its time is over 90 days back or a day ahead',
  props: 'its parts aren’t a list of parts',
  shape: 'it isn’t a note',
  cap: 'more than 2,000 notes of one phone in a day',
  '?': 'a name that doesn’t look like ours, or the 21st and later such names of a day',
  refused: 'a whole send we didn’t take, with every note in it'
};

// §5's numbers for a group of installs, each as asRead() gives it. The funnel and the weeks count from each install's first
// open: its open with first: true, or its earliest note when that one never came; by_day counts each install once, on that
// open's day in Dallas, whatever day a later step came. A goal over N days counts from the day the plan began, of the
// installs that had one and whose N days are over (SITE-30 §3.10): without a plan nobody opens the list or a recipe. A week
// of weeks_built_by_week counts only the installs with a plan that have lived through it. A group nobody is in is its count.
export function numbers(installs, nowMs) {
  if (!installs.length) return { installs: 0 };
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
    if (f.free_week) paywall.free_week_started += 1;
    if (f.code) paywall.code_started += 1;
    if (f.paid) paywall.subscribed += 1;
    addLeftovers(f, { ticked, kitchen, items, goneWithinADayByItem, expiredByItem, grocery, groceryDays });
    addNotListed(f, notListed, storesByState);
    addShares(f, shares);
    count(byVersion, (f.version && f.version[1]) || 'unknown');

    const open = Date.parse(f.first_open || f.first);
    if (!Number.isFinite(open)) continue;
    const cohort = mondayOf(open);
    const after = () => ({ list_opened: 0, dinner_cooked: 0, second_week_built: 0 });
    const c = own(funnel, cohort) || (funnel[cohort] = { opened: 0, setup_done: 0, week_built: 0, ...after(), with_a_plan: { people: 0, ...after() }, onboarding_pages: {} });
    c.opened += 1;
    if (f.setup) c.setup_done += 1;
    if (weeks.length >= 1) c.week_built += 1;
    if (f.plan) c.with_a_plan.people += 1;
    for (const stages of f.plan ? [c, c.with_a_plan] : [c]) {
      if (f.list) stages.list_opened += 1;
      if (cookedOn.length) stages.dinner_cooked += 1;
      if (weeks.length >= 2) stages.second_week_built += 1;
    }
    for (const page of Object.keys(f.pages)) count(c.onboarding_pages, page);

    const day = dayInDallas(open);
    const d = own(byDay, day) || (byDay[day] = { opened: 0, store_page: 0, setup_done: 0, week_built: 0, paywall_seen: 0, free_week: 0, code: 0, subscribed: 0 });
    d.opened += 1;
    if (own(f.pages, 'store')) d.store_page += 1;
    if (f.setup) d.setup_done += 1;
    if (weeks.length >= 1) d.week_built += 1;
    if (f.paywall) d.paywall_seen += 1;
    if (f.free_week) d.free_week += 1;
    if (f.code) d.code += 1;
    if (f.paid) d.subscribed += 1;

    if (!f.plan) continue;
    const began = Date.parse(f.plan);
    const within = (at, days) => dallasDay(at) >= dallasDay(f.plan) && Date.parse(at) - began <= days * DAY;
    if (nowMs - began >= 14 * DAY) {
      price14.of += 1;
      if (priceAts.some((at) => within(at, 14))) price14.reached += 1;
    }
    if (nowMs - began >= 7 * DAY) {
      cooked7.of += 1;
      if (cookedOn.some(([at]) => within(at, 7))) cooked7.reached += 1;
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
  for (const k of Object.keys(funnel).sort()) cohorts[k] = { ...funnel[k], onboarding_pages: bySetup(funnel[k].onboarding_pages) };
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
    purchases: purchasesOf(installs),
    first_heard: heardOf(installs),
    homes: homesOf(installs),
    first_week: firstWeeksOf(installs),
    reminders: remindersOf(installs),
    came_back: cameBackOf(installs, nowMs),
    plans_sheet: plansSheetOf(installs),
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

// The setup's pages in its order (January's; `heard` since SITE-30), then those an older version had, by name.
const SETUP_PAGES = ['welcome', 'zip', 'scan', 'store', 'people', 'nights', 'diet', 'allergies', 'heard', 'budget', 'building'];
function bySetup(pages) {
  const out = {};
  for (const page of [...SETUP_PAGES.filter((p) => own(pages, p)), ...Object.keys(pages).filter((p) => !SETUP_PAGES.includes(p)).sort()]) out[page] = pages[page];
  return out;
}

// BEACON.md §5's "Purchases that end with no plan" (Dec 30): people, not presses. Each install with a press once, by what
// its last press came to: a free week or a paid plan at or after its first press, also days later; else how the last stop
// at or after the last press ended; else no end known, which is somebody who left at the store's own sheet. Beside it the
// installs that saw a price: more plans screens and sheets opened than times their prices didn't load, or a press. An older
// version than JANUARY notes no press, so those who saw a price in one that does are counted too.
function purchasesOf(people) {
  const sinceJanuary = `of_them_in_${JANUARY}_or_later`;
  const out = { saw_a_price: 0, [sinceJanuary]: 0, pressed: 0, their_last_press_came_to: { a_plan: 0, cancelled: 0, waiting: 0, failed: 0, no_end_known: 0 } };
  for (const p of people) {
    const presses = Object.keys(p.presses).sort();
    const opened = [...Object.values(p.paywalls), ...Object.values(p.plans_sheets)];
    const without = Object.keys(p.no_prices).length;
    if (presses.length || opened.length > without) out.saw_a_price += 1;
    if (presses.length || opened.filter((n) => n === 2).length > without) out[sinceJanuary] += 1;
    if (!presses.length) continue;
    out.pressed += 1;
    const stops = Object.keys(p.stops).sort().map((k) => k.split(' ')).filter(([at]) => at >= presses[presses.length - 1]);
    if (p.starts.some((s) => s.kind !== 'code' && s.at >= presses[0])) out.their_last_press_came_to.a_plan += 1;
    else out.their_last_press_came_to[stops.length ? stops[stops.length - 1][1] : 'no_end_known'] += 1;
  }
  return out;
}

// Where people first heard about us, by each install's last answer, in the page's own order; and those who reached the page
// and gave none. An answer nobody gave is its count.
const FIRST_ROW = 'The first row of a list always gets a few taps too many: the page doesn’t say it can be skipped, so some tap any row to go on.';
function heardOf(people) {
  const out = {};
  for (const answer of HEARD_IDS) {
    const gave = people.filter((p) => p.heard && p.heard[1] === answer);
    out[answer] = { people: gave.length, ...(gave.length ? {
      built_a_week: gave.filter((p) => Object.keys(p.weeks).length).length,
      reached_the_plans_screen: gave.filter((p) => p.paywall).length,
      started_the_free_week: gave.filter((p) => p.free_week).length,
      paid: gave.filter((p) => p.paid).length
    } : {}), ...(answer === HEARD_IDS[0] ? { note: FIRST_ROW } : {}) };
  }
  return { ...out, reached_the_page_and_gave_none: people.filter((p) => !p.heard && own(p.pages, 'heard')).length };
}

// The homes, by each install's last onboarding_done. The setup starts with four answers in place, so somebody who only taps
// Next gives them too: each is marked, and the homes that changed none of the four are a number of their own.
const STOOD = Object.freeze({ people: 1, nights: 5, diet: 'anything', budget: 100 });
const STOOD_THERE = ' (stood there already)';
function homesOf(people) {
  const homes = people.filter((p) => p.home).map((p) => p.home[1]);
  const words = {
    people: (n) => [n, peopleWords(n)],
    nights: (n) => [n, n === 1 ? '1 night' : `${n} nights`],
    diet: (d) => [DIET_IDS.indexOf(d), d],
    budget: (b) => {
      if (b === null) return [Infinity, 'the cheapest week'];
      if (b === STOOD.budget) return [b, `$${b}`];
      if (b < 40) return [0, 'under $40'];
      if (b >= 200) return [200, '$200 or more'];
      const from = Math.floor(b / 20) * 20;
      return from === STOOD.budget ? [from + 1, `$${from + 1} to $${from + 19}`] : [from, `$${from} to $${from + 19}`];
    }
  };
  const out = { homes: homes.length, changed_none_of_the_four_answers_that_stood_there: homes.filter((h) => Object.keys(STOOD).every((k) => h[k] === STOOD[k])).length };
  for (const k of Object.keys(STOOD)) {
    out[k] = inOrder(homes.map((h) => {
      const [place, said] = words[k](h[k]);
      return [place, h[k] === STOOD[k] ? said + STOOD_THERE : said];
    }));
  }
  return out;
}

function peopleWords(n) { return n === 1 ? '1 person' : `${n} people`; }

// [place, words] pairs as a count of each words, in the order of their places.
function inOrder(pairs) {
  const counts = new Map();
  for (const [place, words] of pairs) counts.set(words, [place, (counts.get(words) || [0, 0])[1] + 1]);
  return Object.fromEntries([...counts].sort((a, b) => (a[1][0] < b[1][0] ? -1 : 1)).map(([words, [, n]]) => [words, n]));
}

// The first week against the budget, by each install's earliest week_built of kind first, in cents: a cent over is over,
// as in the app. For the weeks over it, how many by the store and by the number of people (the home's).
function firstWeeksOf(people) {
  const out = { first_weeks: 0, at_or_under_the_budget: 0, over_by_up_to_5_dollars: 0, over_by_5_to_15_dollars: 0, over_by_more_than_15_dollars: 0, with_no_budget: 0 };
  const stores = {};
  const homes = [];
  for (const p of people) {
    if (!p.first_week) continue;
    const { total, budget, chain } = p.first_week[1];
    out.first_weeks += 1;
    if (typeof budget !== 'number') { out.with_no_budget += 1; continue; }
    const over = Math.round(total * 100) - Math.round(budget * 100);
    if (over <= 0) { out.at_or_under_the_budget += 1; continue; }
    out[over <= 500 ? 'over_by_up_to_5_dollars' : over <= 1500 ? 'over_by_5_to_15_dollars' : 'over_by_more_than_15_dollars'] += 1;
    count(stores, chain);
    homes.push(p.home ? [p.home[1].people, peopleWords(p.home[1].people)] : [Infinity, 'unknown']);
  }
  return { ...out, over_by_store: byCount(stores), over_by_number_of_people: inOrder(homes) };
}

// Whether reminders are allowed, by the last answer, of the people who had a plan: the app asks nobody else.
function remindersOf(people) {
  const asked = people.filter((p) => p.plan);
  const said = (allowed) => asked.filter((p) => p.reminders && p.reminders[1] === allowed).length;
  return { people_with_a_plan: asked.length, allowed: said(true), not_allowed: said(false), never_answered: asked.filter((p) => !p.reminders).length };
}

// Who came back: an open on a later day in Dallas than the first open's, each person once, with a plan by the last such day
// or without; an open in the last 7 days, today with them; and of those who saw the plans screen and had started nothing by
// the end of that day, who opened the app on a later day, and who then started (which is an open too, if its note was lost).
function cameBackOf(people, nowMs) {
  const from = new Date(Date.parse(`${dayInDallas(nowMs)}T00:00:00Z`) - 6 * DAY).toISOString().slice(0, 10);
  const out = {
    on_a_later_day: { people: 0, with_a_plan_by_then: 0, without: 0 },
    in_the_last_7_days: { people: 0, on_a_later_day_than_their_first: 0 },
    saw_the_plans_and_started_nothing_that_day: { people: 0, opened_on_a_later_day: 0, then_started: 0 }
  };
  for (const p of people) {
    const days = Object.keys(p.open_days).sort();
    const last = days[days.length - 1] || '';
    const first = dallasDay(p.first_open || p.first);
    const planDay = p.plan ? dallasDay(p.plan) : null;
    if (last > first) {
      out.on_a_later_day.people += 1;
      out.on_a_later_day[planDay && planDay <= last ? 'with_a_plan_by_then' : 'without'] += 1;
    }
    if (last >= from) {
      out.in_the_last_7_days.people += 1;
      if (last > first) out.in_the_last_7_days.on_a_later_day_than_their_first += 1;
    }
    const saw = p.paywall ? dallasDay(p.paywall) : null;
    if (!saw || (planDay && planDay <= saw)) continue;
    const c = out.saw_the_plans_and_started_nothing_that_day;
    c.people += 1;
    if (planDay || last > saw) c.opened_on_a_later_day += 1;
    if (planDay) c.then_started += 1;
  }
  return out;
}

// The plans sheet: who opened it, and yearly or monthly for each start.
function plansSheetOf(people) {
  const out = { opened_by: people.filter((p) => Object.keys(p.plans_sheets).length).length };
  for (const [kind, name] of [['free_week', 'free_weeks'], ['code', 'codes'], ['paid', 'paid']]) {
    out[name] = Object.fromEntries(PLAN_IDS.map((plan) => [plan, people.flatMap((p) => p.starts).filter((s) => s.kind === kind && s.plan === plan).length]));
  }
  return out;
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

export function launchAt(v) {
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

// The same for a time as it's stored (ISO 8601, UTC). Dallas is whole hours from UTC, so an hour there is all on one day.
const DAY_OF_HOUR = new Map();
function dallasDay(iso) {
  const hour = iso.slice(0, 13);
  if (!DAY_OF_HOUR.has(hour)) {
    const ms = Date.parse(`${hour}:00:00Z`);
    DAY_OF_HOUR.set(hour, Number.isFinite(ms) ? dayInDallas(ms) : '');
  }
  return DAY_OF_HOUR.get(hour);
}

// Whether an app's version is this one or a later one (1.10.0 is later than 1.9.0); one that isn't in numbers isn't.
function isFrom(first, version) {
  if (typeof version !== 'string' || !/^\d+(\.\d+)*$/.test(version)) return false;
  const [a, b] = [version, first].map((v) => v.split('.').map(Number));
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return true;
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
