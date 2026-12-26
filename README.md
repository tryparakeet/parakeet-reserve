# Parakeet reserve page

A "reserve" page for Gate 0, a seven-day paid-traffic test: day 1 is the day video 1 goes up with the paid link (target Mon Oct 26, 2026, or Sat Oct 24 / Sun Oct 25 if everything is ready sooner), the window is day 1 → day 7, and the read is the morning after day 7 (Mon Nov 2 on a Monday start, Sat Oct 31 on a Saturday, Sun Nov 1 on a Sunday), its file named for its day. `GATE_START` in `netlify/functions/event.mjs` is Sat Oct 24, 00:00 CDT (`2026-10-24T05:00:00.000Z`), the earliest possible day 1: every visit received before it resolves to `excluded.prestart` at read, and the per-hour summary cache rebuilds by itself when it changes. Raw days are UTC: CDT evening rows after 7 pm land on the next UTC day (after 6 pm once Dallas leaves CDT on Sun Nov 1 at 2 am). From Sat Oct 24, 00:00 CDT, every test visit opens the smoke link first in that same browser (see ACCEPTANCE.md).

The page is built against `DESIGN.md` (the design rulebook; image sources in `CREDITS.md`): the website's new look (parakeet-app's `docs/SITE-04-THE-NEW-SITE.md`), a first screen of tiles with Apple's iPhone bezel, and the tiles below it. The page is its own instrument: it gives each visitor an id, records pageviews, taps, the plan chosen, emails and the time on page into Netlify Blobs, and serves an admin summary whose one measured number is `plan_rate = plan_taps ÷ uniques` for the paid links. No third-party script, pixel or analytics; the CSP forbids them.

## Provenance

The instrument (the function, the client script, the sheet mechanics, the visitor-resolution rules and the per-hour summary cache) was copied as files from Restline's reserve page and re-identified for Parakeet; every piece of that page's identity, media, copy and icons was replaced. `tests/previous/summary-v6.mjs` is the frozen summary code as copied, kept as the differential baseline; it is not live code.

## Layout

```
netlify/functions/event.mjs         the website's counter, Gate 0's function: POST /api/event
netlify/functions/event-admin.mjs   the same handler at its second address: GET /admin (SITE-22)
netlify/functions/beacon.mjs        the app's beacon: POST /beacon (SITE-01; see "The app's beacon" below)
netlify/functions/beacon-admin.mjs  the same handler at its second address: GET /admin/app (SITE-22)
netlify/functions/beacon-delete.mjs the page that deletes one person's counts, by App ID, email address or visitor's id: GET and POST /admin/app/delete (SITE-19, SITE-22)
netlify/functions/beacon-prune.mjs  deletes the beacon's rows and summaries once 2 years old, daily (scheduled, no route)
netlify/functions/event-prune.mjs   saves each day's totals and deletes the website's visits once 90 days old, daily (scheduled, no route; SITE-22)
netlify/functions/zip3-states.json  the ZIP3-to-state table the beacon's read uses, from USPS's prefix ranges
public/                             index.html, styles.css, app.js, privacy.html, terms.html, support.html, robots.txt, sitemap.xml, icons, media/; and made by scripts/make-pages.mjs, never typed: about.html, weeks.html, weeks/ (weeks.js is their Print button)
data/weeks.json                     the free weeks' dinners and lists, written by scripts/weeks-pick.mjs (SITE-24)
netlify.toml                        rewrites (/admin/app/delete → beacon-delete; /go and /from → 302; /privacy, /terms, /support, /about, /weeks and each week), headers (CSP); the other functions' addresses are in their own files
scripts/                            serve.mjs (local harness), make-site-images.sh, make-placeholder-media.sh, make-test-clip.sh, make-icons.mjs; for the free weeks and About: weeks-pick.mjs (with weeks-app, weeks-groups and weeks-search), make-pages.mjs (with page-frame, weeks-pages and about-page) and weeks-links.mjs
tests/unit                          the functions and their summaries (node --test, no browser)
tests/static                        netlify.toml, public/, repo checks (node --test)
tests/e2e                           Playwright against the harness (tests/helpers/harness.mjs)
DESIGN.md, CREDITS.md               the design rulebook and the image source log
ACCEPTANCE.md                       the device checklist, the tag table, the read
HOURS.md                            time spent
```

