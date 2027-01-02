(function () {
  'use strict';

  var doc = document;
  var win = window;
  var root = doc.documentElement;

  var ENDPOINT = '/api/event';
  var COOKIE = 'pk_v';
  var NINETY_DAYS = 90 * 24 * 60 * 60;

  /* ---------- the device, first: an Android phone gets its own words and its own bar (html.android) ---------- */

  var ua = navigator.userAgent || '';
  var device = (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) ? 'ios'
    : /Android/.test(ua) ? 'android' : 'other';
  var android = device === 'android';
  if (android) root.classList.add('android');

  /* ---------- --screen-h: innerHeight in px, only where svh units are unknown ---------- */

  var hasSvh = false;
  try { hasSvh = !!(win.CSS && win.CSS.supports && win.CSS.supports('height', '1svh')); } catch (e) {}
  if (!hasSvh) {
    var setScreenH = function () {
      try { root.style.setProperty('--screen-h', (win.innerHeight || root.clientHeight) + 'px'); } catch (e) {}
    };
    setScreenH();
    win.addEventListener('resize', setScreenH);
    win.addEventListener('orientationchange', setScreenH);
  }

  /* ---------- --cta-h: the pinned bar's measured height (styles.css has a fallback) ---------- */

  var cta = doc.querySelector('.cta');
  function setCtaH() {
    try { if (cta && cta.offsetHeight) root.style.setProperty('--cta-h', cta.offsetHeight + 'px'); } catch (e) {}
    placeBar();
  }

  /* ---------- the bar's place: pinned, or in the page in a window too short for it ----------
     The bar stays pinned to the bottom unless the window is too short for the header, the words, a 200 px
     phone with its tile's padding and the bar together (DESIGN.md §4); then it sits in the page under the
     first screen (html.bar-in-page, styles.css). styles.css puts it there by the window's height alone,
     with heights measured in a stand-in font, and with the script off that is all there is; here the
     page itself is measured, so a window where the words take more lines than those heights allow (the
     H1's third line under about 280 wide) is caught too, and once it is measured (html.bar-measured) those
     heights give way to it, so a window where the words take fewer lines keeps the bar pinned (under 360
     wide, where they count a two-line answer line). Each part is measured as it is either way (the
     bar without the bottom edge it gets in the page), so the answer never flips back by itself. The
     window's height is the layout's (the small viewport on a phone, as svh is), so toolbars that slide
     away as the page scrolls never move the bar. */

  var topBar = doc.querySelector('.top');
  var firstWords = doc.querySelector('.first-words');
  var firstTile = doc.querySelector('.first-tile');
  function placeBar() {
    try {
      if (!cta || !topBar || !firstWords || !firstTile) return;
      var short = false;
      var bar = cta.getBoundingClientRect().height;
      if (bar) {
        var tile = win.getComputedStyle(firstTile);
        var needs = topBar.getBoundingClientRect().height +
          firstWords.getBoundingClientRect().height + parseFloat(win.getComputedStyle(firstWords).marginBottom) +
          200 + parseFloat(tile.paddingTop) + parseFloat(tile.paddingBottom) +
          bar - parseFloat(win.getComputedStyle(cta).borderBottomWidth);
        short = needs > (root.clientHeight || win.innerHeight) + 0.5;
      }
      root.classList.toggle('bar-in-page', short);
      root.classList.toggle('bar-measured', !!bar);   // then the measure decides, both ways, not styles.css's heights
      if (barPlaced) barPlaced();   // the story's focus line hangs on the bar's place and height (below)
    } catch (e) {}
  }
  var barPlaced = null;

  setCtaH();
  win.addEventListener('resize', placeBar);
  try {
    if (cta && win.ResizeObserver) new win.ResizeObserver(setCtaH).observe(cta);
    else win.addEventListener('resize', setCtaH);
  } catch (e) {}

  /* ---------- visitor id (one first-party cookie) ---------- */

  function randomId() {
    var bytes = null;
    try {
      if (win.crypto && win.crypto.getRandomValues) {
        bytes = new Uint8Array(16);
        win.crypto.getRandomValues(bytes);
      }
    } catch (e) { bytes = null; }
    var out = '';
    var alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    for (var i = 0; i < 24; i++) {
      var n = bytes ? bytes[i % 16] ^ (i * 31) : Math.floor(Math.random() * 256);
      out += alphabet[n % alphabet.length];
    }
    return out;
  }

  function readCookie(name) {
    var parts = (doc.cookie || '').split(';');
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].replace(/^\s+/, '');
      if (p.indexOf(name + '=') === 0) return p.slice(name.length + 1);
    }
    return '';
  }

  var vid = readCookie(COOKIE);
  if (!/^[a-z0-9]{24}$/.test(vid)) {
    vid = randomId();
    try {
      doc.cookie = COOKIE + '=' + vid + '; Max-Age=' + NINETY_DAYS + '; Path=/; SameSite=Lax' +
        (win.isSecureContext === true ? '; Secure' : '');
    } catch (e) {}
  }

  /* ---------- context ---------- */

  /* The addresses of the part on wasted food and food allergies (SITE-31). A link there can stand on a site about allergies,
     or in a newsletter that puts tags of its own in every link. What somebody is allergic to is nobody's business, so a visit
     that lands there says neither: it's a plain visit to the home, as if the address had been typed. One that comes from a
     page of ours says that, as every other visit from there does: without it, these alone would have none. */
  var PART = /^#(more-questions|food-allergies|food-allergies-open)$/;
  var plain = PART.test(location.hash);

  var params;
  try { params = plain ? null : new URLSearchParams(location.search); } catch (e) { params = null; }
  function param(name) {
    var v = params ? params.get(name) : null;
    return v ? String(v).slice(0, 100) : '';
  }

  function refOrigin(v) {
    if (!v) return '';
    try { var o = new URL(v).origin; return o === 'null' ? '' : o; } catch (e) {}
    var m = /^[a-z]+:\/\/[^\/?#]+/i.exec(v);
    return m ? m[0] : '';
  }

  var inapp = /BytedanceWebview|musical_ly|TikTok/i.test(ua) ? 'tiktok'
    : /Instagram/i.test(ua) ? 'instagram'
    : /FBAN|FBAV|FB_IAB|FBIOS|FB4A/.test(ua) ? 'facebook' : 'none';

  var base = {
    vid: vid,
    utm_source: param('utm_source'),
    utm_medium: param('utm_medium'),
    utm_campaign: param('utm_campaign'),
    utm_content: param('utm_content'),
    device: device,
    inapp: inapp,
    ref: plain && refOrigin(doc.referrer) !== location.origin ? '' : refOrigin(doc.referrer),
    page: location.pathname.toLowerCase().replace(/(\/index)?(\.html)?\/*$/, '') || '/'
  };

  /* ---------- transport ---------- */

  /* ms by a clock that only goes forward, whatever becomes of the phone's own */
  function now() { return win.performance && win.performance.now ? win.performance.now() : Date.now(); }

  function payload(event, extra) {
    var row = { event: event, ts: new Date().toISOString() };
    for (var k in base) if (Object.prototype.hasOwnProperty.call(base, k)) row[k] = base[k];
    if (extra) for (var j in extra) if (Object.prototype.hasOwnProperty.call(extra, j)) row[j] = extra[j];
    return JSON.stringify(row);
  }

  function post(body, attempt) {
    attempt = attempt || 1;
    var retry = function () { if (attempt < 3) setTimeout(function () { post(body, attempt + 1); }, 600 * attempt); };
    try {
      if (!win.fetch) { xhr(body); return; }
      request(body).then(function (r) { if (!r.ok && r.status !== 400) retry(); }, retry);
    } catch (e) { xhr(body); }
  }

  function request(body) {
    return win.fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
      keepalive: true,
      credentials: 'same-origin',
      cache: 'no-store'
    });
  }

  function xhr(body, answer) {
    try {
      var x = new XMLHttpRequest();
      x.open('POST', ENDPOINT, true);
      x.setRequestHeader('Content-Type', 'application/json');
      if (answer) x.onloadend = function () { answer(x.status, x.responseText); };
      x.send(body);
    } catch (e) {}
  }

  /* A row whose answer the page waits for: answer(status, the answer's text), the status 0 when none came */
  function ask(body, answer) {
    try {
      if (!win.fetch) { xhr(body, answer); return; }
      request(body).then(function (r) {
        r.text().then(function (text) { answer(r.status, text); }, function () { answer(r.status, ''); });
      }, function () { answer(0, ''); });
    } catch (e) { xhr(body, answer); }
  }

  function send(event, extra) { post(payload(event, extra)); }

  function beacon(event, extra) {
    var body = payload(event, extra);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, body)) return;
    } catch (e) {}
    post(body);
  }

  /* ---------- taps: the row goes first, then the action, inside the gesture ----------
     Apple's badge and the computer's "Get it for iPhone" (app_store, SITE-16) are plain links to the App Store
     page: the row goes the way the leave goes (beacon, above: sendBeacon, else post with keepalive; SITE-18),
     so it outlives the page, and the link then leaves in the same tab as it would with the script off.
     "Android" stays on the page: its row is sent with post, and it opens the sheet on its email step. */

  var tapButtons = doc.querySelectorAll('[data-tap]');
  for (var b = 0; b < tapButtons.length; b++) {
    tapButtons[b].addEventListener('click', onTap);
  }

  function onTap() {
    var button = this.getAttribute('data-tap') || '';
    try {
      if (button === 'app_store') beacon('tap', { button: button });
      else send('tap', { button: button });
    } catch (e) {}
    try {
      if (button === 'android') openSheet();
    } catch (e) {}
  }

  /* A free week that was printed, or whose list was sent or copied: weeks.js says so, once a visit (SITE-30). The row goes
     the way the App Store's does, since the page may be behind the printer's or the share sheet's window by then. */
  doc.addEventListener('week-tap', function (ev) { beacon('tap', { button: ev.detail }); });

  /* ---------- events ---------- */

  var evidence = {};
  try {
    evidence = {
      ua: ua.slice(0, 400),
      wd: navigator.webdriver === true,
      scr: (win.screen ? win.screen.width + 'x' + win.screen.height : '').slice(0, 12)
    };
  } catch (e) { evidence = {}; }
  send('pageview', evidence);

  /* The seconds the page is on the screen (SITE-22 §5): each time it goes out of sight, all of them so far are sent. A tab
     in the background or a locked phone adds none, and a page nobody looked at sends none.
     Hero B has no clip: no video row and no video state on the leave beacon. */
  var shown = 0;     // ms, of the stretches that are over
  var since = null;  // when this stretch began; null while the page is out of sight
  function look() {
    if (since === null && doc.visibilityState !== 'hidden') since = now();
  }
  function leave() {
    if (since === null) return;
    shown += now() - since;
    since = null;
    beacon('leave', { seconds: Math.round(shown / 1000) });
  }
  look();
  win.addEventListener('pagehide', leave);
  win.addEventListener('pageshow', look);
  doc.addEventListener('visibilitychange', function () {
    if (doc.visibilityState === 'hidden') leave(); else look();
  });

  /* The seen event watched the yearly plan's price in the sheet's plan step, which closed on launch day
     (SITE-16), so the page no longer sends it */

  var reduced = false;   // closeSheet, the sheet's steps and the rise below the first screen read it
  try { reduced = !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}

  var wide = null;   // the computer's layout, 900 px wide and up: the story's focus line and fitSheet read it
  try { wide = win.matchMedia ? win.matchMedia('(min-width: 900px)') : null; } catch (e) {}

  /* ---------- Android's band: once per load, where the bar shows (a phone's layout), never with Reduce
     Motion; it crosses the button from 1 s after now, and the class goes when it ends (styles.css) ---------- */

  try { if (android && !reduced && !(win.matchMedia && win.matchMedia('(min-width: 900px)').matches)) {
    var finalButton = cta && cta.querySelector('.btn-final');
    if (finalButton) {
      var endBand = function () { finalButton.classList.remove('band'); };
      finalButton.addEventListener('animationend', endBand);
      finalButton.addEventListener('animationcancel', endBand);
      finalButton.classList.add('band');
    }
  } } catch (e) {}

  /* ---------- the rise below the first screen: each part, once, the first time it scrolls into view ----------
     Only a part whose top is out of sight at load waits (.wait, styles.css): below the window, or under the
     bar where the bar is pinned over the window's bottom (the headline under a phone's first screen, which
     waits unseen behind it); one already in sight never moves, and with the script off nothing waits. It
     rises once 12% of it shows, as the boards do it, counted above the bar where the bar is pinned, and
     above the window's bottom where the bar sits in the page or isn't shown. The bar can change with the window (a turn, a window
     crossing 900 wide or a short window's height), so after a resize the observer is built again with the
     bar as it is then, for the parts still waiting. */

  try { if (!reduced && 'IntersectionObserver' in win) {
    var reveals = doc.querySelectorAll('[data-reveal]');
    var windowH = win.innerHeight || root.clientHeight;
    var revealObs = null;
    var revealBarH = -1;
    var pinnedBarH = function () {
      try { if (cta && cta.offsetHeight && win.getComputedStyle(cta).position === 'fixed') return cta.offsetHeight; } catch (e) {}
      return 0;
    };
    var watchReveal = function () {
      var barH = pinnedBarH();
      if (barH === revealBarH) return;
      revealBarH = barH;
      if (revealObs) revealObs.disconnect();
      revealObs = new IntersectionObserver(function (entries, obs) {
        for (var i = 0; i < entries.length; i++) {
          if (!entries[i].isIntersecting) continue;
          var part = entries[i].target;
          obs.unobserve(part);
          if (!part.classList.contains('wait')) continue;   // an address landed on it, and it is in place already
          part.classList.remove('wait');
          part.classList.add('in');
        }
      }, { threshold: 0.12, rootMargin: '0px 0px ' + (-barH) + 'px 0px' });
      for (var w = 0; w < reveals.length; w++) if (reveals[w].classList.contains('wait')) revealObs.observe(reveals[w]);
    };
    var shownH = windowH - pinnedBarH();
    for (var rv = 0; rv < reveals.length; rv++) {
      if (reveals[rv].getBoundingClientRect().top > shownH) reveals[rv].classList.add('wait');
    }
    watchReveal();
    var revealRaf = 0;
    win.addEventListener('resize', function () {
      if (revealRaf) return;
      revealRaf = win.requestAnimationFrame(function () { revealRaf = 0; watchReveal(); });
    });
  } } catch (e) {}

  /* ---------- a rise plays once ----------
     The two stores tiles show in one layout each, so a window crossing 900 wide shows one anew. Once its
     rise has ended (or was cut short as its layout hid it), it is marked .risen and rests (styles.css). The
     computer's, hidden at load in a phone's layout, rests once the first screen's rise has ended. This
     script is deferred, so on a slow load that rise may have ended before it runs: then it rests at once. */

  var firstStores = doc.querySelector('.first-stores');
  var phoneStores = doc.querySelector('.stores');
  var onRisen = function (ev) {
    var el = ev.target;
    if (!el || !el.classList) return;
    if (el === firstStores || (el === phoneStores && el.classList.contains('in'))) el.classList.add('risen');
    else if (firstStores && el.classList.contains('first-tile') && !firstStores.getClientRects().length) firstStores.classList.add('risen');
  };
  doc.addEventListener('animationend', onRisen);
  doc.addEventListener('animationcancel', onRisen);
  var riseOver = function (el) {
    if (!el || !el.getAnimations) return false;
    var played = el.getAnimations();
    for (var i = 0; i < played.length; i++) if (played[i].playState !== 'finished') return false;
    return true;
  };
  try {
    if (firstStores && (firstStores.getClientRects().length ? riseOver(firstStores) : riseOver(doc.querySelector('.first-tile')))) {
      firstStores.classList.add('risen');
    }
  } catch (e) {}

  /* ---------- the story's focus ----------
     The line in focus is the last one whose text has crossed the focus line (SITE-04 §6.3): on a phone,
     halfway between the held tile's bottom and the bar's top, the middle of the room a line shows in; on a
     computer (900 up), the window's middle. Where the phone's tile isn't held (html.bar-in-page) the
     window's top stands for its bottom, and where the bar isn't pinned the window's bottom stands for its
     top, so with neither the phone's line is the middle too. The tile's bottom is where it ends while held,
     wherever the page is scrolled: the pin's sticky top, the tile's place in the pin as laid out (not as
     its rise moves it) and its height. One IntersectionObserver, its root running from far above the
     window down to that line, so a line inside it has crossed, a fast jump past the story included; no
     scroll listener. The line moves with the window, the bar's place and height and the tile's size, so on
     a resize, once the bar has been placed and as the tile changes size it is worked out again a frame
     later, and only where it has moved half a pixel or more is the observer built again, the old one
     disconnected; the new one's first report gives the line in focus again. The line in focus is ink and
     the phone shows its screen (styles.css), at once with Reduce Motion; with the script off every line is
     ink and the first screen shows. */

  var story = doc.querySelector('.story');
  try { if (story && 'IntersectionObserver' in win) {
    var storyLines = story.querySelectorAll('.story-line');
    var storyShots = story.querySelectorAll('.shot');
    var storyPin = story.querySelector('.story-pin');
    var storyTile = story.querySelector('.story-tile');
    var crossed = [];
    var focusAt = -1;
    var storyObs = null;
    var storyMargin = null;   // the observer's bottom margin: '-50%' on a computer, px above the window's bottom on a phone
    var storyRaf = 0;
    var setFocus = function (n) {
      if (n === focusAt) return;
      focusAt = n;
      for (var i = 0; i < storyLines.length; i++) storyLines[i].classList.toggle('on', i === n);
      for (var j = 0; j < storyShots.length; j++) storyShots[j].classList.toggle('on', j === n);
    };
    var focusMargin = function () {
      if (wide && wide.matches) return '-50%';
      var windowH = win.innerHeight || root.clientHeight;
      var tileEnd = 0;   // the held tile's bottom, or the window's top where it isn't held
      var pinStyle = storyPin && storyTile ? win.getComputedStyle(storyPin) : null;
      if (pinStyle && /sticky/.test(pinStyle.position)) {
        tileEnd = (parseFloat(pinStyle.top) || 0) + storyTile.offsetTop + storyTile.getBoundingClientRect().height;
      }
      var barTop = windowH;   // the pinned bar's top, or the window's bottom where it sits in the page
      if (cta && cta.offsetHeight && win.getComputedStyle(cta).position === 'fixed') barTop = cta.getBoundingClientRect().top;
      return -Math.round((windowH - (tileEnd + barTop) / 2) * 100) / 100;
    };
    var watchStory = function () {
      storyRaf = 0;
      var margin = focusMargin();
      if (storyObs && (margin === storyMargin ||
          (typeof margin === 'number' && typeof storyMargin === 'number' && Math.abs(margin - storyMargin) < 0.5))) return;
      storyMargin = margin;
      if (storyObs) storyObs.disconnect();
      crossed = [];
      storyObs = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          for (var k = 0; k < storyLines.length; k++) if (storyLines[k] === entries[i].target) crossed[k] = entries[i].isIntersecting;
        }
        var n = 0;
        for (var m = 0; m < storyLines.length; m++) if (crossed[m]) n = m;
        setFocus(n);
      }, { rootMargin: '100000px 0px ' + (typeof margin === 'number' ? margin + 'px' : margin) + ' 0px' });
      for (var l = 0; l < storyLines.length; l++) storyObs.observe(storyLines[l]);
    };
    var queueStory = function () {
      if (!storyRaf) storyRaf = win.requestAnimationFrame(watchStory);
    };
    setFocus(0);
    story.classList.add('focus');
    watchStory();
    barPlaced = queueStory;
    win.addEventListener('resize', queueStory);
    win.addEventListener('load', queueStory);
    if (wide && wide.addEventListener) wide.addEventListener('change', queueStory);
    else if (wide && wide.addListener) wide.addListener(queueStory);
    try { if (storyTile && win.ResizeObserver) new win.ResizeObserver(queueStory).observe(storyTile); } catch (e) {}
  } } catch (e) {}

  /* ---------- the story's fourth line, in the middle of its step on a computer ----------
     Its step is the taller one that holds the tile until line 4 reaches the header (styles.css), so the
     line's place there follows from its height: measured here, and again whenever its box changes (the
     width, the fonts). With the script off it sits where a one-line line would. */

  try { if (story && win.ResizeObserver) {
    var line4 = story.querySelector('.story-step:last-child .story-line');
    if (line4) {
      var setLine4 = function () {
        var h = line4.getBoundingClientRect().height;
        if (h) line4.parentNode.style.setProperty('--line-4-h', h + 'px');
      };
      setLine4();   // at once too, so the page below has its place when an address lands on it
      new win.ResizeObserver(setLine4).observe(line4);
      if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(setLine4, function () {});
    }
  } } catch (e) {}

  /* ---------- the addresses that open the card under the pair (SITE-31) ----------
     #more-questions is the card's own row. #food-allergies and #food-allergies-open, where /allergies leads, are the title of
     the second card inside it: with every answer closed, and with all of that card's open. A landing is the same however it
     comes: the page opened there, a link tapped here, or tapped again, which changes no address. What the address leads to
     opens first, in place at once, with no rise. Then the page lands there, 16 px above it (its scroll-margin-top), and the
     keyboard and VoiceOver start there: the browser's own landing came while it was closed. The row draws its focus ring once
     a key is pressed (.landed, styles.css). Whoever goes back finds the link they tapped where it stood, though the part is
     open above it now. What stands after a # never reaches a server, and nothing here sends or keeps it, nor that somebody
     opened a question. */

  var moreRow = doc.getElementById('more-questions');
  function land() {
    var spot = PART.test(win.location.hash) && doc.getElementById(win.location.hash.slice(1));
    if (!spot || !moreRow) return;
    var more = moreRow.parentNode;
    more.open = true;
    more.classList.remove('wait', 'in');
    if (spot !== moreRow) {
      var answers = more.querySelectorAll('details');
      var card = spot.closest('.ask-group');
      for (var i = 0; i < answers.length; i++) answers[i].open = spot.id === 'food-allergies-open' && card.contains(answers[i]);
    }
    moreRow.classList.add('landed');
    spot.scrollIntoView();
    spot.focus({ preventScroll: true });
  }
  if (moreRow) {
    var tapped = null;   // the link here that led to the part last, and where it stood in the window
    try { land(); } catch (e) {}
    win.addEventListener('hashchange', function () {
      if (root.classList.contains('sheet-open')) return;   // the page behind the sheet stays as it is
      if (!tapped || PART.test(win.location.hash)) { land(); return; }
      win.scrollBy(0, tapped.link.getBoundingClientRect().top - tapped.top);
      tapped.link.focus({ preventScroll: true });
    });
    doc.addEventListener('click', function (ev) {
      var link = ev.target && ev.target.closest && ev.target.closest('a');
      if (!link || !link.hash || ev.metaKey || ev.ctrlKey || ev.shiftKey) return;   // the last three open it elsewhere
      tapped = PART.test(link.hash) ? { link: link, top: link.getBoundingClientRect().top } : null;
      if (link.hash === win.location.hash) setTimeout(land, 0);   // once the browser has made its own jump
    });
    doc.addEventListener('keydown', function () { moreRow.classList.remove('landed'); });
  }

  /* ---------- sheet ---------- */

  var sheetRoot = doc.getElementById('sheet');
  var panel = doc.getElementById('sheet-panel');
  var emailStep = doc.getElementById('step-2');
  var doneStep = doc.getElementById('step-3');
  var emailForm = doc.getElementById('email-form');
  var emailInput = doc.getElementById('email');
  var sendButton = emailForm.querySelector('button[type="submit"]');
  var doneEmails = doc.querySelectorAll('.done-email');
  var notSent = doc.getElementById('not-sent') || doc.createElement('p'); // a page loaded just before SITE-22 went live has no line
  var ANSWER_MS = 10000;   // how long an address waits for the server's yes
  var waiting = null;   // the press of Send that has no answer yet
  var lastFocus = null;
  var scrollY = 0;
  var sheetOpen = false;
  var closeTimer = 0;
  var SETTLE_MS = 500;   // presses inside the sheet are dropped this long after it opens (see below)
  var openedAt = 0;
  var sentAt = 0;   // when Send was last pressed on an address that goes (see below)
  var settleTimer = 0;

  /* The sheet holds only Android's email step (SITE-16): the plan step closed with the reservations. The done
     line (step 3) sits inside it, as on the boards, and shows under the emptied field, rising in 200 ms with
     a 4 px rise (styles.css). Opening shows the email step at once: the sheet itself moves. */
  function showStep(n, animate) {
    var done = n === 3;
    emailStep.hidden = false;
    doneStep.classList.remove('step-in');
    if (done && doneStep.hidden && animate && !reduced) doneStep.classList.add('step-in');
    doneStep.hidden = !done;
    panel.scrollTop = 0;
  }

  /* The field and Send: ready, waiting for the server's answer, or done. Waiting, the address stays and can't be
     changed, and Send looks disabled and does nothing, but keeps the focus. Done, the field is empty and both are
     disabled. While the field is empty the button only looks disabled (styles.css, :placeholder-shown), so an
     autofill that fires no input event never blocks it. */
  function setEmailState(state) {
    emailInput.disabled = state === 'done';
    emailInput.readOnly = state === 'waiting';
    sendButton.disabled = state === 'done';
    sendButton.setAttribute('aria-disabled', String(state === 'waiting'));
  }

  /* "Android" opens the sheet straight on its email step, with Android's words and its plan, android (SITE-03
     §1), and focuses the field inside the tap, so the keyboard opens; the panel then doesn't take the focus
     back. */
  function openSheet() {
    if (sheetOpen) return;
    sheetOpen = true;
    openedAt = Date.now();
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
    if (settleTimer) clearTimeout(settleTimer);
    sheetRoot.classList.remove('settled');
    settleTimer = setTimeout(function () {
      settleTimer = 0;
      if (sheetOpen) sheetRoot.classList.add('settled');   // observable: the guard window has passed
    }, SETTLE_MS);
    lastFocus = doc.activeElement;
    scrollY = win.pageYOffset || root.scrollTop || 0;
    doc.body.style.top = -scrollY + 'px';
    showStep(2);
    emailInput.value = '';
    emailInput.removeAttribute('aria-invalid');
    emailInput.classList.remove('shake');
    notSent.hidden = true;
    setEmailState('ready');
    sheetRoot.hidden = false;
    // the scroll bar's width, where the window has a classic one: the lock gives it back (styles.css)
    try { root.style.setProperty('--sb', Math.max(0, win.innerWidth - root.clientWidth) + 'px'); } catch (e) {}
    root.classList.add('sheet-open');
    fitSheet();
    try { emailInput.focus({ preventScroll: true }); } catch (e) { emailInput.focus(); }
    win.requestAnimationFrame(function () {
      win.requestAnimationFrame(function () {
        if (!sheetOpen) return;   // closed in the meantime: nothing to show
        sheetRoot.classList.add('open');   // the field has the focus
      });
    });
  }

  function closeSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    waiting = null;   // an address on its way still goes; what becomes of it shows nowhere any more
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
    sheetRoot.classList.remove('settled');
    sheetRoot.classList.remove('open');
    try { doc.activeElement && doc.activeElement.blur(); } catch (e) {}
    root.classList.remove('sheet-open');
    try { root.style.removeProperty('--sb'); } catch (e) {}
    doc.body.style.top = '';
    try { win.scrollTo(0, scrollY); } catch (e) {}
    var done = function () {
      closeTimer = 0;
      // nothing in here may leave the sheet open
      try { sheetRoot.hidden = true; } catch (e) {}
      try { panel.style.bottom = ''; } catch (e) {}
      try { if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); } catch (e) {}
    };
    if (reduced) done(); else closeTimer = setTimeout(done, 320);
  }

  /* The phone's bottom sheet sits on what the visual viewport leaves (an open keyboard, a pinch zoom); the
     computer's dialog stays in the middle of the window, so it never takes that offset */
  function fitSheet() {
    var vv = win.visualViewport;
    if (!vv) return;
    root.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    var offset = Math.max(0, Math.round((win.innerHeight || vv.height) - (vv.height + vv.offsetTop)));
    panel.style.bottom = sheetOpen && !(wide && wide.matches) ? offset + 'px' : '';
  }

  if (win.visualViewport) {
    var fitRaf = 0;
    var onViewport = function () {
      if (!sheetOpen || fitRaf) return;
      fitRaf = win.requestAnimationFrame(function () { fitRaf = 0; fitSheet(); });
    };
    win.visualViewport.addEventListener('resize', onViewport);
    win.visualViewport.addEventListener('scroll', onViewport);
  }

  /* The sheet slides in under the spot where "Android" was pressed, so the second half of a double tap would
     land on "Send" or the field. A press anywhere inside the sheet during its first SETTLE_MS is dropped
     here, in the capture phase, before any handler runs: no row, no step change, no close. Its mousedown is
     dropped too, so the press doesn't take the focus from the field. Keyboard presses are not affected. */
  sheetRoot.addEventListener('click', function (ev) {
    if (!sheetOpen || Date.now() - openedAt >= SETTLE_MS) return;
    ev.stopPropagation();
    ev.preventDefault();
  }, true);
  sheetRoot.addEventListener('mousedown', function (ev) {
    if (sheetOpen && Date.now() - openedAt < SETTLE_MS) ev.preventDefault();
  }, true);

  sheetRoot.addEventListener('click', function (ev) {
    var t = ev.target;
    while (t && t !== sheetRoot) {
      if (t.hasAttribute && t.hasAttribute('data-close')) {
        ev.preventDefault();
        // Send closes the phone's keyboard and the sheet drops, so the second half of a double tap on Send lands beside it
        if (t.tagName === 'BUTTON' || now() - sentAt >= SETTLE_MS) closeSheet();
        return;
      }
      t = t.parentNode;
    }
  });

  doc.addEventListener('keydown', function (ev) {
    if (!sheetOpen) return;
    if (ev.key === 'Escape' || ev.key === 'Esc') { closeSheet(); return; }
    if (ev.key === 'Tab') {
      var focusables = panel.querySelectorAll(
        'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), ' +
        'a[href]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])'
      );
      var list = [];
      for (var i = 0; i < focusables.length; i++) {
        var f = focusables[i];
        if (f.offsetParent !== null) list.push(f);
      }
      if (!list.length) return;
      var first = list[0], last = list[list.length - 1];
      if (ev.shiftKey && (doc.activeElement === first || doc.activeElement === panel)) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && doc.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });

  function validEmail(v) {
    if (!v || v.length > 254) return false;
    if (emailInput.checkValidity && !emailInput.checkValidity()) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }

  function shake() {
    emailInput.setAttribute('aria-invalid', 'true');
    emailInput.classList.remove('shake');
    void emailInput.offsetWidth; // restarts the shake on a repeat press
    emailInput.classList.add('shake');
    emailInput.focus();
  }

  emailForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (waiting) return;
    notSent.hidden = true;
    var v = (emailInput.value || '').trim();
    if (!validEmail(v)) { shake(); return; }
    emailInput.removeAttribute('aria-invalid');
    sentAt = now();
    // The phone's keyboard closes. The focus stays in the sheet, a computer's on Send, so that Enter sends again after a no.
    try {
      emailInput.blur();
      if (!panel.contains(doc.activeElement)) (wide && wide.matches ? sendButton : panel).focus({ preventScroll: true });
    } catch (e) {}
    sendAddress(v);
  });

  /* The address, and the truth about it (SITE-22 §1): the done line shows only after the server's yes, its 204. Any
     other answer, or no yes within ANSWER_MS, leaves the address in the field with the line under it that it
     didn't send; an address the server turns away shakes the field, as one the page turns away does. A
     connection that drops is tried again inside that time, as every row is (post), and with the sheet closed so
     is any other no. A yes that comes later still counts while that address is in the field. */
  function sendAddress(v) {
    var press = waiting = {};
    var over = false;   // no more tries
    var body = payload('email', { email: v, plan: 'android' });
    var tries = 0;
    function no(show) {
      over = true;
      if (waiting !== press) return;
      waiting = null;
      setEmailState('ready');
      show();
    }
    function didNotSend() { no(function () { notSent.hidden = false; }); }
    function go() {
      tries += 1;
      ask(body, function (status, text) {
        if (status === 204) { if (sheetOpen && (emailInput.value || '').trim() === v) sent(v); }
        else if (status === 400 && text.indexOf('"bad email"') !== -1) no(shake);
        else if (tries === 3 || (status !== 0 && waiting === press)) didNotSend();
        else setTimeout(function () { if (!over) go(); }, 600 * tries);
      });
    }
    setEmailState('waiting');
    setTimeout(didNotSend, ANSWER_MS);
    go();
  }

  function sent(v) {
    waiting = null;
    notSent.hidden = true;
    for (var d = 0; d < doneEmails.length; d++) doneEmails[d].textContent = v;
    emailInput.value = '';
    setEmailState('done');
    showStep(3, true);
    win.requestAnimationFrame(function () {
      try { panel.focus({ preventScroll: true }); } catch (e) {}
      fitSheet();
    });
  }

  emailInput.addEventListener('input', function () { emailInput.removeAttribute('aria-invalid'); emailInput.classList.remove('shake'); });
  emailInput.addEventListener('animationend', function () { emailInput.classList.remove('shake'); });
})();
