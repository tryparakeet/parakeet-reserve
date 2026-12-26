// The Print button on a free week. It shows only where the browser can print: not with the script off, and not inside
// TikTok, Instagram or Facebook, whose own browsers do nothing when a page asks to print.
(function () {
  'use strict';

  var inApp = /BytedanceWebview|musical_ly|TikTok|Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(navigator.userAgent);
  var button = document.querySelector('[data-print]');
  if (!button || inApp || !window.print) return;
  button.hidden = false;
  button.addEventListener('click', function () { window.print(); });
})();