## Scripts

```sh
npm ci                  # installs @netlify/blobs and playwright 1.56.1 (no browser download: never run `playwright install` here)
npm test                # unit + static tests
npm run test:e2e        # Playwright e2e in Chromium (iPhone viewport) against the local harness
npm run check           # both
npm run serve           # the harness on http://localhost:8788 with an in-memory store (PORT, ADMIN_KEY, BEACON_KEY env; Ctrl-C prints the rows)
```

The e2e needs a Playwright Chromium matching 1.56.1 at `PLAYWRIGHT_BROWSERS_PATH` (or the default cache). The Playwright runner's config is `playwright.config.mjs`. SITE-04 §6.6's shots come from `tests/e2e/shots.spec.mjs`, which writes them to `test-results/screenshots/` on every e2e run (ignored by git; Playwright empties `test-results/` when a run starts).

## Deploy

Netlify site `tryparakeet` → `https://tryparakeet.netlify.app`, production branch `main`. `netlify.toml` sets `publish = "public"`, the functions dir, esbuild, Node 22 and `NPM_FLAGS = "--omit=dev"` (Playwright is never installed on Netlify). If the site name is taken, pick another and change `SITE_ORIGINS` in `netlify/functions/event.mjs` (one line); branch and deploy-preview URLs are allowed through `URL` / `DEPLOY_PRIME_URL` / `DEPLOY_URL`.

The site's address is https://tryparakeet.app, its custom domain (SITE-14), and `public/sitemap.xml` lists the pages that search may show: `/`, `/privacy`, `/terms`, `/support`, `/about`, `/weeks` and its four open weeks.

### The two limits

`/beacon` and `/api/event` take 120 requests a minute from one address (SITE-22 §7). Past that Netlify answers 429 ("too many") itself, and nothing reaches the function or the stores. The app keeps its notes at that answer and sends them at a later chance (`tests/unit/too-many.test.mjs`), the Android form says it didn't send, and a visit's row is lost. It can take 10 seconds to begin.

A limit is in its function's file, in `config`, beside the function's address, and a function with an address there has no `/.netlify/functions/<name>`, so there's no way around it. The Free plan takes two limits, so each is on a function with one address, and `/admin` and `/admin/app` are functions of their own without one, which only read. An address in capitals, which Netlify may take for the function's and not for the limit's, gets a 404 from the function. Netlify checks the limits at the end of a deploy, and a limit it can't take doesn't stop the deploy: after a change there, look for both in the deploy's log. An older deploy keeps the code it was made with, so a preview from before SITE-22 has no limit at its own address and writes to the same stores: keep previews private (Project configuration → General → Visitor access → Project visibility).

### ADMIN_KEY

The admin read needs the environment variable `ADMIN_KEY` in Netlify's site settings (Site configuration → Environment variables), e.g. `openssl rand -hex 24`. It is never in the repo. Without it `/admin` answers 503; with a wrong key 401.

Admin URL pattern:

```
https://tryparakeet.netlify.app/admin?key=KEY                                   summary JSON (all days; version, gate_start, partial, pending, clean_up, days[], total, emails[])
https://tryparakeet.netlify.app/admin?key=KEY&format=csv                        summary as CSV
https://tryparakeet.netlify.app/admin?key=KEY&table=emails&format=csv           the email table: day, email, utm_source, plan
https://tryparakeet.netlify.app/admin?key=KEY&table=raw&day=2026-10-25&format=csv   every row of one UTC day
```

`day=`, `from=`, `to=` limit the days reported (UTC); the read uses none of them. Check `partial: false` and `pending: []` first; if not, read again a minute later. A read answers after about 8 seconds at most, whatever there is to sum, and keeps what it summed, so the next one goes on from there: after 50,000 visitors in two days that nobody has looked at yet, about six reads until it's whole.

