# DFN — Discord Animated Emoji (Free)

DFN adds a happy-face button to the Discord desktop composer, right beside the **GIF / Sticker / Emoji / Apps** buttons. Click it and a clean emoji picker opens with **8,241 emojis (1,979 animated)** from 33 packs.

Picking an emoji inserts a masked markdown link, `[.](https://cdn.discordapp.com/…)`, at the end of your message. **You press Enter yourself — DFN never sends messages automatically and has no auto-send feature.**

The repo also ships the full **ImageClipboard Vault** web app (the original imageclipboard.com experience rebuilt with a new UI) in [`web/`](web/) — live at **https://imageclipboard-vault.surge.sh**.

Landing page and one-line Windows installer: **https://dfn.sgdev.is-a.bot** · installer: **https://dfn.sgdev.is-a.bot/install.ps1** (static files in [`site/`](site/), deployed to Surge by `.github/workflows/deploy-site.yml`).

```
discord-free-nitro-animated-emoji/
├─ hook/                   Rust app (Windows x64 binary, ~0.8 MB)
│  ├─ src/main.rs          CDP client, Discord launcher, script injector
│  ├─ src/inject.js        DFN button + picker overlay (runs inside Discord)
│  ├─ assets/emoji-data.json   compact index generated from the web data
│  ├─ scripts/build-data.js    regenerates emoji-data.json
│  ├─ dist/dfn.exe          prebuilt release binary
│  └─ Cargo.toml / Cargo.lock
├─ web/                    ImageClipboard Vault static site
├─ site/                   landing page + install.ps1 for dfn.sgdev.is-a.bot
├─ .github/workflows/build.yml     CI: builds DFN on Windows and uploads dfn.exe
├─ .github/workflows/release.yml   CD: on a v* tag, publishes a GitHub Release with the portable exe
├─ .github/workflows/deploy-site.yml CD: publishes site/ to Surge (uses the SURGE_TOKEN secret)
├─ ARCH.md                 architecture and security model
├─ BUG-FIX.md              root cause + verification log for fixed bugs
├─ ACCESSIBILITY.md        accessibility status, known gaps and roadmap
├─ CONTRIBUTION.md         development, testing and release guide
├─ LICENSE                 dual-license overview (MIT OR Apache-2.0)
├─ LICENSE-MIT             MIT license text (+ upstream data attribution)
├─ LICENSE-APACHE          Apache License 2.0 text
├─ NOTICE                  third-party attribution (imageclipboard data, MIT)
└─ README.md
```

## Quick start (Windows)

**One-line installer** (PowerShell — no admin rights):

```powershell
irm https://dfn.sgdev.is-a.bot/install.ps1 | iex
```

It downloads the latest portable exe and `SHA256SUMS.txt` from GitHub Releases, verifies the SHA-256 checksum, installs to `%LOCALAPPDATA%\Programs\DFN`, creates Start Menu / Desktop shortcuts, and launches DFN. The first launch restarts Discord, so send any unsent draft first. Re-run it to update; uninstall with `install.ps1 -Uninstall` (from the Start Menu shortcut). Read the script before running: https://dfn.sgdev.is-a.bot/install.ps1

Prefer a manual install?

