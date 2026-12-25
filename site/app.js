(function () {
  'use strict';

  // Mobile navigation toggle
  var toggle = document.querySelector('.nav-toggle');
  var mobileNav = document.getElementById('mobile-nav');
  if (toggle && mobileNav) {
    toggle.addEventListener('click', function () {
      var open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
      toggle.setAttribute('aria-label', open ? 'Open navigation menu' : 'Close navigation menu');
      mobileNav.hidden = open;
    });
    mobileNav.addEventListener('click', function (ev) {
      if (ev.target.closest('a')) {
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Open navigation menu');
        mobileNav.hidden = true;
      }
    });
  }

  // Copy-to-clipboard buttons
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  var statusEl = document.querySelector('.copy-status');
  var statusTimer = 0;
  function announce(msg, ok) {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.style.color = ok ? '#86efac' : '#fca5a5';
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { statusEl.textContent = ''; }, 4000);
  }

  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = document.querySelector(btn.getAttribute('data-copy'));
      if (!target) return;
      var text = (target.textContent || '').trim();
      copyText(text).then(function (ok) {
        var label = btn.querySelector('span');
        if (ok) {
          btn.classList.add('copied');
          if (label) label.textContent = 'Copied';
          announce('Install command copied to clipboard.', true);
          setTimeout(function () {
            btn.classList.remove('copied');
            if (label) label.textContent = 'Copy';
          }, 2200);
        } else {
          announce('Could not copy automatically — select the command and copy it manually.', false);
        }
      });
    });
  });
})();
