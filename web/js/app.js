/* ImageClipboard — Vault · application logic (clean-room implementation) */
(function () {
  'use strict';

  const LS_COPY = 'copyData';
  const LS_FAV = 'favData';
  const LS_ONBOARDED = 'ic_onboarded';
  const DEFAULTS = Array.isArray(window.IC_DEFAULT_DATA) ? window.IC_DEFAULT_DATA.slice() : [];
  const PAGE = 320;

  const state = {
    copy: [],
    fav: [],
    mode: 'browse',   // browse | delete | favourite
    tab: 'all',       // all | favourites
    search: '',
  };
  const view = { favLimit: PAGE, copyLimit: PAGE };
  const packState = { manifest: null, data: new Map(), loading: new Map(), query: '', cards: new Map() };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const el = {
    addForm: $('#addForm'), addInput: $('#addInput'), searchInput: $('#searchInput'),
    countAll: $('#countAll'), countFav: $('#countFav'),
    deleteModeBtn: $('#deleteModeBtn'), favModeBtn: $('#favModeBtn'),
    modeBanner: $('#modeBanner'), modeText: $('#modeText'), modeDone: $('#modeDone'),
    emptyState: $('#emptyState'), emptyTitle: $('#emptyTitle'), emptyBody: $('#emptyBody'),
    emptyActions: $('#emptyActions'), resetDefaultsBtn: $('#resetDefaultsBtn'),
    favSection: $('#favSection'), favGrid: $('#favGrid'), favNote: $('#favNote'), favMore: $('#favMore'),
    allSection: $('#allSection'), allHeading: $('#allHeading'), allGrid: $('#allGrid'), allNote: $('#allNote'), allMore: $('#allMore'),
    noResults: $('#noResults'), noResultsTitle: $('#noResultsTitle'), noResultsText: $('#noResultsText'), clearSearchBtn: $('#clearSearchBtn'),
    toastStack: $('#toastStack'), backdrop: $('#backdrop'),
    packsModal: $('#modal-packs'), settingsModal: $('#modal-settings'), helpModal: $('#modal-help'), confirmModal: $('#modal-confirm'),
    packGrid: $('#packGrid'), packSearch: $('#packSearch'), packNoResults: $('#packNoResults'),
    exportBtn: $('#exportBtn'), importBtn: $('#importBtn'), importFile: $('#importFile'), dedupeBtn: $('#dedupeBtn'),
    deleteAllBtn: $('#deleteAllBtn'), resetBtn: $('#resetBtn'),
    confirmTitle: $('#confirmTitle'), confirmBody: $('#confirmBody'), confirmYes: $('#confirmYes'), confirmNo: $('#confirmNo'),
  };

  /* ---------- icons ---------- */
  const ICON = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>',
    starFill: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 2.5 2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.35 6.2 20.4l1.1-6.47L2.6 9.35l6.5-.95z"/></svg>',
    starLine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2.5 2.9 5.9 6.5.95-4.7 4.58 1.1 6.47L12 17.35 6.2 20.4l1.1-6.47L2.6 9.35l6.5-.95z"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>',
    broken: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m3 16 5-5 4 4M14 13l2-2 5 5"/><circle cx="9" cy="9" r="1.4"/></svg>',
  };

  const isUrl = (s) => /^https?:\/\//i.test(s);

  /* ---------- storage ---------- */
  function readList(key, fallback) {
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (e) { /* storage blocked */ }
    if (raw == null) {
      try { localStorage.setItem(key, JSON.stringify(fallback)); } catch (e) {}
      return fallback.slice();
    }
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch (e) {
      return [];
    }
  }
  function writeRaw(key, value) {
    try { localStorage.setItem(key, value); return true; }
    catch (e) { toast('Browser storage is unavailable or full.', 'error'); return false; }
  }
  const saveCopy = () => writeRaw(LS_COPY, JSON.stringify(state.copy));
  const saveFav = () => writeRaw(LS_FAV, JSON.stringify(state.fav));

  /* ---------- URL / input normalisation ---------- */
  function normalizeDiscordUrl(input) {
    let u = String(input || '').trim();
    if (u.startsWith('http://')) u = 'https://' + u.slice(7);
    if (u.startsWith('https://cdn.discordapp.com/emojis/') && u.includes('?size=')) {
      return withSize(u, '48');
    }
    if (u.startsWith('https://media.discordapp.net/stickers/') && u.includes('?size=')) {
      return withSize(u, '160');
    }
    return u;
  }
  // Keep every other query parameter exactly as supplied (so imports stay idempotent);
  // only force the Discord size parameter to the value we render at.
  function withSize(url, size) {
    const [base, query = ''] = url.split('?');
    const rest = query.split('&').filter((p) => p && !/^size=/i.test(p));
    return base + '?size=' + size + (rest.length ? '&' + rest.join('&') : '');
  }

  function parseAddInput(raw) {
    const items = [];
    let text = String(raw == null ? '' : raw).trim();
    if (!text) return items;

    // Discord emoji codes: <:name:id> and animated <a:name:id>
    const codeRe = /<(a?):[^:>\s]+:(\d+)>/g;
    const codes = [];
    let m;
    while ((m = codeRe.exec(text)) !== null) codes.push(m);
    if (codes.length) {
      for (const c of codes) items.push(normalizeDiscordUrl('https://cdn.discordapp.com/emojis/' + c[2] + '.' + (c[1] === 'a' ? 'gif' : 'webp') + '?size=48'));
      text = text.replace(codeRe, ' ');
    }

    const pushToken = (tok) => {
      if (!tok) return;
      if (tok.startsWith('https://') || tok.startsWith('http://')) items.push(normalizeDiscordUrl(tok));
      else if (tok.startsWith('!text')) {
        const t = tok.slice(5).trim();
        if (t) items.push(t);
      }
    };

    for (const part of text.split('"')) {
      for (const line of part.split(/\r?\n/)) {
        const chunk = line.trim();
        if (!chunk) continue;
        if (/^https?:\/\/\S+(\s+https?:\/\/\S+)+$/.test(chunk)) chunk.split(/\s+/).forEach(pushToken);
        else pushToken(chunk);
      }
    }
    return items;
  }

  /* ---------- clipboard ---------- */
  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* fall through to legacy path */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* ---------- toasts ---------- */
  function toast(message, type = 'success') {
    const node = document.createElement('div');
    node.className = 'toast toast-' + type;
    const icon = document.createElement('span');
    icon.style.display = 'grid';
    icon.innerHTML = type === 'error' ? ICON.warn : type === 'info' ? ICON.info : ICON.ok;
    const text = document.createElement('span');
    text.textContent = message;
    node.append(icon, text);
    el.toastStack.appendChild(node);
    while (el.toastStack.children.length > 3) el.toastStack.firstElementChild.remove();
    setTimeout(() => { node.classList.add('is-leaving'); setTimeout(() => node.remove(), 240); }, type === 'error' ? 3600 : 2200);
  }

  /* ---------- tiles ---------- */
  const fmt = (n) => n.toLocaleString('en-US');

  function badgeIcon(mode, isFav) {
    if (mode === 'delete') return ICON.trash;
    if (mode === 'favourite') return isFav ? ICON.starFill : ICON.starLine;
    return isFav ? ICON.starFill : ICON.copy;
  }
  function setBadge(tile, iconHtml, gold) {
    const badge = tile.querySelector('.tile-badge');
    if (!badge) return;
    badge.classList.toggle('is-fav', !!gold);
    badge.innerHTML = iconHtml;
  }
  function tileLabel(item) {
    if (!isUrl(item)) return 'text: ' + (item.length > 24 ? item.slice(0, 24) + '…' : item);
    try { const u = new URL(item); return u.hostname.replace(/^www\./, '') + ' image'; } catch (e) { return 'image'; }
  }
  function fallbackNode(item) {
    const box = document.createElement('span');
    box.className = 'tile-fallback';
    box.innerHTML = ICON.broken;
    const label = document.createElement('span');
    try { label.textContent = new URL(item).hostname.replace(/^www\./, ''); } catch (e) { label.textContent = 'image'; }
    box.appendChild(label);
    return box;
  }

  function buildTile(item, list, index) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.dataset.list = list;
    tile.dataset.index = String(index);
    const isFav = list === 'fav';
    const action = state.mode === 'delete' ? 'Delete ' : state.mode === 'favourite' ? 'Toggle favourite for ' : 'Copy ';
    tile.setAttribute('aria-label', action + tileLabel(item));
    tile.title = state.mode === 'delete' ? 'Click to delete' : state.mode === 'favourite' ? 'Click to pin or unpin' : item;

    if (isUrl(item)) {
      const img = document.createElement('img');
      img.loading = 'lazy'; img.decoding = 'async'; img.alt = ''; img.draggable = false;
      img.src = item;
      img.addEventListener('error', () => { const fb = fallbackNode(item); if (img.parentNode === tile) img.replaceWith(fb); }, { once: true });
      tile.appendChild(img);
    } else {
      const span = document.createElement('span');
      span.className = 'tile-text' + (item.length > 22 ? ' is-long' : '');
      span.textContent = item;
      tile.appendChild(span);
    }

    const badge = document.createElement('span');
    badge.className = 'tile-badge';
    badge.innerHTML = badgeIcon(state.mode, isFav);
    if (isFav) badge.classList.add('is-fav');
    tile.appendChild(badge);
    return tile;
  }

  function fillGrid(grid, items) {
    const frag = document.createDocumentFragment();
    for (const entry of items) frag.appendChild(buildTile(entry.item, entry.list, entry.index));
    grid.replaceChildren(frag);
    grid.classList.remove('is-shuffling');
  }

  function setupMore(container, hiddenCount, onMore) {
    container.hidden = hiddenCount <= 0;
    if (hiddenCount <= 0) return;
    const btn = container.querySelector('button');
    btn.textContent = 'Show ' + fmt(Math.min(hiddenCount, PAGE)) + ' more' + (hiddenCount > PAGE ? ' (' + fmt(hiddenCount - PAGE) + ' hidden)' : '');
    btn.onclick = onMore;
  }

  /* ---------- render ---------- */
  let renderQueued = false;
  function render() {
    if (renderQueued) return;
    renderQueued = true;
    queueMicrotask(() => { renderQueued = false; paint(); });
  }

  function paint() {
    const q = state.search.trim().toLowerCase();
    const match = (item) => !q || item.toLowerCase().includes(q);
    const deleting = state.mode === 'delete';
    const pinning = state.mode === 'favourite';

    el.countAll.textContent = fmt(state.copy.length);
    el.countFav.textContent = fmt(state.fav.length);

    $$('.tab').forEach((t) => {
      const on = t.dataset.tab === state.tab;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    el.deleteModeBtn.classList.toggle('is-active', deleting);
    el.deleteModeBtn.setAttribute('aria-pressed', deleting ? 'true' : 'false');
    el.favModeBtn.classList.toggle('is-active', pinning);
    el.favModeBtn.setAttribute('aria-pressed', pinning ? 'true' : 'false');
    document.body.classList.toggle('mode-delete', deleting);
    document.body.classList.toggle('mode-favourite', pinning);

    if (state.mode === 'browse') el.modeBanner.hidden = true;
    else {
      el.modeBanner.hidden = false;
      el.modeText.textContent = deleting
        ? 'Delete mode — click any tile to remove it from your vault.'
        : 'Favourite mode — click a tile to pin it to the top, or click a pinned tile to send it back.';
    }

    const favItems = state.fav.map((item, index) => ({ item, list: 'fav', index })).filter((x) => match(x.item)).reverse();
    const copyItems = state.copy.map((item, index) => ({ item, list: 'copy', index })).filter((x) => match(x.item)).reverse();
    const total = state.copy.length + state.fav.length;

    const showFav = favItems.length > 0;
    const showAll = state.tab === 'all' && copyItems.length > 0;

    el.favSection.hidden = !showFav;
    el.allSection.hidden = !showAll;
    if (showFav) {
      fillGrid(el.favGrid, favItems.slice(0, view.favLimit));
      el.favNote.textContent = fmt(favItems.length) + (q ? ' matching' : ' pinned');
      setupMore(el.favMore, favItems.length - view.favLimit, () => { view.favLimit += PAGE; render(); });
    }
    if (showAll) {
      fillGrid(el.allGrid, copyItems.slice(0, view.copyLimit));
      el.allNote.textContent = fmt(copyItems.length) + (q ? ' matching' : ' items');
      setupMore(el.allMore, copyItems.length - view.copyLimit, () => { view.copyLimit += PAGE; render(); });
    }

    // Empty collection prompt (shown under any remaining favourites)
    const showEmpty = state.tab === 'all' && state.copy.length === 0;
    el.emptyState.hidden = !showEmpty;
    if (showEmpty) {
      if (state.fav.length) {
        el.emptyTitle.textContent = 'Your collection is empty';
        el.emptyBody.textContent = 'Your ' + fmt(state.fav.length) + ' favourite' + (state.fav.length === 1 ? ' is' : 's are') + ' still safe above. Restore the starter set or add a pack to keep going.';
      } else {
        el.emptyTitle.textContent = 'Your vault is empty';
        el.emptyBody.textContent = 'Add an image link above, or start with a ready-made pack.';
      }
    }

    // No-results for the active view
    const activeVisible = state.tab === 'all' ? favItems.length + copyItems.length : favItems.length;
    const noResults = total > 0 && activeVisible === 0;
    el.noResults.hidden = !noResults;
    if (noResults) {
      if (state.tab === 'favourites' && !q) {
        el.noResultsTitle.textContent = 'No favourites yet';
        el.noResultsText.textContent = 'Open Favourite mode and click the tiles you want to pin, or press the star badge on a tile.';
        el.clearSearchBtn.hidden = true;
      } else {
        el.noResultsTitle.textContent = 'No matches';
        el.noResultsText.textContent = 'Nothing in this view matches “' + state.search.trim() + '”. Try a shorter search.';
        el.clearSearchBtn.hidden = false;
      }
    }
  }

  /* ---------- tile actions ---------- */
  function handleTileClick(ev) {
    const tile = ev.target.closest('.tile');
    if (!tile) return;
    const list = tile.dataset.list === 'fav' ? 'fav' : 'copy';
    const index = Number(tile.dataset.index);
    const arr = list === 'fav' ? state.fav : state.copy;
    const item = arr[index];
    if (typeof item !== 'string') return;

    if (state.mode === 'delete') {
      arr.splice(index, 1);
      if (list === 'fav') saveFav(); else saveCopy();
      tile.classList.add('is-removing');
      el.favGrid.style.pointerEvents = 'none';
      el.allGrid.style.pointerEvents = 'none';
      setTimeout(() => { el.favGrid.style.pointerEvents = ''; el.allGrid.style.pointerEvents = ''; render(); }, 180);
      toast('Removed from ' + (list === 'fav' ? 'favourites' : 'vault'), 'info');
      return;
    }

    if (state.mode === 'favourite') {
      arr.splice(index, 1);
      const target = list === 'fav' ? state.copy : state.fav;
      target.push(item);
      saveCopy(); saveFav();
      render();
      toast(list === 'fav' ? 'Moved back to the vault' : 'Pinned to favourites', 'success');
      return;
    }

    // browse: copy
    copyToClipboard(item).then((ok) => {
      if (!ok) { toast('Clipboard is blocked here — copy the link manually instead.', 'error'); return; }
      markCopied(tile);
      toast(isUrl(item) ? 'Link copied — paste it in Discord' : 'Text copied to clipboard', 'success');
    });
  }

  let copiedTimer = null;
  function markCopied(tile) {
    $$('.tile.is-copied').forEach((t) => {
      t.classList.remove('is-copied');
      setBadge(t, badgeIcon(state.mode, t.dataset.list === 'fav'), t.dataset.list === 'fav');
    });
    tile.classList.add('is-copied');
    setBadge(tile, ICON.check, false);
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      if (!tile.isConnected) return;
      tile.classList.remove('is-copied');
      const isFav = tile.dataset.list === 'fav';
      setBadge(tile, badgeIcon(state.mode, isFav), isFav);
    }, 1500);
  }

  /* ---------- modal system ---------- */
  const modalStack = [];
  let lastFocus = null;
  let confirmResolver = null;

  function syncModalChrome() {
    if (!modalStack.length) {
      el.backdrop.hidden = true;
      document.body.classList.remove('no-scroll');
      if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === 'function') { try { lastFocus.focus(); } catch (e) {} }
      lastFocus = null;
    } else {
      el.backdrop.hidden = false;
      document.body.classList.add('no-scroll');
    }
  }
  function focusFirst(node, selector) {
    setTimeout(() => {
      if (!node || node.hidden) return;
      const f = node.querySelector(selector || '[data-close]');
      if (f) f.focus();
    }, 40);
  }
  function openModal(id) {
    const node = document.getElementById(id);
    if (!node || modalStack.includes(node)) return;
    if (id === 'modal-packs') { el.packSearch.value = packState.query; openPacks(); }
    if (!modalStack.length) { lastFocus = document.activeElement; el.backdrop.hidden = false; document.body.classList.add('no-scroll'); }
    node.hidden = false;
    modalStack.push(node);
    syncModalChrome();
    focusFirst(node, id === 'modal-packs' ? '#packSearch' : '[data-close]');
  }
  function closeModal(node) {
    if (!node) node = modalStack[modalStack.length - 1];
    if (!node) return;
    if (node === el.confirmModal) { resolveConfirm(false); return; }
    const i = modalStack.indexOf(node);
    if (i >= 0) modalStack.splice(i, 1);
    node.hidden = true;
    syncModalChrome();
    if (modalStack.length) focusFirst(modalStack[modalStack.length - 1], '[data-close]');
  }
  function closeAllModals() {
    el.confirmModal.hidden = true;
    if (confirmResolver) { const r = confirmResolver; confirmResolver = null; r(false); }
    modalStack.length = 0;
    el.packsModal.hidden = true; el.settingsModal.hidden = true; el.helpModal.hidden = true;
    syncModalChrome();
  }
  function askConfirm(opts) {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      el.confirmTitle.textContent = opts.title;
      el.confirmBody.textContent = opts.body || '';
      el.confirmYes.textContent = opts.confirmLabel || 'Confirm';
      el.confirmNo.textContent = opts.cancelLabel || 'Cancel';
      el.confirmYes.className = 'btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger');
      if (!modalStack.length) { lastFocus = document.activeElement; el.backdrop.hidden = false; document.body.classList.add('no-scroll'); }
      el.confirmModal.hidden = false;
      modalStack.push(el.confirmModal);
      syncModalChrome();
      setTimeout(() => { if (!el.confirmModal.hidden) el.confirmNo.focus(); }, 40);
    });
  }
  function resolveConfirm(ok) {
    if (modalStack[modalStack.length - 1] !== el.confirmModal) return;
    modalStack.pop();
    el.confirmModal.hidden = true;
    const resolver = confirmResolver; confirmResolver = null;
    syncModalChrome();
    if (resolver) resolver(ok);
    if (modalStack.length) focusFirst(modalStack[modalStack.length - 1], 'input, button:not([disabled])');
  }

  /* ---------- pack library ---------- */
  function openPacks() {
    if (packState.manifest) { renderPackGrid(); return; }
    const loading = document.createElement('p');
    loading.className = 'pack-none';
    loading.textContent = 'Loading packs…';
    el.packNoResults.hidden = true;
    el.packGrid.replaceChildren(loading);
    fetch('packs/manifest.json')
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((manifest) => { packState.manifest = Array.isArray(manifest) ? manifest : []; renderPackGrid(); })
      .catch(() => {
        el.packGrid.replaceChildren();
        el.packNoResults.hidden = false;
        el.packNoResults.textContent = 'Could not load the pack library. Check your connection and reopen Packs.';
      });
  }

  function ensurePack(file) {
    if (packState.data.has(file)) return Promise.resolve(packState.data.get(file));
    if (packState.loading.has(file)) return packState.loading.get(file);
    const p = fetch('packs/' + encodeURIComponent(file))
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((arr) => {
        const list = Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()) : [];
        packState.data.set(file, list);
        return list;
      })
      .finally(() => packState.loading.delete(file));
    packState.loading.set(file, p);
    return p;
  }

  function sampleItems(list, n) {
    if (list.length <= n) return list.slice();
    const out = [];
    for (let i = 0; i < n; i++) out.push(list[Math.round(i * (list.length - 1) / (n - 1))]);
    return out;
  }

  function renderPackGrid() {
    const q = packState.query.trim().toLowerCase();
    const list = packState.manifest.filter((p) => !q || p.name.toLowerCase().includes(q));
    packState.cards.clear();
    const frag = document.createDocumentFragment();
    for (const entry of list) {
      const card = document.createElement('article');
      card.className = 'pack-card';
      const pv = document.createElement('div');
      pv.className = 'pack-preview is-loading';
      const meta = document.createElement('div');
      meta.className = 'pack-meta';
      const h = document.createElement('h3');
      h.textContent = entry.name; h.title = entry.name;
      const c = document.createElement('span');
      c.textContent = fmt(entry.count) + ' emojis';
      meta.append(h, c);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn btn-soft btn-small'; btn.textContent = 'Add pack';
      btn.setAttribute('aria-label', 'Add pack ' + entry.name);
      btn.addEventListener('click', () => importPack(entry, btn));
      card.append(pv, meta, btn);
      packState.cards.set(entry.file, card);
      frag.appendChild(card);
    }
    el.packGrid.replaceChildren(frag);
    el.packNoResults.hidden = list.length !== 0;
    if (!list.length) el.packNoResults.textContent = 'No packs match that name.';
    for (const entry of list) hydratePreview(entry);
  }

  function hydratePreview(entry) {
    ensurePack(entry.file).then((list) => {
      const fresh = packState.cards.get(entry.file);
      if (!fresh) return;
      const pv = fresh.querySelector('.pack-preview');
      pv.classList.remove('is-loading');
      if (!list.length) { pv.classList.add('is-error'); pv.textContent = 'Empty pack'; return; }
      pv.replaceChildren(...sampleItems(list, 4).map((src) => {
        const img = document.createElement('img');
        img.loading = 'lazy'; img.alt = ''; img.src = normalizeDiscordUrl(src);
        img.addEventListener('error', () => img.remove(), { once: true });
        return img;
      }));
    }).catch(() => {
      const fresh = packState.cards.get(entry.file);
      if (!fresh) return;
      const pv = fresh.querySelector('.pack-preview');
      pv.classList.remove('is-loading'); pv.classList.add('is-error'); pv.textContent = 'Couldn’t load preview';
    });
  }

  async function importPack(entry, btn) {
    const original = btn.textContent;
    btn.disabled = true; btn.textContent = 'Loading…';
    let list;
    try { list = await ensurePack(entry.file); }
    catch (e) {
      btn.disabled = false; btn.textContent = original;
      toast('Could not load that pack. Check your connection and try again.', 'error');
      return;
    }
    btn.disabled = false; btn.textContent = original;
    if (!list.length) { toast('That pack is empty.', 'info'); return; }
    const ok = await askConfirm({
      title: 'Add “' + entry.name + '” to your vault?',
      body: 'This adds ' + fmt(list.length) + ' emojis to your collection. You can remove them later in Delete mode.',
      confirmLabel: 'Add ' + fmt(list.length) + ' emojis',
      danger: false,
    });
    if (!ok) return;
    state.copy.push(...list.map(normalizeDiscordUrl));
    saveCopy();
    state.tab = 'all';
    resetViewLimits();
    render();
    btn.textContent = 'Added ✓';
    btn.classList.add('is-added');
    setTimeout(() => { if (btn.isConnected) { btn.textContent = original; btn.classList.remove('is-added'); } }, 2400);
    toast('Added ' + fmt(list.length) + ' emojis from ' + entry.name, 'success');
  }

  /* ---------- vault operations ---------- */
  function resetViewLimits() { view.favLimit = PAGE; view.copyLimit = PAGE; }
  function setTab(tab) { state.tab = tab; resetViewLimits(); render(); }
  function setMode(mode) {
    state.mode = state.mode === mode ? 'browse' : mode;
    if (state.mode === 'favourite') state.tab = 'all';
    resetViewLimits();
    render();
  }
  function setSearch(value) { state.search = value; resetViewLimits(); render(); }

  function submitAdd() {
    const raw = el.addInput.value;
    if (!raw.trim()) { el.addInput.focus(); return; }
    const items = parseAddInput(raw);
    if (!items.length) {
      toast('Nothing to add. Paste an https:// image link, a <:emoji:id> code, or start with !text your words.', 'error');
      return;
    }
    el.addInput.value = '';
    if (el.searchInput.value) { el.searchInput.value = ''; state.search = ''; }
    state.tab = 'all';
    resetViewLimits();
    state.copy.push(...items);
    saveCopy();
    render();
    const noun = items.length === 1
      ? (isUrl(items[0]) ? 'Link added to your vault' : 'Text tile added')
      : fmt(items.length) + ' items added';
    toast(noun, 'success');
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type: type || 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportVault() {
    const payload = JSON.stringify(state.fav.concat(state.copy));
    downloadFile('imageclipboard-vault-export.json', payload, 'application/json');
    toast('Export downloaded (' + fmt(state.fav.length + state.copy.length) + ' items)', 'success');
  }

  async function handleImportFile(file) {
    if (!file) return;
    let json;
    try { json = JSON.parse(await file.text()); }
    catch (e) { toast('That file isn’t valid JSON.', 'error'); return; }
    if (!Array.isArray(json)) { toast('Expected a JSON array of links or text, like an export file.', 'error'); return; }
    const items = [];
    for (const obj of json) {
      if (typeof obj !== 'string' || !obj.trim()) continue;
      const v = obj.trim();
      items.push(isUrl(v) ? normalizeDiscordUrl(v) : v);
    }
    if (!items.length) { toast('No usable entries found in that file.', 'info'); return; }
    state.copy.push(...items);
    saveCopy();
    if (el.searchInput.value) { el.searchInput.value = ''; state.search = ''; }
    state.tab = 'all';
    resetViewLimits();
    render();
    toast('Imported ' + fmt(items.length) + ' items into your vault', 'success');
  }

  function uniqueStrings(arr) {
    const seen = new Set();
    const out = [];
    for (const s of arr) if (!seen.has(s)) { seen.add(s); out.push(s); }
    return out;
  }
  function removeDuplicates() {
    const before = state.copy.length + state.fav.length;
    const hadCopy = state.copy.length, hadFav = state.fav.length;
    state.copy = uniqueStrings(state.copy);
    state.fav = uniqueStrings(state.fav);
    const removed = before - state.copy.length - state.fav.length;
    if (removed) {
      if (state.copy.length !== hadCopy) saveCopy();
      if (state.fav.length !== hadFav) saveFav();
      resetViewLimits();
      render();
      toast('Removed ' + fmt(removed) + ' duplicate' + (removed === 1 ? '' : 's'), 'success');
    } else {
      toast('No duplicates found — your vault is tidy', 'info');
    }
  }

  async function deleteAll() {
    if (!state.copy.length) { toast('Your collection is already empty.', 'info'); return; }
    const ok = await askConfirm({
      title: 'Delete all items?',
      body: 'This removes ' + fmt(state.copy.length) + ' items from your collection. Favourites are kept. This cannot be undone.',
      confirmLabel: 'Delete all',
    });
    if (!ok) return;
    state.copy = [];
    saveCopy();
    state.mode = 'browse'; state.tab = 'all';
    resetViewLimits();
    render();
    closeAllModals();
    toast('Collection cleared — favourites are safe', 'info');
  }

  async function restoreDefaults() {
    const ok = await askConfirm({
      title: 'Reset to defaults?',
      body: 'Your collection will be replaced with the ' + fmt(DEFAULTS.length) + ' starter emojis. Favourites are kept. This cannot be undone.',
      confirmLabel: 'Reset vault',
    });
    if (!ok) return;
    state.copy = DEFAULTS.slice();
    saveCopy();
    state.mode = 'browse'; state.tab = 'all'; state.search = '';
    el.searchInput.value = '';
    resetViewLimits();
    render();
    closeAllModals();
    toast('Starter collection restored', 'success');
  }

  /* ---------- events & boot ---------- */
  function onKeyDown(ev) {
    const key = ev.key;
    if ((ev.ctrlKey || ev.metaKey) && String(key).toLowerCase() === 'k') {
      ev.preventDefault();
      if (modalStack.length) closeAllModals();
      el.searchInput.focus(); el.searchInput.select();
      return;
    }
    if (key === 'Escape') {
      if (modalStack.length) {
        const top = modalStack[modalStack.length - 1];
        if (top === el.confirmModal) resolveConfirm(false); else closeModal(top);
        return;
      }
      if (state.mode !== 'browse') { state.mode = 'browse'; render(); return; }
      if (el.searchInput.value) { el.searchInput.value = ''; setSearch(''); el.searchInput.blur(); }
      return;
    }
    if (key === '/' && !modalStack.length) {
      const active = document.activeElement;
      if (!active || !/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
        ev.preventDefault(); el.searchInput.focus();
      }
    }
  }

  function bindEvents() {
    el.addForm.addEventListener('submit', (ev) => { ev.preventDefault(); submitAdd(); });

    $$('.tab').forEach((t) => t.addEventListener('click', () => setTab(t.dataset.tab)));
    el.deleteModeBtn.addEventListener('click', () => setMode('delete'));
    el.favModeBtn.addEventListener('click', () => setMode('favourite'));
    el.modeDone.addEventListener('click', () => setMode('browse'));
    el.clearSearchBtn.addEventListener('click', () => { el.searchInput.value = ''; setSearch(''); el.searchInput.focus(); });
    el.resetDefaultsBtn.addEventListener('click', restoreDefaults);

    el.favGrid.addEventListener('click', handleTileClick);
    el.allGrid.addEventListener('click', handleTileClick);

    let searchTimer = null;
    el.searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => setSearch(el.searchInput.value), 110);
    });

    document.addEventListener('click', (ev) => {
      const opener = ev.target.closest('[data-open]');
      if (opener) {
        const map = { packs: 'modal-packs', settings: 'modal-settings', help: 'modal-help' };
        const id = map[opener.dataset.open];
        if (id) openModal(id);
        return;
      }
      const closer = ev.target.closest('[data-close]');
      if (closer) {
        const modal = closer.closest('.modal');
        if (modal) closeModal(modal);
      }
    });

    el.backdrop.addEventListener('click', () => {
      const top = modalStack[modalStack.length - 1];
      if (top && top !== el.confirmModal) closeModal(top);
    });
    el.confirmYes.addEventListener('click', () => resolveConfirm(true));
    el.confirmNo.addEventListener('click', () => resolveConfirm(false));

    el.packSearch.addEventListener('input', () => {
      packState.query = el.packSearch.value;
      if (packState.manifest) renderPackGrid();
    });

    el.exportBtn.addEventListener('click', exportVault);
    el.importBtn.addEventListener('click', () => el.importFile.click());
    el.importFile.addEventListener('change', async () => {
      const f = el.importFile.files && el.importFile.files[0];
      await handleImportFile(f);
      el.importFile.value = '';
    });
    el.dedupeBtn.addEventListener('click', removeDuplicates);
    el.deleteAllBtn.addEventListener('click', deleteAll);
    el.resetBtn.addEventListener('click', restoreDefaults);

    document.addEventListener('keydown', onKeyDown);

    // Keep multiple open tabs in sync (nice for a clipboard tool)
    window.addEventListener('storage', (ev) => {
      if (ev.key !== LS_COPY && ev.key !== LS_FAV) return;
      if (ev.key === LS_COPY) state.copy = readList(LS_COPY, []);
      if (ev.key === LS_FAV) state.fav = readList(LS_FAV, []);
      resetViewLimits();
      render();
    });
  }

  function init() {
    state.copy = readList(LS_COPY, DEFAULTS);
    state.fav = readList(LS_FAV, []);
    bindEvents();
    render();

    let onboarded = null;
    try { onboarded = localStorage.getItem(LS_ONBOARDED); } catch (e) {}
    if (!onboarded) {
      try { localStorage.setItem(LS_ONBOARDED, '1'); } catch (e) {}
      openModal('modal-help');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
