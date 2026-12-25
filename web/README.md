# ImageClipboard — Vault

A local-first emoji clipboard for Discord. Paste an emoji link, an emoji code or plain text, then click any tile to copy it. Built as an independent, redesigned reimplementation of the open-source [imageclipboard](https://github.com/BibiClover/imageclipboard) project, with feature parity and a new UI.

**Live:** https://imageclipboard-vault.surge.sh

![status](https://img.shields.io/badge/build-static%20site-8b5cf6)

## Features

- **Add anything** — image URLs, Discord emoji codes (`<:name:id>`, animated `<a:name:id>`), Discord message links (normalised to `?size=48`, stickers to `?size=160`), or `!text your words` for text tiles.
- **One-click copy** — click a tile to copy its URL/text; green check badge + toast confirmation; clipboard API with a legacy fallback.
- **Favourites** — pin tiles in Favourite mode (or via the star badge in the Favourites tab); favourites render in their own pinned group and are protected from cleanup.
- **Delete mode** — click tiles to remove them, one at a time.
- **Pack library** — 33 ready-made packs (8,263 emojis) with live previews, search and per-pack import confirmation.
- **Search & tabs** — instant search across the vault, All / Favourites views, Ctrl+K to focus search, Esc to exit modes/close dialogs.
- **Import / Export / Clean up** — JSON export (favourites first), JSON import, duplicate removal, delete-all and reset-to-defaults (both keep favourites) behind confirmation dialogs.
- **Local-first & synced** — stored in `localStorage` under the original `copyData` / `favData` keys (existing imageclipboard data carries over), synced live across open tabs.
- **Thoughtful rendering** — newest items first, lazy-loaded images, graceful broken-image fallback, “Show more” paging for huge collections, responsive down to small phones, reduced-motion support, accessible focus states and ARIA labels.

## Tech

Zero build step and zero runtime dependencies: static HTML, one hand-written CSS file and one vanilla JS file, plus JSON data.

```
index.html            markup + modals
css/style.css         design tokens, layout, components, responsive rules
js/app.js             state, parser, renderer, pack loader, dialogs
data/default.js       starter collection (207 emojis)
packs/*.json          33 pack collections
packs/manifest.json   pack index (names + counts)
favicon.svg           app icon
```

Run locally with any static server, for example:

```bash
npx serve .          # or: python -m http.server 8080
```

## Deploying

```bash
npx surge . imageclipboard-vault.surge.sh
```

## Credits & licence

- Functionality and bundled data are based on [BibiClover/imageclipboard](https://github.com/BibiClover/imageclipboard), © 2023 Clover, MIT licensed. Those upstream portions remain under the MIT License (see [NOTICE](NOTICE) and [LICENSE-MIT](LICENSE-MIT)).
- UI, stylesheet, markup and application logic are an original clean-room redesign, **dual-licensed under MIT OR Apache-2.0**, at your option.
- See [LICENSE](LICENSE) for the overview, plus [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).

Emoji images are loaded from Discord's CDN; a few emojis from the original data set have since been deleted upstream and show a fallback tile.
