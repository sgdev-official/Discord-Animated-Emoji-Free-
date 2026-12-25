/* Free Nitro Emoji — Discord composer button hook (injected into the Discord renderer). */
(function () {
  'use strict';
  var DATA = __IC_EMOJI_DATA__;
  var VERSION = '1.0.3';
  var NS = '__freeNitroEmojiHook';
  var ATTR = 'data-ic-hook-btn';
  var VAULT = 'https://imageclipboard-vault.surge.sh';
  var FAV_KEY = 'favs';
  var RECENT_KEY = 'recent';
  var PAGE = 88;

  // ---- data preparation -----------------------------------------------------
  var urls = DATA.emojis.map(function (e) { return e.indexOf('http') === 0 ? e : DATA.base + e + DATA.suffix; });
  var anim = DATA.emojis.map(function (e) { return /\.gif$/i.test(e); });
  var urlIndex = {};
  var packOf = new Array(urls.length);
  var packIds = [];
  var ALL = [];
  var ANIMATED = [];
  for (var i = 0; i < urls.length; i++) {
    urlIndex[urls[i]] = i;
    packOf[i] = '';
    packIds[i] = [];
    ALL.push(i);
    if (anim[i]) ANIMATED.push(i);
  }
  DATA.packs.forEach(function (p, pi) {
    p.items.forEach(function (idx) {
      packIds[idx].push(pi);
      if (!packOf[idx]) packOf[idx] = p.name;
    });
  });
  var PACK_NAMES_LC = DATA.packs.map(function (p) { return p.name.toLowerCase(); });

  // ---- state -----------------------------------------------------------------
  // Discord's renderer exposes neither localStorage nor sessionStorage, so
  // favourites and recents live in an in-page store for the current session.
  function store() {
    var s = window[NS + 'Store'];
    if (!s) { s = window[NS + 'Store'] = {}; }
    return s;
  }
  function loadList(key) {
    try {
      var v = store()[key];
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : [];
    } catch (e) { return []; }
  }
  function saveList(key, v) { try { store()[key] = v.slice(); } catch (e) {} }

  var state = {
    open: false, filter: 'animated', pack: -1, query: '',
    list: [], rendered: 0,
    autoSend: store().autoSend !== false,
    favs: loadList(FAV_KEY), recent: loadList(RECENT_KEY)
  };

  var btnRef = null, host = null, shadow = null, panel = null, grid = null, searchInput = null,
      packSelect = null, backdrop = null, countEl = null, emptyEl = null, toastEl = null,
      autoBtn = null, hintEl = null;
  var toastTimer = 0, scanTimer = 0, observer = null;
  var prevStyle = null, prevBodyObserver = null;

  // ---- icon ------------------------------------------------------------------
  var ICON = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<defs><linearGradient id="ic-hk-grad" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">' +
    '<stop stop-color="#fbbf24"/><stop offset=".48" stop-color="#f472b6"/><stop offset="1" stop-color="#818cf8"/></linearGradient></defs>' +
    '<circle cx="11.6" cy="12.4" r="8.4" stroke="url(#ic-hk-grad)" stroke-width="1.9"/>' +
    '<path d="M7.8 10.6c.5-.85 1.35-.85 1.85 0M13.55 10.6c.5-.85 1.35-.85 1.85 0" stroke="url(#ic-hk-grad)" stroke-width="1.9" stroke-linecap="round"/>' +
    '<path d="M8.1 14.3c.85 1.7 2.1 2.55 3.5 2.55s2.65-.85 3.5-2.55" stroke="url(#ic-hk-grad)" stroke-width="1.9" stroke-linecap="round"/>' +
    '<path d="M20.2 1.4l.7 1.7 1.7.7-1.7.7-.7 1.7-.7-1.7-1.7-.7 1.7-.7z" fill="#fde68a"/></svg>';

  // ---- light-DOM styles for the toolbar button -------------------------------
  var LIGHT_CSS = '' +
    '.ic-hook-trigger{display:flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;margin:0;border:0;border-radius:8px;background:transparent;cursor:pointer;position:relative;transition:background-color .15s ease,transform .12s ease;}' +
    '.ic-hook-trigger:hover{background:var(--background-modifier-hover,rgba(255,255,255,.08));}' +
    '.ic-hook-trigger:active{transform:scale(.92);}' +
    '.ic-hook-trigger[aria-expanded="true"]{background:var(--background-modifier-selected,rgba(255,255,255,.1));}' +
    '.ic-hook-trigger:focus-visible{outline:2px solid #a78bfa;outline-offset:1px;}' +
    '.ic-hook-trigger svg{width:24px;height:24px;display:block;overflow:visible;filter:drop-shadow(0 1px 3px rgba(129,140,248,.35));}' +
    '.ic-hook-trigger:hover svg{filter:drop-shadow(0 0 7px rgba(244,114,182,.65));}' +
    '[data-ic-hook-btn]{display:flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;}';

  // ---- shadow-DOM styles -----------------------------------------------------
  var SHADOW_CSS = `
*{box-sizing:border-box}
.backdrop{position:fixed;inset:0;display:none;background:rgba(4,6,14,.6);backdrop-filter:blur(3px);pointer-events:auto}
.panel{position:fixed;display:none;flex-direction:column;width:392px;max-width:calc(100vw - 24px);height:540px;max-height:calc(100vh - 24px);
  font-family:"gg sans","Noto Sans","Segoe UI",system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.4;letter-spacing:normal;text-align:left;color:#eef0ff;
  pointer-events:auto;overflow:hidden;isolation:isolate;
  background:radial-gradient(120% 80% at 100% 0%,rgba(129,140,248,.22),transparent 55%),radial-gradient(90% 70% at 0% 100%,rgba(244,114,182,.14),transparent 55%),linear-gradient(180deg,rgba(26,28,52,.97),rgba(11,13,28,.985));
  border:1px solid rgba(255,255,255,.12);border-radius:18px;
  box-shadow:0 30px 80px rgba(0,0,0,.65),0 0 0 1px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.08)}
.panel.open{display:flex;animation:icpop .16s ease-out}
.panel.centered{left:50%;top:50%;right:auto;bottom:auto;transform:translate(-50%,-50%);animation:icfade .16s ease-out}
@keyframes icpop{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}
@keyframes icfade{from{opacity:0}to{opacity:1}}
.head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 12px 10px 16px}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.logo{width:36px;height:36px;flex:none;display:grid;place-items:center;border-radius:11px;background:linear-gradient(135deg,rgba(251,191,36,.2),rgba(244,114,182,.2) 45%,rgba(129,140,248,.24));border:1px solid rgba(255,255,255,.14);box-shadow:inset 0 1px 0 rgba(255,255,255,.14)}
.logo svg{width:24px;height:24px;display:block}
.title{font-size:15px;font-weight:700;letter-spacing:-.01em;color:#fff;white-space:nowrap}
.sub{font-size:11.5px;color:#9aa1c4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px}
.head-actions{display:flex;align-items:center;gap:5px;flex:none}
.vault{font-size:11.5px;font-weight:600;color:#c7d2fe;text-decoration:none;padding:5px 9px;border-radius:8px;border:1px solid rgba(199,210,254,.22);background:rgba(129,140,248,.1);transition:background .12s,color .12s;white-space:nowrap}
.vault:hover{background:rgba(129,140,248,.24);color:#fff}
.icon-btn{width:28px;height:28px;display:grid;place-items:center;border:0;border-radius:8px;background:transparent;color:#9aa1c4;cursor:pointer;font-size:19px;line-height:1;padding:0;transition:background .12s,color .12s}
.icon-btn:hover{background:rgba(255,255,255,.1);color:#fff}
.controls{padding:0 14px 10px;display:flex;flex-direction:column;gap:9px}
.search{display:flex;align-items:center;gap:8px;height:38px;padding:0 10px 0 12px;border-radius:11px;background:rgba(5,7,18,.55);border:1px solid rgba(255,255,255,.1);transition:border-color .12s,box-shadow .12s}
.search:focus-within{border-color:rgba(167,139,250,.65);box-shadow:0 0 0 3px rgba(129,140,248,.18)}
.search svg{width:16px;height:16px;color:#8b91b5;flex:none}
.search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:13.5px;padding:0}
.search input::placeholder{color:#7c82a6}
.search kbd{font-family:ui-monospace,"Cascadia Code",Consolas,monospace;font-size:10.5px;color:#8b91b5;border:1px solid rgba(255,255,255,.14);border-radius:5px;padding:1px 6px;background:rgba(255,255,255,.04)}
.filters{display:flex;flex-direction:column;align-items:stretch;gap:7px}
.chips{display:flex;gap:5px;width:100%;min-width:0;flex-wrap:nowrap}
.chip{border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.035);color:#b8bedc;font:inherit;font-size:12px;font-weight:600;padding:5px 9px;border-radius:999px;cursor:pointer;white-space:nowrap;flex:none;transition:background .12s,color .12s,border-color .12s}
.chip:hover{background:rgba(255,255,255,.09);color:#fff}
.chip.on{color:#0b0d1a;border-color:transparent;background:linear-gradient(135deg,#fde68a,#f9a8d4 48%,#a5b4fc)}
.pack-select{display:block;width:100%;max-width:none;height:30px;padding:0 8px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(15,17,36,.92);color:#cfd4ef;font:inherit;font-size:12px;cursor:pointer}
.pack-select:disabled{opacity:.45;cursor:default}
.chip:focus-visible,.tile:focus-visible,.icon-btn:focus-visible,.vault:focus-visible,.pack-select:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}
.grid-wrap{position:relative;flex:1;min-height:0;margin:0 6px}
.grid{height:100%;overflow-y:auto;overflow-x:hidden;padding:4px 8px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:5px;align-content:start;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.18) transparent;overscroll-behavior:contain}
.grid::-webkit-scrollbar{width:8px}
.grid::-webkit-scrollbar-thumb{background:rgba(255,255,255,.16);border-radius:99px}
.tile{position:relative;height:40px;padding:0;border:0;border-radius:10px;background:transparent;display:grid;place-items:center;cursor:pointer;transition:background .12s,transform .12s}
.tile:hover{background:rgba(255,255,255,.09);transform:translateY(-1px)}
.tile:active{transform:scale(.92)}
.tile img{width:32px;height:32px;object-fit:contain;display:block;pointer-events:none;user-select:none;-webkit-user-drag:none}
.tile .fallback{display:none;font-size:18px;opacity:.32}
.tile.broken img{display:none}
.tile.broken .fallback{display:block}
.tile.anim::after{content:"";position:absolute;right:4px;bottom:4px;width:5px;height:5px;border-radius:50%;background:linear-gradient(135deg,#fbbf24,#f472b6,#818cf8);box-shadow:0 0 7px rgba(244,114,182,.9)}
.tile .star{position:absolute;left:2px;top:0;width:15px;height:15px;display:grid;place-items:center;font-size:11px;line-height:1;color:rgba(255,255,255,0);text-shadow:0 1px 2px rgba(0,0,0,.7);transition:color .12s,transform .12s;cursor:pointer}
.tile:hover .star{color:rgba(255,255,255,.55)}
.tile .star:hover{color:#fbbf24;transform:scale(1.2)}
.tile.fav .star{color:#fbbf24}
.empty{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:20px;color:#9aa1c4;font-size:13px;gap:4px}
.empty.show{display:flex}
.empty b{color:#e6e8ff;font-size:14px}
.foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 14px 11px;border-top:1px solid rgba(255,255,255,.07);font-size:11px;color:#8b91b5}
.foot .count{font-weight:600;color:#b8bedc;white-space:nowrap;flex:none}
.foot .hint{flex:1 1 auto;min-width:0;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.auto{display:inline-flex;align-items:center;gap:6px;flex:none;font:inherit;font-weight:600;color:#b8bedc;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);border-radius:999px;padding:4px 8px 4px 5px;cursor:pointer;white-space:nowrap;transition:background .12s,color .12s,border-color .12s}
.auto:hover{color:#fff;background:rgba(255,255,255,.09)}
.auto .knob{position:relative;width:22px;height:12px;border-radius:999px;background:rgba(255,255,255,.2);transition:background .12s;flex:none}
.auto .knob::after{content:"";position:absolute;left:1px;top:1px;width:10px;height:10px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.4);transition:transform .14s ease}
.auto.on{color:#fff;border-color:rgba(167,139,250,.55);background:rgba(129,140,248,.2)}
.auto.on .knob{background:linear-gradient(135deg,#fbbf24,#f472b6 50%,#818cf8)}
.auto.on .knob::after{transform:translateX(10px)}
.auto:focus-visible{outline:2px solid #a78bfa;outline-offset:2px}
.toast{position:absolute;left:50%;bottom:46px;transform:translate(-50%,8px);opacity:0;pointer-events:none;padding:7px 13px;border-radius:999px;font-size:12px;font-weight:600;color:#0b0d1a;white-space:nowrap;max-width:calc(100% - 24px);overflow:hidden;text-overflow:ellipsis;background:linear-gradient(135deg,#fde68a,#f9a8d4 48%,#a5b4fc);box-shadow:0 10px 30px rgba(0,0,0,.45);transition:opacity .16s ease,transform .16s ease;z-index:5}
.toast.show{opacity:1;transform:translate(-50%,0)}
`;
  // ---- picker markup ---------------------------------------------------------
  var TPL = `
<div class="backdrop"></div>
<div class="panel" role="dialog" aria-label="Free Nitro Emoji picker">
  <header class="head">
    <div class="brand">
      <span class="logo">${ICON}</span>
      <div><div class="title">Free Nitro Emoji</div><div class="sub">Animated emojis, no Nitro needed</div></div>
    </div>
    <div class="head-actions">
      <a class="vault" href="${VAULT}" target="_blank" rel="noopener noreferrer" title="Open the full ImageClipboard Vault">Vault ↗</a>
      <button class="icon-btn close" type="button" aria-label="Close picker" title="Close (Esc)">×</button>
    </div>
  </header>
  <div class="controls">
    <label class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>
      <input type="text" placeholder="Search pack name or emoji ID…" autocomplete="off" spellcheck="false" aria-label="Search emojis">
      <kbd>/</kbd>
    </label>
    <div class="filters">
      <div class="chips" role="tablist" aria-label="Filter emojis">
        <button class="chip" type="button" role="tab" data-filter="animated">✦ Animated</button>
        <button class="chip" type="button" role="tab" data-filter="all">All</button>
        <button class="chip" type="button" role="tab" data-filter="fav">★ Favourites</button>
        <button class="chip" type="button" role="tab" data-filter="recent">Recent</button>
      </div>
      <select class="pack-select" aria-label="Choose a pack"></select>
    </div>
  </div>
  <div class="grid-wrap">
    <div class="grid" role="listbox" aria-label="Emojis" tabindex="-1"></div>
    <div class="empty" aria-live="polite"></div>
  </div>
  <footer class="foot">
    <span class="count"></span>
    <button class="auto on" type="button" role="switch" aria-checked="true" aria-label="Auto-send emojis" title="Send the link automatically when the message box is empty"><span class="knob"></span>Auto-send</button>
    <span class="hint">Click sends · Shift-click copies</span>
  </footer>
  <div class="toast" role="status" aria-live="polite"></div>
</div>`;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function buildUi() {
    host = document.createElement('div');
    host.id = 'ic-free-nitro-root';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<style>' + SHADOW_CSS + '</style>' + TPL;
    document.body.appendChild(host);
    panel = shadow.querySelector('.panel');
    backdrop = shadow.querySelector('.backdrop');
    grid = shadow.querySelector('.grid');
    searchInput = shadow.querySelector('.search input');
    packSelect = shadow.querySelector('.pack-select');
    countEl = shadow.querySelector('.foot .count');
    emptyEl = shadow.querySelector('.empty');
    toastEl = shadow.querySelector('.toast');
    autoBtn = shadow.querySelector('.auto');
    hintEl = shadow.querySelector('.foot .hint');
    refreshAuto();

    var opts = '<option value="-1">All packs</option>';
    DATA.packs.forEach(function (p, pi) {
      opts += '<option value="' + pi + '">' + esc(p.name) + ' (' + p.items.length + ')</option>';
    });
    packSelect.innerHTML = opts;

    // Keep keyboard focus / caret where it was (in the Discord composer) unless
    // the click really belongs to a text field or the scrolling list.
    panel.addEventListener('mousedown', function (ev) {
      var t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t === grid)) return;
      ev.preventDefault();
    });
    shadow.querySelector('.close').addEventListener('click', function () { closePicker(true); });
    backdrop.addEventListener('click', function () { closePicker(false); });
    autoBtn.addEventListener('click', function () {
      state.autoSend = !state.autoSend;
      store().autoSend = state.autoSend;
      refreshAuto();
      toast(state.autoSend ? 'Auto-send on — click an emoji to post it' : 'Auto-send off — click inserts in the message box');
    });
    searchInput.addEventListener('input', function () { state.query = searchInput.value; render(true); });
    shadow.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        state.filter = chip.getAttribute('data-filter');
        state.pack = -1;
        refreshChips();
        render(true);
      });
    });
    packSelect.addEventListener('change', function () {
      var v = Number(packSelect.value);
      if (v >= 0) { state.pack = v; state.filter = 'all'; } else { state.pack = -1; }
      refreshChips();
      render(true);
    });
    grid.addEventListener('scroll', function () {
      if (state.rendered < state.list.length && grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 140) appendPage();
    });
    grid.addEventListener('click', function (ev) {
      var tile = ev.target && ev.target.closest ? ev.target.closest('.tile') : null;
      if (!tile) return;
      var idx = Number(tile.getAttribute('data-idx'));
      var url = urls[idx];
      if (!url) return;
      if (ev.target.closest('[data-star]')) { toggleFav(url, tile); return; }
      pick(url, ev.shiftKey);
    });
    grid.addEventListener('contextmenu', function (ev) {
      var tile = ev.target && ev.target.closest ? ev.target.closest('.tile') : null;
      if (!tile) return;
      ev.preventDefault();
      copyText(urls[Number(tile.getAttribute('data-idx'))]).then(function () { toast('Link copied to clipboard'); });
    });
    window.addEventListener('resize', function () { if (state.open) positionPanel(); });
  }

  function refreshAuto() {
    if (!autoBtn) return;
    autoBtn.classList.toggle('on', !!state.autoSend);
    autoBtn.setAttribute('aria-checked', state.autoSend ? 'true' : 'false');
    autoBtn.title = state.autoSend
      ? 'Auto-send on: clicking an emoji posts the link when the message box is empty'
      : 'Auto-send off: clicking an emoji inserts the link, press Enter to send';
    if (hintEl) hintEl.textContent = state.autoSend ? 'Click sends · Shift-click copies' : 'Click inserts · Shift-click copies';
  }

  function refreshChips() {
    if (!shadow) return;
    shadow.querySelectorAll('.chip').forEach(function (chip) {
      var f = chip.getAttribute('data-filter');
      var on = f === state.filter || (f === 'all' && state.pack >= 0);
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    packSelect.value = String(state.pack);
    var packable = state.filter === 'all' || state.filter === 'animated';
    packSelect.disabled = !packable;
    if (!packable) { state.pack = -1; packSelect.value = '-1'; }
  }

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1900);
  }

  // ---- filtering -------------------------------------------------------------
  function matchesQuery(idx, q, qPacks) {
    if (DATA.emojis[idx].toLowerCase().indexOf(q) >= 0) return true;
    var ids = packIds[idx];
    for (var k = 0; k < ids.length; k++) if (qPacks[ids[k]]) return true;
    return false;
  }

  function computeList() {
    var q = state.query.trim().toLowerCase();
    var base;
    if (state.filter === 'fav' || state.filter === 'recent') {
      var src = state.filter === 'fav' ? state.favs : state.recent;
      base = [];
      for (var s = 0; s < src.length; s++) {
        var ix = urlIndex[src[s]];
        if (ix !== undefined) base.push(ix);
      }
    } else if (state.pack >= 0 && DATA.packs[state.pack]) {
      base = DATA.packs[state.pack].items;
    } else if (state.filter === 'animated') {
      base = ANIMATED;
    } else {
      base = ALL;
    }
    if (!q) return base.slice();
    var qPacks = {};
    for (var p = 0; p < PACK_NAMES_LC.length; p++) if (PACK_NAMES_LC[p].indexOf(q) >= 0) qPacks[p] = true;
    var out = [];
    for (var m = 0; m < base.length; m++) if (matchesQuery(base[m], q, qPacks)) out.push(base[m]);
    return out;
  }

  // ---- grid rendering --------------------------------------------------------
  function makeTile(idx) {
    var url = urls[idx];
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'tile' + (anim[idx] ? ' anim' : '') + (state.favs.indexOf(url) >= 0 ? ' fav' : '');
    b.setAttribute('data-idx', String(idx));
    b.setAttribute('role', 'option');
    b.title = (packOf[idx] || 'Emoji') + (anim[idx] ? ' · animated' : '');
    var star = document.createElement('span');
    star.className = 'star';
    star.setAttribute('data-star', '1');
    star.setAttribute('aria-hidden', 'true');
    star.textContent = '★';
    var fallback = document.createElement('span');
    fallback.className = 'fallback';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = '🖼';
    var img = document.createElement('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    img.alt = '';
    img.addEventListener('error', function () { b.classList.add('broken'); img.remove(); });
    img.src = url;
    b.appendChild(star);
    b.appendChild(img);
    b.appendChild(fallback);
    return b;
  }

  function appendPage() {
    if (!grid) return;
    var end = Math.min(state.rendered + PAGE, state.list.length);
    if (state.rendered >= end) return;
    var frag = document.createDocumentFragment();
    for (var k = state.rendered; k < end; k++) frag.appendChild(makeTile(state.list[k]));
    grid.appendChild(frag);
    state.rendered = end;
  }

  function render(resetTop) {
    if (!grid) return;
    state.list = computeList();
    state.rendered = 0;
    grid.textContent = '';
    if (resetTop) grid.scrollTop = 0;
    appendPage();
    var guard = 0;
    while (guard++ < 8 && state.rendered < state.list.length && grid.clientHeight > 0 && grid.scrollHeight <= grid.clientHeight + 8) appendPage();
    var n = state.list.length;
    var withPack = state.pack >= 0 && (state.filter === 'all' || state.filter === 'animated');
    countEl.textContent = n.toLocaleString() + (n === 1 ? ' emoji' : ' emojis') + (withPack ? ' · ' + DATA.packs[state.pack].name : '');
    if (n === 0) {
      var title, sub;
      if (state.query.trim()) {
        title = 'No matches';
        sub = 'Nothing found for “' + esc(state.query.trim()) + '”. Try a pack name or an emoji ID.';
      } else if (state.filter === 'fav') {
        title = 'No favourites yet';
        sub = 'Hover any emoji and click the star to pin it here.';
      } else if (state.filter === 'recent') {
        title = 'Nothing recent yet';
        sub = 'Emojis you insert into a message will show up here.';
      } else {
        title = 'No emojis here';
        sub = 'Try another pack or filter.';
      }
      emptyEl.innerHTML = '<b>' + title + '</b><span>' + sub + '</span>';
      emptyEl.classList.add('show');
    } else {
      emptyEl.classList.remove('show');
    }
  }
  // ---- favourites & recents --------------------------------------------------
  function pushRecent(url) {
    var i = state.recent.indexOf(url);
    if (i >= 0) state.recent.splice(i, 1);
    state.recent.unshift(url);
    if (state.recent.length > 60) state.recent.length = 60;
    saveList(RECENT_KEY, state.recent);
  }

  function toggleFav(url, tile) {
    var i = state.favs.indexOf(url);
    if (i >= 0) { state.favs.splice(i, 1); toast('Removed from favourites'); }
    else { state.favs.unshift(url); toast('Added to favourites ★'); }
    saveList(FAV_KEY, state.favs);
    if (state.filter === 'fav') { render(false); return; }
    if (tile) tile.classList.toggle('fav', i < 0);
  }

  // ---- clipboard + composer --------------------------------------------------
  function copyText(text) {
    return new Promise(function (resolve) {
      var fallback = function () {
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          var ok = document.execCommand('copy');
          ta.remove();
          resolve(ok);
        } catch (e) { resolve(false); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, fallback);
      } else fallback();
    });
  }

  // Discord has more than one Slate editor (the channel-search box in the
  // header is also a contenteditable Slate editor), so only accept the chat
  // composer: the visible Slate textbox inside the message form.
  function findEditor() {
    var eds = document.querySelectorAll('[data-slate-editor="true"][contenteditable="true"]');
    var fallback = null;
    for (var i = 0; i < eds.length; i++) {
      var ed = eds[i];
      if (!ed.getClientRects().length) continue;
      var label = ed.getAttribute('aria-label') || '';
      if (ed.closest('form') && (label.indexOf('Message') === 0 || ed.getAttribute('role') === 'textbox')) return ed;
      if (!fallback && ed.closest('form')) fallback = ed;
    }
    if (fallback) return fallback;
    var boxes = document.querySelectorAll('[data-slate-editor="true"][role="textbox"]');
    for (var j = 0; j < boxes.length; j++) if (boxes[j].getClientRects().length) return boxes[j];
    return null;
  }

  function plainText(el) {
    return ((el && el.textContent) || '').replace(/[\uFEFF\u200B]/g, '').trim();
  }

  // Wrap a CDN URL in a masked markdown link so Discord hides the raw URL and
  // shows a tiny "." link instead. A bare URL next to typed text renders as
  // the full raw link in the composer / sent message.
  function markdownLink(url) {
    return '[.](' + url + ')';
  }

  // Drop the link at the end of the current message. A paste event is how
  // Discord's Slate composer accepts outside text: it updates Slate's own
  // state, whereas execCommand('insertText') only changes the DOM (the next
  // keystroke or Enter then ignores / wipes it).
  function insertIntoComposer(text) {
    var ed = findEditor();
    if (!ed) return null;
    try {
      ed.focus();
      var sel = window.getSelection();
      var range = document.createRange();
      range.selectNodeContents(ed);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = false;
      try {
        var dt = new DataTransfer();
        dt.setData('text/plain', text);
        var ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        ed.dispatchEvent(ev);
        ok = ev.defaultPrevented || plainText(ed).indexOf(text) >= 0;
      } catch (e) { ok = false; }
      if (!ok) ok = document.execCommand('insertText', false, text);
      return ok ? ed : null;
    } catch (e) { return null; }
  }

  // Send the typed message the way the Enter key does. Discord's Slate
  // composer listens for keydown, so a bubbling synthetic Enter is enough.
  function sendComposer(ed) {
    try {
      ed.focus();
      var init = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
      var mk = function (type) {
        var ev = new KeyboardEvent(type, init);
        try { Object.defineProperty(ev, 'keyCode', { get: function () { return 13; } }); } catch (e) {}
        try { Object.defineProperty(ev, 'which', { get: function () { return 13; } }); } catch (e) {}
        return ev;
      };
      ed.dispatchEvent(mk('keydown'));
      ed.dispatchEvent(mk('keypress'));
      ed.dispatchEvent(mk('keyup'));
      return true;
    } catch (e) { return false; }
  }

  function pick(url, copyOnly) {
    pushRecent(url);
    var ed = copyOnly ? null : findEditor();
    var hadDraft = ed ? plainText(ed).length > 0 : false;
    var link = markdownLink(url);
    if (ed && insertIntoComposer(link)) {
      if (state.autoSend && !hadDraft) {
        // Give Slate a beat to commit the pasted link, then press Enter the
        // way a keyboard would. (A synthetic Enter is ignored while Slate's
        // value is still empty, so the order matters.)
        setTimeout(function () {
          var cur = findEditor();
          if (!cur || plainText(cur).indexOf(url) < 0) return; // link is already gone
          sendComposer(cur);
          toast('Sent to chat ✨');
          // If Discord ignored the Enter, the link is still sitting in the
          // message box — say so rather than claiming it was sent.
          setTimeout(function () {
            var after = findEditor();
            if (after && plainText(after).indexOf(url) >= 0) toast('Inserted into your message — press Enter to send');
          }, 400);
        }, 70);
      } else {
        toast(hadDraft
          ? 'Added to your message — press Enter to send'
          : 'Inserted into your message — press Enter to send');
      }
      return;
    }
    copyText(url).then(function (ok) {
      if (copyOnly) toast(ok ? 'Link copied to clipboard' : 'Could not copy the link');
      else toast(ok ? 'No chat box open — link copied, paste it in the chat' : 'Open a chat, then pick an emoji');
    });
  }

  // ---- open / close / position ----------------------------------------------
  function onDocMouseDown(ev) {
    if (!state.open) return;
    var path = ev.composedPath ? ev.composedPath() : [ev.target];
    if (path.indexOf(host) >= 0 || path.indexOf(btnRef) >= 0) return;
    closePicker(false);
  }
  function onDocKeyDown(ev) {
    if (!state.open || ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    closePicker(true);
  }
  function addDocListeners() {
    document.addEventListener('mousedown', onDocMouseDown, true);
    document.addEventListener('keydown', onDocKeyDown, true);
  }
  function removeDocListeners() {
    document.removeEventListener('mousedown', onDocMouseDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
  }

  function positionPanel() {
    if (!panel || !state.open) return;
    var narrow = window.innerWidth < 620 || window.innerHeight < 460;
    if (narrow) {
      panel.classList.add('centered');
      panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = panel.style.width = panel.style.height = '';
      backdrop.style.display = 'block';
      return;
    }
    panel.classList.remove('centered');
    backdrop.style.display = 'none';
    var pw = 392, ph = Math.min(540, window.innerHeight - 130);
    panel.style.width = pw + 'px';
    panel.style.height = ph + 'px';
    var r = btnRef && btnRef.isConnected ? btnRef.getBoundingClientRect() : null;
    var left = r ? Math.round(r.right - pw) : window.innerWidth - pw - 16;
    left = Math.max(12, Math.min(left, window.innerWidth - pw - 12));
    var bottom = r ? Math.round(window.innerHeight - r.top + 12) : 92;
    bottom = Math.max(12, Math.min(bottom, window.innerHeight - ph - 8));
    panel.style.top = '';
    panel.style.left = left + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = bottom + 'px';
  }

  function openPicker(btn) {
    if (btn) btnRef = btn;
    if (!host || !host.isConnected) {
      if (host) { try { host.remove(); } catch (e) {} }
      host = null;
      buildUi();
    }
    if (state.open) { positionPanel(); return; }
    state.open = true;
    refreshChips();
    positionPanel();
    panel.classList.add('open');
    if (btnRef) btnRef.setAttribute('aria-expanded', 'true');
    render(true);
    addDocListeners();
    setTimeout(function () {
      if (!state.open) return;
      try { searchInput.focus(); searchInput.select(); } catch (e) {}
    }, 30);
  }

  function closePicker(focusBack) {
    if (!state.open) return;
    state.open = false;
    panel.classList.remove('open');
    backdrop.style.display = 'none';
    if (btnRef) btnRef.setAttribute('aria-expanded', 'false');
    removeDocListeners();
    if (focusBack && btnRef && btnRef.isConnected) { try { btnRef.focus(); } catch (e) {} }
  }

  function togglePicker(btn) {
    if (state.open) closePicker(true);
    else openPicker(btn);
  }

  // ---- toolbar button injection ----------------------------------------------
  function isVisible(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }

  function findToolbar() {
    var nodes = document.querySelectorAll('[aria-label="Add Emoji"]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!isVisible(n)) continue;
      var slot = n.closest('.expression-picker-chat-input-button') || n.parentElement;
      var row = slot && slot.parentElement;
      if (row) return { row: row, slot: slot };
    }
    return null;
  }

  function ensureStyle() {
    var st = document.getElementById('ic-hook-style');
    if (!st) {
      st = document.createElement('style');
      st.id = 'ic-hook-style';
      (document.head || document.documentElement).appendChild(st);
    }
    if (st.textContent !== LIGHT_CSS) st.textContent = LIGHT_CSS;
  }

  function isDisabled() { return window.__freeNitroHookDisabled === true; }

  function ensureButton() {
    if (!document.body) return;
    if (isDisabled()) { stop(); return; }
    ensureStyle();
    var found = findToolbar();
    if (!found) return;
    var row = found.row;
    var all = document.querySelectorAll('[' + ATTR + ']');
    for (var a = 0; a < all.length; a++) if (all[a].parentElement !== row) all[a].remove();
    var slot = row.querySelector('[' + ATTR + ']');
    if (!slot) {
      slot = document.createElement('div');
      slot.setAttribute(ATTR, '1');
      slot.className = found.slot.className;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ic-hook-trigger';
      btn.title = 'Free Nitro Emoji';
      btn.setAttribute('aria-label', 'Free Nitro Emoji — open emoji picker');
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = ICON;
      btn.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
      btn.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); togglePicker(btn); });
      btn.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
      slot.appendChild(btn);
      row.appendChild(slot);
    }
    btnRef = slot.querySelector('.ic-hook-trigger');
    if (state.open && btnRef) { btnRef.setAttribute('aria-expanded', 'true'); positionPanel(); }
  }

  function scheduleEnsure() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () { scanTimer = 0; ensureButton(); }, 60);
  }

  function startObserver() {
    if (observer) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', startObserver, { once: true }); return; }
    observer = new MutationObserver(scheduleEnsure);
    observer.observe(document.body, { childList: true, subtree: true });
    ensureButton();
  }

  function stop() {
    if (observer) { try { observer.disconnect(); } catch (e) {} observer = null; }
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = 0; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = 0; }
    removeDocListeners();
    try { if (btnRef) btnRef.setAttribute('aria-expanded', 'false'); } catch (e) {}
    var all = document.querySelectorAll('[' + ATTR + ']');
    for (var i = 0; i < all.length; i++) all[i].remove();
    var st = document.getElementById('ic-hook-style');
    if (st) st.remove();
    if (host) { try { host.remove(); } catch (e) {} }
    host = shadow = panel = grid = searchInput = packSelect = backdrop = countEl = emptyEl = toastEl = autoBtn = hintEl = null;
    btnRef = null;
    state.open = false;
  }

  // `free-nitro-hook --remove` sets this flag so an already-running hook
  // instance stops re-adding the button; a fresh hook launch clears it.
  if (isDisabled()) return 'disabled';

  // ---- public API ------------------------------------------------------------
  var prior = window[NS];
  if (prior && prior.version === VERSION && typeof prior.ensure === 'function') {
    prior.ensure();
    return 'already';
  }
  if (prior && typeof prior.remove === 'function') {
    try { prior.remove(); } catch (e) {}
  }

  window[NS] = {
    version: VERSION,
    ensure: function () { startObserver(); ensureButton(); },
    open: function () { startObserver(); ensureButton(); if (btnRef) openPicker(btnRef); },
    remove: function () { stop(); try { delete window[NS]; } catch (e) { window[NS] = undefined; } return 'removed'; }
  };
  startObserver();
  ensureButton();
  return 'installed';
})();
