// The two buttons at the top of a free week. Each shows only where it works, and neither with the script off. TikTok, Instagram,
// Facebook and Pinterest open a page in a browser of their own that can't be counted on to print: there, one line in the
// buttons' place says how to. The page keeps the buttons' room until this has run.
//
// "Send this list" opens the phone's own share sheet with the list in words, the way the app writes one it shares. A browser that
// can't share says "Copy this list", and copies it.
//
// Print and Send are counted, each once a visit (SITE-30): this says so, and app.js sends the row.
(function () {
  'use strict';

  var counted = {};
  function count(button) {
    if (counted[button]) return;
    counted[button] = true;
    document.dispatchEvent(new CustomEvent('week-tap', { detail: button }));
  }

  // However a print starts, by the button below or by the browser's own way, where the browser tells the page
  var printed = function () { count('print'); };
  window.addEventListener('beforeprint', printed);
  try {
    var paper = window.matchMedia('print');
    var turned = function () { if (paper.matches) printed(); };
    if (paper.addEventListener) paper.addEventListener('change', turned); else paper.addListener(turned);
  } catch (e) { /* beforeprint alone, then */ }

  if (/BytedanceWebview|musical_ly|TikTok|Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|Pinterest/i.test(navigator.userAgent)) {
    var how = document.createElement('p');
    how.className = 'week-how';
    how.textContent = 'To print it, open this page in Safari or Chrome.';
    document.querySelector('.week-do').replaceWith(how);
    return;
  }

  var print = document.querySelector('[data-print]');
  var send = document.querySelector('[data-send]');

  if (window.print) {
    print.hidden = false;
    print.addEventListener('click', function () { printed(); window.print(); });
  } else {
    print.remove();
  }

  var wordsOf = function (el) { return el.textContent.replace(/\s+/g, ' ').trim(); };

  // The title, each section with its foods and their packs ("Diced tomatoes, low sodium, 2 packs, 14.5 oz each"), or Lent's dates
  // with their dinners, and the page's address
  function listInWords() {
    var lines = [wordsOf(document.querySelector('h1')).replace(/\.$/, '')];
    document.querySelectorAll('.week .week-foods section').forEach(function (section) {
      var name = section.querySelector('h3');   // a section that goes on in the list's second half has none there
      if (name) lines.push('', wordsOf(name));
      section.querySelectorAll('.food').forEach(function (food) {
        var pack = wordsOf(food.querySelector('.food-pack'));
        lines.push(wordsOf(food.querySelector('.food-name')) + ', ' + pack.charAt(0).toLowerCase() + pack.slice(1));
      });
    });
    document.querySelectorAll('.week-nights .week-tile').forEach(function (night, i) {
      if (i === 0) lines.push('');
      lines.push(wordsOf(night.querySelector('h2')) + ': ' + wordsOf(night.querySelector('a')));
    });
    var address = document.querySelector('link[rel="canonical"]').href;
    lines.push('', address + '?utm_source=sent&utm_campaign=' + address.split('/').pop());
    return lines.join('\n');
  }

  // The way before the clipboard's own: an app's browser on Android has this one alone
  function copyTheOldWay(words) {
    var put = function (event) {
      event.clipboardData.setData('text/plain', words);
      event.preventDefault();
    };
    document.addEventListener('copy', put);
    var copied = document.execCommand('copy');
    document.removeEventListener('copy', put);
    if (!copied) throw new Error('nothing copies here');
  }

  var COPY = 'Copy this list';
  var back;

  function copy() {
    var words = listInWords();
    var copying = navigator.clipboard ? navigator.clipboard.writeText(words) : Promise.reject();
    copying.catch(function () { copyTheOldWay(words); }).then(function () {
      count('send');
      send.textContent = 'Your list is copied.';
      clearTimeout(back);
      back = setTimeout(function () { send.textContent = COPY; }, 5000);
    }, function () { send.hidden = true; });
  }

  function share() {
    navigator.share({ text: listInWords() }).then(function () { count('send'); }, function (error) {
      if (error.name === 'AbortError' || error.name === 'InvalidStateError') return;   // the sheet was closed, or is still open
      send.textContent = COPY;
      send.removeEventListener('click', share);
      send.addEventListener('click', copy);
    });
  }

  if (!navigator.share) send.textContent = COPY;
  send.addEventListener('click', navigator.share ? share : copy);
  send.hidden = false;
})();
