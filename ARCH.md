# Architecture

This document explains how the **Free Nitro Emoji hook** is put together: what runs where, how the Rust binary talks to Discord, how the picker behaves inside the Discord renderer, and where the security boundaries are.

> Discord is a closed-source Electron app and its DOM changes between releases. Everything below describes the integration as verified against **Discord desktop 1.0.9275** (Dec 2026, Windows 11). Treat Discord-side selectors and behaviour as empirical, not as a stable public API.

## 1. Purpose and non-goals

**What it does**

- Adds one happy-face button at the end of the Discord message-composer toolbar.
- Opens a self-contained emoji picker (8,241 emojis across 33 packs, 1,979 animated).
- On click, pastes the emoji as a masked markdown link, `[.](<CDN URL>)`, into the message composer so the raw URL is hidden even when typed text is present.
- With **Auto-send** on and an empty composer, also submits the message.
- Re-applies the button after Discord UI reloads while the hook is running.

**What it deliberately does not do**

- It does not modify Discord's installation files, `app.asar`, or any on-disk resource.
- It does not read, log, or transmit Discord tokens, passwords, or message history.
- It does not contact any server. The emoji index is compiled into the executable and the picker runs fully offline.
- It does not emulate a bot account. Every action happens inside the user's own logged-in desktop client.

## 2. System overview

```
free-nitro-hook.exe (Rust, user's PC)            loopback only             Discord desktop (Electron)
┌────────────────────────────────────┐      HTTP GET /json/list      ┌────────────────────────────────┐
│ CLI options                        │ ────────────────────────────▶ │ DevTools HTTP endpoint          │
│ Port discovery / Discord launcher  │      127.0.0.1:<port>         │ 127.0.0.1:<port>                │
│ Minimal DevTools (CDP) client      │ ◀──────────────────────────── │ (random port unless pinned)     │
│ Reconnect + relaunch loop          │      WebSocket (CDP)          │                                 │
└────────────────────────────────────┘                               │ Renderer: Discord web app       │
                                                                      │  └─ inject.js (in-page)         │
                                                                      │      ├─ toolbar button          │
                                                                      │      └─ shadow-DOM picker       │
                                                                      └────────────────────────────────┘
```

There are two executables' worth of logic, and only one executable file:

1. **`hook/src/main.rs`** - a native Rust program that finds (or restarts) Discord, attaches over the Chrome DevTools Protocol (CDP), and injects JavaScript.
2. **`hook/src/inject.js`** - the JavaScript that runs inside Discord's renderer: it renders the toolbar button and picker and manipulates the message composer.

The emoji dataset (`hook/assets/emoji-data.json`) is baked into the Rust binary at compile time and substituted into `inject.js` before injection, so the hook makes **no network requests of any kind**.

## 3. Repository map

| Path | Role |
| --- | --- |
| `hook/src/main.rs` | CLI, port discovery, Discord relaunch/restore, HTTP + WebSocket CDP client, install/remove loop |
| `hook/src/inject.js` | Injected script: button injection, picker UI, state, composer paste/send logic |
| `hook/assets/emoji-data.json` | Compact emoji index embedded into the binary (`include_str!`) |
| `hook/scripts/build-data.js` | Regenerates `emoji-data.json` from the data under `web/` |
| `hook/dist/free-nitro-hook.exe` | Prebuilt Windows x64 release binary (also attached to GitHub Releases) |
| `hook/Cargo.toml`, `hook/Cargo.lock` | Rust package metadata and pinned dependency graph |
| `web/` | ImageClipboard Vault static web app (separate product, shared emoji data) |
| `.github/workflows/build.yml` | CI: builds and smoke-tests the exe on every hook change |
| `.github/workflows/release.yml` | CD: on a `v*` tag, builds and publishes a GitHub Release with the portable exe |
| `.github/release-notes.md` | Body text for published releases |
| `ARCH.md`, `BUG-FIX.md`, `ACCESSIBILITY.md`, `CONTRIBUTION.md` | Project documentation |

## 4. The Rust side (`free-nitro-hook`)

### 4.1 Startup and option parsing

`main()` accepts `--port`, `--relaunch` / `--no-relaunch`, `--remove`, `--restore`, `--no-restore`, `-h/--help`, and `-V/--version`. Without `--port`, the port is resolved in this order:

1. If something already listens on `127.0.0.1:9222` (e.g. Discord started manually with that port), use `9222`.
2. Otherwise read the first line of `%APPDATA%\discord\DevToolsActivePort` (or the PTB/Canary equivalent), which Chromium writes with the loopback port it actually bound, and use that if it is listening.
3. Otherwise fall back to `9222`, which will fail and trigger a relaunch.

### 4.2 Discord relaunch, restore and port hardening

