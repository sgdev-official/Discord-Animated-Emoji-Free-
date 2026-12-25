#!/usr/bin/env node
/**
 * Builds hook/assets/emoji-data.json from the web vault data (web/packs + web/data/default.js).
 *
 * Output is a compact, deduplicated index that the injected picker understands:
 *   { base, suffix, emojis: ["<id>.<ext>", ...], packs: [{ name, items: [index...] }], defaults: [index...] }
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const packsDir = path.join(root, 'web', 'packs');
const outFile = path.join(root, 'hook', 'assets', 'emoji-data.json');

const BASE = 'https://cdn.discordapp.com/emojis/';
const SUFFIX = '?size=48';

const emojis = [];
const index = new Map();
function intern(url) {
  if (typeof url !== 'string' || !url.startsWith('http')) return -1;
  let core = null;
  if (url.startsWith(BASE)) {
    // Keep only the "<id>.<ext>" part; force the size we render at.
    core = url.slice(BASE.length).split('?')[0];
    if (!/^[\w.-]+$/.test(core)) core = null;
  } else {
    // Stickers and other Discord CDN assets are kept verbatim.
    core = url;
  }
  if (!core) return -1;
  let i = index.get(core);
  if (i === undefined) {
    i = emojis.length;
    emojis.push(core);
    index.set(core, i);
  }
  return i;
}

const manifest = JSON.parse(fs.readFileSync(path.join(packsDir, 'manifest.json'), 'utf8'));
const packs = [];
for (const entry of manifest) {
  const list = JSON.parse(fs.readFileSync(path.join(packsDir, entry.file), 'utf8'));
  const items = [];
  for (const url of list) {
    const i = intern(url);
    if (i >= 0) items.push(i);
  }
  packs.push({ name: entry.name, items });
}

// Starter collection from web/data/default.js (a JS file: `window.IC_DEFAULT_DATA = [...]`)
const defaultsSrc = fs.readFileSync(path.join(root, 'web', 'data', 'default.js'), 'utf8');
const m = defaultsSrc.match(/\[([\s\S]*)\]/);
const defaults = [];
if (m) {
  for (const raw of m[1].match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g) || []) {
    let url;
    try { url = JSON.parse('"' + raw.slice(1, -1).replace(/"/g, '\\"') + '"'); } catch { continue; }
    const i = intern(url);
    if (i >= 0 && !defaults.includes(i)) defaults.push(i);
  }
}

const animated = emojis.filter((e) => e.endsWith('.gif')).length;
const data = { v: 1, base: BASE, suffix: SUFFIX, emojis, packs, defaults };
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(data));

const packTotal = packs.reduce((n, p) => n + p.items.length, 0);
console.log(JSON.stringify({
  packs: packs.length,
  packEmojiEntries: packTotal,
  uniqueEmojis: emojis.length,
  animated,
  defaults: defaults.length,
  bytes: fs.statSync(outFile).size,
}, null, 2));