On launch day (parakeet-app's `docs/SITE-16-THE-LAUNCH-DAY-SITE.md`) an iPhone and a computer get Apple's "Download on the App Store" badge in Reserve's place, and the computer's header says "Get it for iPhone"; both open the App Store page and send a tap with button `app_store`, which the summary (version 10) counts as `app_store_taps` (visitors), `app_store_rate` (over uniques, as `reserve_rate` is) and `tap_events_app_store` (rows), with the same columns in the summary CSV. Reservations are closed, so the page sends no more `reserve`, plan or `seen` rows; their columns stay for the days before launch.

An Android phone gets one button, "Email me when it's on Android" (parakeet-app's `docs/SITE-03-ANDROID-LIST.md`); an iPhone and a computer get an "Android" text button beside the badge that does the same (`docs/SITE-17-THE-ANDROID-BUTTON-FOR-IPHONES-AND-COMPUTERS.md`). The summary counts both alike, apart from the reserves, whatever the row's `device`. Its tap is `android_taps` (visitors) and `tap_events_android` (rows), beside the reserve taps and never in them or in the plan taps; like every button it is in `taps` and `tap_events`. Its email carries plan `android`: `emails` and `email_events` count the reservation emails only, and the Android ones sit beside them as `android_emails` and `email_events_android`. The summary CSV has the same columns; its bare `android` column is still the device (pageviews from Android phones). The email table (`table=emails`) and the summary's `emails[]` list every address with its plan, so the Android ones are the rows with plan `android`.

An address left for Android also has a place of its own, the Blobs store `android-emails` (parakeet-app's `docs/SITE-22-THE-HUNTS-FIXES.md` §2): one entry an address, `{ email, day, utm_source }`, under the SHA-256 of the address in small letters, with the day it first came (UTC) and that visit's source. The page says "We'll email" only once the entry is stored. The email table reads the Android addresses from there, and shows beside them an address that is only in an older row; each is on it once, however often it was sent. The reservations from before launch are only in the rows. A read that can't finish in its 8 seconds has `partial: true`, and its file says so in its name (`parakeet-emails-partial.csv`) and in its last line: open it again a minute later.

Visits go once they are 90 days old, as the privacy page says (SITE-22 §3). `event-prune.mjs` runs every day at midnight UTC. The night after a day is over, it copies that day's Android addresses to their own store if they aren't there, and saves the day's totals in the Blobs store `day-totals`: the numbers `/admin` shows, with no visitor's id, no address and no browser's name (a source or a creative with an `@` in its name, or whose name looks like an id, 24 small letters and digits in a row, is counted under `other` there). Once all of the day is more than 90 days old its rows go, and then its hourly summaries, which hold ids. It can't take too much: a day goes only when its saved totals count exactly the rows it has, three days at most go in one run, an address left for Android is in its own store before its row goes, and a run that is cut off is finished by the next. A row that can't be read or deleted, however often it's tried, keeps its own day waiting and no other. A run deletes about 70,000 rows; a bigger day takes two nights.

`/admin` goes on showing every day, a day that is over from its saved totals. `clean_up` says what the clean-up did: `last_run` and whether it finished (`last_run_finished`; it hasn't while a day is waiting), `last_run_rows_deleted`, `first_day_kept` (the first day that still has its rows), `days_deleted` and `rows_deleted` in all, `days_saved`, and `days_waiting`, the days it couldn't save or delete yet, which keep their rows. A run that is still on, or was cut off, has `null` for what it deleted and for the days that wait. A person can't be told apart across days once their rows are gone, so the all-days total counts only the days after the last that went: `total.from` is the first of them, and the summary CSV's all-days rows then say `all from 2026-10-25`.

## The free weeks and About

`/weeks`, the six weeks under it and `/about` (parakeet-app's `docs/SITE-24-THE-FREE-WEEKS.md`) are made by scripts. Every dinner, food and number on the weeks, and About's number of dinners and its allergies, come from `data/weeks.json`, which names the commit of parakeet-app it was made from. The words are in `scripts/weeks-pages.mjs` and `scripts/about-page.mjs`: change them there, never in `public/`.

```sh
node scripts/weeks-pick.mjs ../parakeet-app   # picks the dinners and counts the groceries with the app's own code, from its branch january, into data/weeks.json
node scripts/make-pages.mjs                   # writes public/weeks.html, public/weeks/ and public/about.html
node scripts/weeks-links.mjs                  # opens each dinner's link once and says which don't answer
```

- After a change to the home's header, footer, badge, stores, groups or email step, run `make-pages.mjs`: these pages show the home's own. A static test fails until it's done.
- A dinner is picked only when its link opens that dinner alone, on its group's own site, and the page there names no food the list lacks and says no other time or number of servings than ours. A dinner the app adds a note of its own to is out too, unless its line on our page says it (`NOTED_HERE` in `weeks-pages.mjs`). Of the weeks those make, the script takes the one with the fewest foods, then the one that leaves less over.
- A week's dinners come in the order that keeps fresh food waiting the least, by the app's keeping times: meat and fish first, then the rest, then what's left in an opened pack. The page says to cook them in that order, so they stand in one column at every width and on paper.
- Each week prints on one sheet of US Letter in every browser. Safari, and every browser on an iPhone, prints with WebKit, which prints CSS columns as one, lays a page out 630 px wide on an iPhone's paper, and keeps a wide window's rules on paper. So the list stands in two halves, the sheet asks for 720, and no wide rule may show on it. The browser tests run in Chrome: after a change to the print styles, or with a longer week, print the pages on a Mac too with `scripts/print-in-webkit.swift` (how is at its top).
- `node scripts/weeks-pick.mjs ../parakeet-app --show` writes nothing. It prints what each dinner's page prints and what the list buys, to shop it as a person would, and why each of the other dinners can't be picked.
- The day at About's foot changes by itself when the page's words do.
- When a version of the app with other dinners or allergies goes live, put its commit in `LIVE` in `weeks-pick.mjs` and run `weeks-pick.mjs` and `make-pages.mjs`: About says its own. To leave the weeks as they are, name the commit in `data/weeks.json` after `../parakeet-app`.
- Dinner Tonight's week and Potatoes USA's are out of `/weeks`, the sitemap and search until each group has seen its own. Once one has, take it off `NOT_SEEN_YET` in `weeks-pages.mjs` and in `tests/static/seo.test.mjs`, add its address to `public/sitemap.xml`, and run `make-pages.mjs`.

From January's version on, a list or a recipe somebody shares from the app ends with `/from`: a forward to the home, counted under the source `share`. What it opens can change in `netlify.toml` with no new version of the app.

## The app's beacon

Built from parakeet-app's `docs/SITE-01-BEACON.md` against its contract, `docs/BEACON.md` (a change to the notes goes there first). The app sends `POST /beacon` with its notes; `GET /admin/app?key=ADMIN_KEY` is Umyt's read. The Gate 0 function and its rows are untouched.

Settings in Netlify (Site configuration → Environment variables), never in the repo:

- `BEACON_KEY`: the same 32 letters and digits as the app's `EXPO_PUBLIC_BEACON_KEY`. Without it `/beacon` answers 503 and the app keeps its notes for later; with a wrong `x-beacon-key` header, 401.
- `LAUNCH_AT`: empty until launch day, then that day's start in ISO 8601, e.g. `2027-01-12T00:00:00-06:00`. An install first seen before it is a test install, and it stays under `before_launch` for good, its later rows included. While it is empty every install is there. Android installs are divided by it the same way. A value that isn't a date makes the read answer 503.
- `ADMIN_KEY`: the same as Gate 0's.

What `/beacon` keeps: the notes of a batch that pass BEACON.md §3 are stored in one write, as one value in the Blobs store `app-events`, key `day/hour/<ms>-<16 hex>-batch` (the install, build, version, the kind of phone, the time it arrived, and each note's name, `at` and props; never an IP address or a user agent). Before SITE-18 each note was a value of its own; the read takes both. A batch that can't be stored is a 500, and the app keeps it. A note with an unknown name or prop, a missing prop or a value §3 doesn't allow is dropped, as is one whose `at` is more than 90 days back or 1 day ahead; the batch still answers 204, and the function's log says why, by reason, note and prop, never a value. A body over 64 KB or 200 notes, an install that isn't a lowercase UUID, a build that isn't `release` or `dev` or a `phone` that isn't `iphone` or `android` is a 400. A batch with no `phone` is an iPhone's, since every build before SITE-20 was one (parakeet-app's `docs/SITE-20-SHARES-ANDROID-PHONES-AND-LIDL.md`); so is every row stored before it. At most 2,000 notes per install per UTC day are kept (counters in `app-caps`, deleted after 2 days). The app often sends a batch again because iOS stopped it before it heard the 204, so the install's counter also keeps a short hash of each note of its last batch (its name, `at` and props, and the build that sent it; nothing of the note but the hash): a note already there is left out, isn't counted toward the 2,000, and gets the same 204. While the day has no counter yet, yesterday's is looked at. The answer comes as soon as the batch is stored; the counter is written after it, with Netlify's `context.waitUntil`. A batch of 200 is 3 store calls (4 for the install's first of the day; a copy is 1, or 2 across midnight UTC).

The read: `https://tryparakeet.netlify.app/admin/app?key=KEY` gives JSON with `launch`, `before_launch`, `android` and `dev` (dev rows are only counted, whatever the phone: rows, installs, rows by name). `launch` and `before_launch` count iPhones alone; `android` holds a `launch` and a `before_launch` of its own for Android phones, by the same `LAUNCH_AT` (SITE-20). An install's phone is its latest note's. All four have the same parts:

- `installs`, `rows` and `by_name` (rows by note name; a copy the receiver stored again counts again here, and once everywhere else: every copy from before SITE-18, and since then one that comes days later, one of a batch before the last, or one whose counter couldn't be read or wasn't written yet).
- `social_proof`: `weeks_planned` (each install's week once), `dinners_cooked` (each install, week and night whose last mark is cooked), `shelf_prices_checked`, `groceries_planned_dollars` (each week's last total, added up), `people_who_built_a_week`, `states` (`count` of the 50 states, `by_state` with DC, territories and military mail listed apart, `unmatched`), `likes` (installs whose last thumb on a dinner is up).
- `funnel`: by the Monday (UTC) of each install's first open: `opened`, `setup_done`, `week_built`, `list_opened`, `dinner_cooked`, `second_week_built`, and `onboarding_pages` (installs that reached each page).
- `by_day` (SITE-18): by the day in Dallas of each install's first open (the funnel's), oldest first: `opened`, `store_page` (reached the `store` page), `setup_done`, `week_built`, `paywall_seen`, `free_week`, `code`, `subscribed`. Each install counts once, on its first day, whatever day the later step came. A day with no first open isn't listed.
- `installs_by_version` (SITE-18): each install by the app version its latest note came from, oldest version first; `unknown` when that batch carried none.
- `goals`: `price_typed_within_14_days` and `dinner_cooked_within_7_days` as `reached` `of` the installs whose 14 or 7 days are over, with the `rate`; `paywall` (`seen`, `free_week_started` and `code_started`, each by its own offer, so an install with both counts in both, and `subscribed`); `weeks_built_by_week` for weeks 1 to 8 after the first open (`of` the installs that lived through that week, `built` how many built a week in it, `weeks` how many weeks); `installs_by_chain` (each install's latest; Lidl is last, a chain since SITE-20); `dinners` (`swapped_away`, `hidden`, `thumbs_down`, per dinner; thumbs down are never shown in public).
- `leftovers` (SITE-05): `weeks_with_a_tick` (`ticked` `of` each install's weeks whose list was opened); `kitchen_opened_empty` (`empty` `of` every My Kitchen open); `items`, each install, week and item once: `ended` (swiped 'Gone' or past its day), `gone`, `gone_within_a_day` (a first 'Gone' 0 or 1 days in), `expired` (past its day, even when swiped 'Gone' after), with the two rates of `ended`; `gone_within_a_day_by_item` and `expired_by_item` (largest first); `grocery_days` (`moved_by_tick`, `picked_by_tap`, and `days_from_first_day`: each install and week's last grocery day, for the days -14 to 6); and `note`, what it can't see.
- `shares` (SITE-20): `list` and `recipe` apart, each with `times` (share sheets closed), `done` (how many the phone says were sent, saved or copied), `unknown` (how many it can't tell, as on Android) and `installs` (installs with at least one that wasn't closed without sending).

To delete one person's counts (the privacy page asks them for their App ID; parakeet-app's `docs/SITE-19-DELETE-ONE-APP-IDS-COUNTS.md`): open `https://tryparakeet.netlify.app/admin/app/delete?key=KEY`, paste the App ID, press Find, then Delete. Opening the address never deletes, whatever is in it; only the Delete button does, with a POST. An id that isn't a whole UUID is turned away. It deletes the id's batches and older rows (release and dev), then every hour and day summary of the days that held it, so the next read sums those days again, then its counters, and says "Deleted" only once another look finds the id nowhere. The number is of notes, a copy stored twice counted once, and the days are the notes' own, in Dallas. After 8 seconds of work, or when a store call fails, it says "Not finished yet" and the next press goes on from there. Don't have the read loading while you press Delete: a read that ends after the last look can still keep a summary with the old facts. To check, press Find once the read is done: it says "Not finished yet. Press Delete again." when it sees one, and Delete removes it. The function's log holds counts only, never the id or the key.

The same page takes an email address or a visitor's id, the 24 letters and digits of the website's cookie `pk_v`, for what the website keeps (parakeet-app's `docs/SITE-22-THE-HUNTS-FIXES.md` §2). An address leads to the visitors who left it, and an id to the addresses that visitor left and to whoever else left one of them, since one address is one person. Delete takes the address off the Android list, deletes those visitors' rows, and deletes the hourly summaries with their ids and those days' saved totals, which the next `/admin` and the next clean-up count again from what's left. Another address one of them left besides the one that was typed stays on the list. Once the row that ties an address to a visitor is 90 days old and gone, the address alone no longer leads to that visitor's later rows, nor their id to the address: each is deleted by its own. A Delete pressed in the same seconds as the clean-up, at midnight UTC, can leave the person in that one day's totals, as a number, until its rows go. What is said above of the 8 seconds, of a read loading at the same time and of the log is true here too.

Check `partial: false` and `pending: []` first; if not, read again a minute later. Each closed hour is summed once into `app-summaries`, and a closed day's hours are folded into one day summary, so a read reads raw rows only for the hours still open. A summary keeps facts per install id, so `beacon-prune.mjs` deletes the summaries with the rows once they are 2 years old, every day at midnight UTC, and the read leaves out any older day. The privacy page says so.

Known limits: an hour holding more stored values than one read can fetch (about 8,000, each a batch of up to 200 notes, or a single note from before SITE-18) never sums whole, so the read stays partial; each read loads every day summary kept, which is fine for the first months and would want a monthly rollup at tens of thousands of installs a day.

## Images

The page has no clip. Its images are under `public/media/` (served immutable for a year, so a changed image gets a new name; sources in `CREDITS.md`): `iphone-bezel-v1.webp` is Apple's product bezel converted losslessly from the 672×1371 PNG (pixels untouched; never cropped, faded, shadowed or overlapped, DESIGN.md §7), the phone in every picture. `icon-v1-<px>.webp` is the logo, the app's icon made small for 28, 30 and 34 px, each at 1x, 2x and 3x (28/56/84, 30/60/90, 34/68/102), in one `srcset`; the CSS rounds its corners at 22.37%. The phone's seven screens, `screen-<name>-v1-420.webp` and `-640.webp` (nights, budget, week, list, total, yours and kitchen: the nights question, the budget question, the week, the list, the total card, a price typed in, and My Kitchen with What's left), are the app's own screens, taken live in the iOS simulator on Dec 13, 2026 and committed to parakeet-app's `docs/screens/site/` (SITE-10 §1.2), made into stills by `scripts/make-site-images.sh stills ../parakeet-app/docs/screens/site v1`. A later set takes v2; no placeholder is referenced (SITE-04 §6.7). `scripts/make-site-images.sh` makes the icon's sizes (`icon`), the placeholders (`placeholders`) and, from build 2's PNGs, the real stills (`stills`); `SCREENS="kitchen"` before it makes only the screens named. The bird and the wordmark are inline SVG (`currentColor`). The old placeholder walkthrough (`walkthrough-v1.mp4` and its poster, `scripts/make-placeholder-media.sh`) is no longer referenced by the page.

## Icons

`public/favicon.svg`, `favicon.ico` and `public/assets/*.png` are the app icon (DESIGN.md §7: the head close up, white on sky), made by `scripts/make-icons.mjs` from `scripts/parakeet-icon.svg`, a byte-for-byte copy of parakeet-app's `docs/brand/parakeet-icon.svg` used as it is: rounded at 32 px and in `favicon.svg`, full bleed at 180 px. When the app icon changes, copy the new file over it, run the script and raise the `?v=` on the icon links in the home, Privacy, Terms, Support and `scripts/page-frame.mjs` (then run `make-pages.mjs`); `/assets/` is cached for a year.

## Node

Netlify builds the function on Node 22 (`NODE_VERSION = "22"` in `netlify.toml`). `package.json` says `engines.node >= 20`, but `@netlify/blobs` 11.1.4 declares `node >= 22.12`, so run the tests on Node 22.12 or later, and `scripts/weeks-pick.mjs`, which runs the app's own code, on 22.18 or later; Node 22.22 is what this was built and tested on.

## Known limits

- The visitor's user agent is stored on the pageview cut to 400 characters (`UA_MAX` in `event.mjs`, `ua.slice(0, 400)` in `app.js`; the two must agree), and the bot rule is applied to the stored string at read. The cap is set so the real in-app strings stay whole (TikTok iOS about 280 characters, TikTok Android about 360, with `BytedanceWebview` near the end) and Google's documented Googlebot-smartphone string (200 characters, `Googlebot` at position 153) is caught; the e2e case `exclusions.spec › user agent: googlebot` and the unit cases in `flags.test.mjs` guard it.
- The TikTok in-app regex (`BytedanceWebview|musical_ly|TikTok`) has not run on real traffic; the raw `ua` column is the check. A wrong `inapp` never moves `plan_rate`.
- `total` resolves visitors across every day read (bot > smoke > prestart > gate > no_utm); `days[]` resolves within each UTC day, so a device whose smoke visit was on an earlier day appears under that day's `sources.tiktok` while `total` keeps it in `excluded.smoke`. The read and every own-device check use `total`. It knows only the days that still have rows (90 of them): a device whose smoke visit, or whose visit before the start, was longer ago counts like anyone else's when it comes back, in `days[]` too. So does one from before the start in a day before January 23, 2027 that is counted again after it, because someone in it was deleted on request or `SUMMARY_VERSION` or `GATE_START` was raised; the last of those days goes in late April.
- A row the page sends again, because no answer came to the first, is stored twice, so the raw tallies (`pageviews`, `tap_events_…`, `email_events_…` and the video's) count it twice. People are counted once, and that's what to go by.
- A day in `/admin` is a UTC day: it starts at 6 pm in Dallas (7 pm in summer).
- `leave.avg_seconds` is how long the page was on the screen. It's right from December 28, 2026 on, so read it with `from=2026-12-28`: until SITE-22 went live, a few days before, the time a tab sat in the background or a phone was locked counted too. A tab still open from before that can send one number that's far too high.
- `/admin` shows every day since the first, about 1.5 KB for each source and each link of a day, and Netlify sends at most 6 MB in one answer: with 15 links a day that's about 160 days, and from then on it needs `from=`.
- A press inside the sheet during its first 500 ms is dropped and sends no row, and it leaves the focus in the field: the sheet slides in under the spot where "Android" was pressed, so the second half of a double tap would otherwise press into the email step. A press beside the sheet doesn't close it in the 500 ms after Send either: Send closes the phone's keyboard, the sheet drops, and the second half of a double tap lands there. `tests/e2e/flow.spec.mjs` and `not-sent.spec.mjs` assert the drops; in-sheet clicks in the e2e await `sheetSettled()`.
- A visit to `/weeks`, a week or `/about` counts in `/admin` as the home's does, and no row says which page it was on. From SITE-24 on, `uniques` is everyone who came to any of them, so the rates over it are the whole site's.
- Nothing under `public/` carries a third-party URL, binaries included, except the links a visitor follows: Support's to `https://reportaproblem.apple.com`, Terms' to Apple's license, Privacy's to RevenueCat's terms, the App Store page (`https://apps.apple.com/us/app/id6837571317`), the recipe groups' sites on the home and About, and each dinner's own page on its free week (the pages load nothing from them; Apple's badge, `public/download-on-the-app-store.svg`, is Apple's file byte for byte, checked by its SHA-256); an image or clip with encoder metadata naming a URL fails the static test `no http(s) URL inside the binary files`.