1. **[Download the portable exe](https://github.com/sgdev-official/discord-free-nitro-animated-emoji/releases/latest)** from GitHub Releases (`dfn-windows-x64.exe`, with a `SHA256SUMS.txt` checksum). No installer — it's a single portable `.exe` you can keep in any folder. Or build/grab `hook/dist/dfn.exe`, or the artifact from the latest GitHub Actions run. The binary is unsigned, so SmartScreen may ask you to choose **More info → Run anyway**.
2. Double-click it (or run `dfn.exe` in a terminal).
   - If Discord isn't running with a debug port, DFN restarts it with remote debugging on a **random loopback-only port** (`127.0.0.1:<port>`, never `9222` and never exposed to the LAN). It can't reuse an already-open Discord, because Discord only honours launch flags on first start. Unsent text in the composer may be lost, so send it first.
   - If Discord is already listening on `127.0.0.1:9222` (e.g. you started it by hand), DFN attaches to it instead.
3. Look at the bottom-right of the message box: a **happy-face button** sits after the Apps button.
4. Click it and pick an emoji — DFN inserts `[.](https://cdn.discordapp.com/…)` at the end of whatever you're typing. **Nothing is sent automatically; press Enter in Discord yourself.** Shift-click or right-click a tile to copy the markdown link instead.

Keep the DFN console window open (minimise it; don't close it): it re-adds the button every time Discord reloads its UI. When you stop DFN (**Ctrl+C** or closing its window) it **restarts Discord normally, so the debugging port closes again** (use `--no-restore` to skip that). To pull the button out immediately without stopping DFN, run `dfn --remove`. If DFN was killed hard, run `dfn --restore` to close the port.

### CLI options

| Flag | Meaning |
| --- | --- |
| `--port <PORT>` | Attach to / relaunch Discord on this specific debugging port (default: use `9222` if something already listens there, otherwise relaunch on a random loopback port) |
| `--relaunch` | Restart Discord with debugging enabled if it isn't listening (default) |
| `--no-relaunch` | Never touch Discord; only attach when the port is already open |
| `--remove` | Remove the button and picker from the running Discord and exit |
| `--restore` | Restart Discord normally (closes the debugging port) and exit |
| `--no-restore` | When DFN stops, leave Discord running with debugging on |
| `-V` / `--version` | Print version |
| `-h` / `--help` | Print help |

Automatic relaunch and restore are implemented for the Windows desktop client only. Manual launch: start Discord with `--remote-debugging-port=0` (or any free port) bound to `127.0.0.1`, then run `dfn --no-relaunch` — DFN finds the port from Discord's `DevToolsActivePort` file.

## The picker

- **✦ Animated** (default) — every `.gif` emoji across all packs (1,979).
- **All** — everything (8,241). **★ Favourites** and **Recent** live in the picker's in-page store for the current Discord session (Discord's renderer does not expose `localStorage`).
- **Pack dropdown** — pick one of the 33 packs; **search** matches pack names and emoji IDs; the list is paged while you scroll so even "All" stays snappy.
- **Click** a tile → the masked markdown link `[.](https://cdn.discordapp.com/…)` is inserted into the chat message box (Slate-aware paste, so typing and Enter keep working). Nothing is ever sent automatically. **Shift-click** or **right-click** copies the markdown link instead. Hover a tile and hit the **star** to favourite it.
- No chat box open (e.g. you're viewing a channel list)? The markdown link goes to your clipboard with a hint instead.
- **Esc** or clicking outside closes the panel; **Vault ↗** opens the full web vault in your browser.
- Animated tiles get a tiny gradient dot; broken/deleted emojis fall back to a 🖼 placeholder. The picker lives in a shadow root so Discord's CSS and ours never clash.

## How it works

```
dfn.exe
   ├─ GET 127.0.0.1:<port>/json/list       find the Discord app window
   │     (port = 9222 if manually opened, else the random loopback port
   │      Chromium wrote to %APPDATA%\discord\DevToolsActivePort)
   ├─ WebSocket → DevTools protocol
   │    Page.addScriptToEvaluateOnNewDocument(injector)   re-added after reloads
   │    Runtime.evaluate(injector)                        install now
   └─ stays attached, reconnect loop if Discord goes away;
      on Ctrl+C / window close it restarts Discord without debug flags
injector (inside Discord's renderer)
   ├─ MutationObserver watches for the visible "Add Emoji" toolbar button
   ├─ appends one native-looking slot + happy-face button to that row (re-added after React re-renders)
   └─ the picker is self-contained (data embedded), so it keeps working if the DFN process is closed
```

- **Security hardening:** Chromium's `--remote-debugging-port` always binds to loopback, and DFN relaunches Discord on a random port (`--remote-debugging-port=0`, `--remote-debugging-address=127.0.0.1`) with **no `--remote-allow-origins=*`**. Phones and other devices on your Wi-Fi/LAN cannot reach the port; only `127.0.0.1:<random>` is open, and it closes when DFN stops and Discord restarts normally.
- No Discord files are patched and no token is read. The picker inserts the markdown link the way a paste does (it dispatches a `paste` `ClipboardEvent` with `text/plain` to the chat composer) — `execCommand('insertText')` is not enough because it only changes the DOM, not Slate's state, and the next keystroke or Enter would wipe it. **DFN never dispatches Enter and never sends a message.**
- Discord's renderer has more than one Slate editor (the channel search box in the header is one too), so the picker only targets the visible editor inside the message `form` (`aria-label="Message …"`).
- The masked markdown link is `[.](cdn.discordapp.com/…)` so the raw URL is hidden even alongside typed text. A message that is only the link shows a small clickable dot in Discord; it is not a real Nitro emoji.
- The emoji index is embedded in the binary at compile time (`include_str!`) — DFN makes **no network requests**.

## Build from source

Requires Rust (stable). On Windows with Visual Studio Build Tools the default MSVC toolchain works. Without MSVC, use the GNU toolchain:

```powershell
cd hook
cargo +stable-x86_64-pc-windows-gnu build --release      # or: cargo build --release
.\target\release\dfn.exe --version
```

Regenerate the data index after editing `web/packs` or `web/data/default.js`:

```bash
node hook/scripts/build-data.js      # writes hook/assets/emoji-data.json
```

CI (`.github/workflows/build.yml`) builds DFN on `windows-latest` and uploads it as the `dfn-windows-x64` artifact. Pushing a `v*` tag that matches `Cargo.toml` runs `.github/workflows/release.yml`, which builds, smoke-tests, and publishes a GitHub Release with the portable exe and its SHA-256 checksum — see [CONTRIBUTION.md](CONTRIBUTION.md#versioning-and-releases).

## Documentation

| Document | What's inside |
| --- | --- |
| [ARCH.md](ARCH.md) | How the Rust app, CDP injection, picker and composer insert flow work; security model; failure recovery |
| [BUG-FIX.md](BUG-FIX.md) | Root cause, fix, verification and regression guard for each fixed bug (editor targeting, Slate paste, UI overlap, markdown links, debug-port hardening) |
| [ACCESSIBILITY.md](ACCESSIBILITY.md) | Implemented keyboard/ARIA/focus features, known gaps (focus trap, emoji grid navigation, mouse-only favourite/copy, reduced motion, High Contrast), roadmap and manual test checklist |
| [CONTRIBUTION.md](CONTRIBUTION.md) | Local setup, build commands, security rules, testing checklist, versioning and release steps |

Tested against Discord desktop **1.0.9275** (Dec 2026), Windows 11, 1366×738 window. Discord's class names change from time to time; DFN anchors on the stable `aria-label="Add Emoji"` button, and if Discord ever changes that, `findToolbar()` in `hook/src/inject.js` is the one function to update.

## ImageClipboard Vault (`web/`)

The full web app: paste image URLs, Discord emoji codes or `!text …`, click any tile to copy, favourites, delete mode, search, 33-pack library, JSON import/export, dedupe, reset — all in `localStorage` under the original `copyData` / `favData` keys. Zero build step, zero dependencies.

```bash
cd web
npx serve .            # or any static server
npx surge . imageclipboard-vault.surge.sh
```

See [`web/README.md`](web/README.md) for the full feature list.

## Notes & limitations

- **A debug port is still a debug port.** It is loopback-only, so other devices on your network cannot reach it, and DFN uses a random port with normal origin checks. But any program running on *this PC* (including a browser tab or another local process) can still connect while the port is open, and that's enough to control Discord. Stop DFN when you're done — it restarts Discord normally and closes the port — and only run it on a machine you trust.
- Not affiliated with or endorsed by Discord. DFN does not unlock Nitro. Client modification may be against Discord's Terms of Service — use at your own risk.
- **No auto-send:** selecting an emoji only inserts the masked markdown link. You always press Enter yourself.
- A handful of emojis in the upstream data set were deleted from Discord's CDN; those tiles show the fallback placeholder.
- The web vault and picker data come from the MIT-licensed [BibiClover/imageclipboard](https://github.com/BibiClover/imageclipboard); the app, picker UI and vault UI are original. **Dual-licensed under MIT OR Apache-2.0**, at your option — see [LICENSE](LICENSE), [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE); the bundled upstream emoji data remains MIT (see [NOTICE](NOTICE)).