On Windows, `discord_app` locates the newest installed `Discord.exe` (or PTB/Canary) under `%LOCALAPPDATA%`. Relaunching:

- closes every process of that channel with `taskkill /F /IM <channel>.exe` (otherwise Discord's single-instance lock swallows the new launch);
- removes a stale `DevToolsActivePort` file;
- starts Discord detached with `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1` (or the user's `--port N` if pinned);
- waits up to 45 s for the port from the new `DevToolsActivePort` to accept TCP connections.

Because Chromium binds remote debugging to loopback regardless, and because the hook no longer passes `--remote-allow-origins=*`, the endpoint is reachable only from the same machine and enforces normal WebSocket origin checks.

Two related paths reuse the same launcher code:

- `--restore`: kill Discord and start it again with **no debug flags**, then exit.
- Ctrl+C / console close: the `SetConsoleCtrlHandler` callback (`on_ctrl`) calls the normal restart before exiting, unless `--no-restore` was given. This is what closes the port when the user stops the hook.

### 4.3 Attaching over CDP

`connect_discord(port)` does the following:

1. `GET http://127.0.0.1:<port>/json/list` over a hand-written HTTP/1.1 request on a raw `TcpStream` (no HTTP client crate; handles `Content-Length` and chunked responses).
2. Keeps targets of type `page` whose URL starts with `https://discord.com/`, `https://ptb.discord.com/`, or `https://canary.discord.com/`, preferring one whose URL contains `/channels/`.
3. Opens the target's `webSocketDebuggerUrl` using `tungstenite`, sets `TCP_NODELAY`, and wraps it in a tiny `Cdp` struct with a monotonically increasing JSON-RPC id.

`Cdp::call` sends a request and reads frames until the matching `id` arrives, skipping unrelated events. `Cdp::eval` wraps `Runtime.evaluate` (`returnByValue: true`, `userGesture: true`) and converts page exceptions into errors.

### 4.4 Injection and lifecycle

`install(cdp, source)` performs three CDP calls:

1. `Runtime.evaluate` to clear `window.__freeNitroHookDisabled` (a flag left by a previous `--remove`).
2. `Page.enable` + `Page.addScriptToEvaluateOnNewDocument({source})` so the script runs automatically on every reload of that target.
3. `Runtime.evaluate({source})` to run it against the already-loaded page.

The script returns a short status string (`installed`, `already`, `removed`, `disabled`, …) which the hook prints.

While attached, `main()` blocks in `pump()`, reading WebSocket frames and answering ping/pong until the socket closes, the hook loses Discord, or the process is stopped. On disconnect it loops: reconnect every 1.5 s, and if the port is unreachable it relaunches Discord at most once every 30 s (so it never fights a user who is manually closing Discord).

`--remove` connects once, sets `window.__freeNitroHookDisabled = true` and calls `window.__freeNitroEmojiHook.remove()`. The flag makes any other live hook instance back off; a fresh hook launch clears it and re-injects.

**Threading model:** single-threaded, blocking. The only asynchronous input is the Windows console control handler, which restores Discord and exits. There are no background threads, no timers beyond plain sleeps, and no persistent state on disk.

### 4.5 Dependencies

`serde_json` for CDP JSON, `tungstenite` for WebSocket, and `std` for everything else (TCP, process management, timers). Built with Cargo, edition 2021.

## 5. The injected script (`inject.js`)

The script is an IIFE. Before injection, `make_source()` replaces the token `__IC_EMOJI_DATA__` with the JSON from `emoji-data.json`. In the renderer it:

### 5.1 Prepares data

- Expands each emoji entry into a direct CDN URL (`DATA.base + entry + DATA.suffix`, unless the entry is already absolute).
- Marks animated entries by `.gif` suffix.
- Builds a URL index, a per-emoji pack list, and the `ALL` / `ANIMATED` index arrays.
- Stores state in a plain object on `window.__freeNitroEmojiHookStore`, because Discord's renderer exposes neither `localStorage` nor `sessionStorage`. Favourites, recent emojis, and the Auto-send preference live for the current document session.

### 5.2 Injects the toolbar button

- A `MutationObserver` on `document.body` schedules `ensureButton()` (debounced to ~60 ms).
- `findToolbar()` finds the visible `[aria-label="Add Emoji"]` button, walks up to the expression-picker slot and its row, then appends a cloned-class slot containing `<button class="ic-hook-trigger">` with the happy-face SVG.
- The button sets `aria-label="Free Nitro Emoji — open emoji picker"`, `aria-haspopup="dialog"`, and tracks `aria-expanded`.
- `ensureButton()` is idempotent and removes stale duplicates, so React re-renders do not accumulate buttons.
- Light-DOM styles are injected once into `<style id="ic-hook-style">`.

### 5.3 Renders the picker in a shadow root

- A fixed, full-viewport host element (`#ic-free-nitro-root`, `z-index: 2147483000`, `pointer-events: none`) holds an **open shadow root**, isolating the picker's CSS from Discord and vice versa.
- Markup: backdrop, dialog panel, header (brand, Vault link, close), search field, filter chips (`Animated`, `All`, `Favourites`, `Recent`), pack `<select>`, scrollable option grid, empty-state block, footer (count, Auto-send switch, hint), and a toast.
- On wide viewports the panel is positioned above the toolbar button, right-aligned and clamped to the window. Below 620 px wide or 460 px tall it switches to a centered modal with a backdrop.
- Filtering, search (pack name or emoji ID), and pack selection compute an index list with `computeList()`. The grid renders 88 tiles per page (`PAGE`) and appends more on scroll.

### 5.4 Composer integration

This is the delicate part, because Discord's composer is a **Slate** rich-text editor, not a plain textarea.

- `findEditor()` selects the **chat composer** only: a visible `[data-slate-editor="true"][contenteditable="true"]` inside a `<form>`, with `aria-label` starting with `Message` or `role="textbox"`. Discord also renders a Slate editor for the channel search bar; that one has `role="combobox"`, a `Search …` label, and no form ancestor, so it is never chosen.
- `insertIntoComposer(text)` focuses the composer, collapses the selection to the end, and dispatches a synthetic `ClipboardEvent('paste')` carrying a `DataTransfer` with `text/plain`. Slate handles the paste like a real clipboard paste and updates its internal state. `execCommand('insertText')` is kept only as a fallback; it only mutates the DOM and leaves Slate's state stale.
- `sendComposer(editor)` dispatches synthetic `keydown`/`keypress`/`keyup` Enter events (`keyCode`/`which` 13) on the composer, which matches how Discord submits a message. There is no send button in Discord's web DOM.
- `markdownLink(url)` wraps the CDN URL as `[.](<url>)` (a masked markdown link whose visible text is a dot) so Discord never renders the bare URL, including when the composer already holds typed text.
- `pick(url, copyOnly)`:
  1. Records the emoji as recent.
  2. Finds the composer and checks whether it already contains draft text (`plainText(editor)`).
  3. Pastes that markdown link. If that fails or there is no composer, copies the raw link to the clipboard and toasts a hint.
  4. If **Auto-send** is on **and** the composer had no draft: waits 70 ms for Slate to commit the paste, presses Enter, toasts “Sent to chat ✨”, then 400 ms later re-checks the composer; if the link is still there it says “Inserted into your message — press Enter to send” instead of claiming success.
  5. Otherwise (Auto-send off or a draft exists): toasts “Added/Inserted … press Enter to send”.
- `toggleFav()` flips favourites directly from the star click target inside a tile. Shift-click and right-click copy the link instead of inserting it.

### 5.5 Public in-page API

`window.__freeNitroEmojiHook` exposes `{ version, ensure(), open(), remove() }`. Re-injecting the same version reuses the existing instance; a different version removes the old one first. `--remove` deletes the global and tears down the observer, listeners, styles, and host element.

## 6. Data pipeline

```
web/packs/*.json + web/data/default.js
        │
        │  node hook/scripts/build-data.js
        ▼
hook/assets/emoji-data.json         (index: base URL, suffix, emoji entries, packs with item indexes)
        │
        │  include_str!("../assets/emoji-data.json")
        ▼
free-nitro-hook.exe  ──make_source()──▶  injector source with __IC_EMOJI_DATA__ replaced
        │
        ▼
Page.addScriptToEvaluateOnNewDocument(source)  +  Runtime.evaluate(source)
```

`emoji-data.json` currently describes 8,241 emojis (1,979 `.gif`) in 33 packs. Because the data is in the binary, replacing a pack requires a rebuild, not a download.

## 7. Discord integration points

These are the assumptions about Discord's DOM. If Discord changes, this table is the first place to look.

| Purpose | Selector / attribute | Used by |
| --- | --- | --- |
| Find composer toolbar | visible `[aria-label="Add Emoji"]`, closest `.expression-picker-chat-input-button` | `findToolbar()` |
| Find toolbar row | expression-picker slot's parent element | `findToolbar()` |
| Find chat editor | visible `[data-slate-editor="true"][contenteditable="true"]` in a `<form>`, label starts with `Message` or `role="textbox"` | `findEditor()` |
| Reject search editor | non-form Slate editor with `aria-label="Search …"`, `role="combobox"` | implicitly via `findEditor()` |
| Detect/clear draft | editor `textContent` minus BOM/zero-width characters | `plainText()` |
| Insert text | synthetic `paste` `ClipboardEvent` with `DataTransfer` (`text/plain`) | `insertIntoComposer()` |
| Send message | synthetic Enter `keydown`/`keypress`/`keyup` on the editor | `sendComposer()` |
| Inject button | slot owner marker `data-ic-hook-btn="1"` | `ensureButton()` |
| Picker root | host `#ic-free-nitro-root` → open shadow root | `buildUi()` |
| Hook ↔ main | `window.__freeNitroEmojiHook`, `window.__freeNitroHookDisabled` | Rust `install()` / `remove_button()` |

## 8. Security model

**Protected assets:** the user's Discord account and session, their machine, and other users in their chats.

**Trust boundaries**

- *Network:* none. The hook opens no listening socket and makes no outbound connection except to Discord's loopback DevTools endpoint.
- *Discord renderer:* the injected script runs in the same JavaScript context as Discord's web app (a requirement of CDP evaluation). It reads only the DOM elements listed above and the composer's text to detect drafts. It does not read cookies, storage, tokens, or messages from the chat list.
- *Local machine:* the debugging port exists while the hook runs. It is loopback-only and on a random port by default, but any local process (or local browser page able to reach loopback, subject to Chromium's origin checks) could use it. The only complete mitigation is stopping the hook, which now restores Discord normally and closes the port.

**What leaves the machine:** nothing from the hook. When a user picks an emoji, they send a normal Discord message containing a `cdn.discordapp.com` URL (wrapped as a masked `[.](…)` markdown link); Discord's own client uploads that message and displays it to participants.

**Abuse considerations:** auto-send is message automation. It is on by default for empty composers, so users should avoid rapid bulk sending. The README and picker expose a toggle and explain the Terms of Service risk.

## 9. Failure modes and recovery

| Failure | Behaviour | Recovery |
| --- | --- | --- |
| Discord not running / no port | Relaunch on random loopback port (unless `--no-relaunch`) | Automatic |
| Discord starting up, window not yet created | Hook logs “listening … but no app window is open yet” and retries every 1.5 s | Automatic |
| Discord UI reload / renderer reload | `addScriptToEvaluateOnNewDocument` re-runs the injector; observer re-adds the button | Automatic |
| Discord closed while attached | Socket closes; hook reconnects/relaunches | Automatic |
| Injection exception | Logged; retried on the next loop iteration | Automatic |
| Hook killed without Ctrl+C | Discord keeps the debug port until it exits | Run `free-nitro-hook --restore` or quit Discord |
| Another hook instance running after `--remove` | The instance sees `__freeNitroHookDisabled` and stops re-adding the button | Start a fresh hook |
| Discord changes DOM labels | Button not found / editor not found; picker may still open via API but paste falls back to clipboard | Update `findToolbar()` / `findEditor()` and release |
| Composer is in a thread, modal, or voice view with no chat box | No editor found → URL copied to clipboard with toast | Normal behaviour |
| Emoji deleted from Discord CDN | Tile shows the 🖼 fallback; URL still copied if clicked | Data cleanup via `build-data.js` |

## 10. Build, CI and release

- **Local build:** `cargo +stable-x86_64-pc-windows-gnu build --release` (or default MSVC toolchain) inside `hook/`. CI uses `cargo build --release --locked` on `windows-latest`.
- **CI (`build.yml`):** runs on pushes touching `hook/**` or the workflow itself, builds, smoke-tests `--version` and `--help`, and uploads the exe as the `free-nitro-hook-windows-x64` artifact.
- **CD (`release.yml`):** triggered by pushing a `v*` tag whose name matches `Cargo.toml`'s version. It builds, smoke-tests, stages `free-nitro-hook-windows-x64.exe` plus `SHA256SUMS.txt`, and publishes a GitHub Release with those assets via the `gh` CLI and `GITHUB_TOKEN` (`contents: write`).

## 11. Known constraints and future work

- **Slate internals:** paste + synthetic Enter are verified against the current Discord client, but they depend on Discord's draft editor implementation. A future Discord rewrite (e.g. new editor framework) would break both insert and auto-send; the symptom would be the clipboard-fallback toast or “press Enter to send”.
- **Editor detection:** `findEditor()` assumes the chat composer is the only form-scoped Slate textbox. If Discord adds another form editor, prefer the one whose label starts with `Message`.
- **Session-only state:** favourites, recents, and the Auto-send toggle reset on every Discord reload because storage APIs are unavailable in the renderer. A future version could store them in the Rust process via a small CDP bridge.
- **Platform support:** automatic relaunch/restore is Windows-only. On other platforms the hook can attach with `--no-relaunch` if Discord is started manually with a loopback debugging port.
- **Largest practical risk:** debugging-port exposure to other local processes while the hook runs, and account-level Terms of Service risk from client modification and message automation. See `SECURITY` in `--help` and the README notes.
