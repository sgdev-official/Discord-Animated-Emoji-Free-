# Free Nitro Emoji — Discord button hook + ImageClipboard Vault

A tiny **Rust hook for the Discord desktop app** that puts a happy-face button at the end of the message composer toolbar, right beside the **GIF / Sticker / Emoji / Apps** buttons. Click it and a glassy emoji picker opens with **8,241 emojis (1,979 animated)** from 33 packs. Picking one drops the emoji's direct image link into your message, so anyone can send animated / server emojis **without Nitro**.

The repo also ships the full **ImageClipboard Vault** web app (the original imageclipboard.com experience rebuilt with a new UI) in [`web/`](web/) — live at **https://imageclipboard-vault.surge.sh**.

```
discord-free-nitro-anemated-emoji/
├─ hook/                   Rust hook (Windows x64 binary, ~0.8 MB)
│  ├─ src/main.rs          CDP client, Discord launcher, injector
│  ├─ src/inject.js        toolbar button + picker overlay (runs inside Discord)
│  ├─ assets/emoji-data.json   compact index generated from the web data
│  ├─ scripts/build-data.js    regenerates emoji-data.json
│  ├─ dist/free-nitro-hook.exe prebuilt release binary
│  └─ Cargo.toml / Cargo.lock
├─ web/                    ImageClipboard Vault static site
├─ .github/workflows/build.yml   CI: builds the hook on Windows and uploads the exe
├─ LICENSE                 MIT (+ upstream data attribution)
└─ README.md
```

## Quick start (Windows)

1. Download **`hook/dist/free-nitro-hook.exe`** (or grab the artifact from the latest GitHub Actions run).
2. Double-click it (or run `free-nitro-hook.exe` in a terminal).
   - If Discord isn't running with the debug port, the hook restarts it with `--remote-debugging-port=9222` automatically (it can't reuse an already-open Discord, because Discord only honours launch flags on first start). Unsent text in the composer may be lost, so send it first.
   - If Discord is already listening, it just attaches.
3. Look at the bottom-right of the message box: a **happy-face button** sits after the Apps button.
4. Click it, pick an emoji — the link lands in your message. Press **Enter** to send it.

Keep the hook window open: it re-injects the button every time Discord reloads its UI. Closing the hook does **not** remove the button; it keeps working until Discord next reloads. To pull it out immediately, run `free-nitro-hook --remove` (works even while another hook window is still open — that instance backs off until you start a fresh hook).

### CLI options

| Flag | Meaning |
| --- | --- |
| `--port <PORT>` | Discord remote-debugging port (default `9222`) |
| `--relaunch` | Restart Discord with debugging enabled if it isn't listening (default) |
| `--no-relaunch` | Never touch Discord; only attach when the port is already open |
| `--remove` | Remove the button and picker from the running Discord and exit |
| `-V` / `--version` | Print version |
| `-h` / `--help` | Print help |

Manual launch (any OS): start Discord with `--remote-debugging-port=9222 --remote-allow-origins=*`, then run `free-nitro-hook --no-relaunch`. Automatic relaunch is implemented for the Windows desktop client only.

## The picker

- **✦ Animated** (default) — every `.gif` emoji across all packs (1,979).
- **All** — everything (8,241). **★ Favourites** and **Recent** live in the picker's in-page store for the current Discord session (Discord's renderer does not expose `localStorage`).
- **Pack dropdown** — pick one of the 33 packs; **search** matches pack names and emoji IDs; the list is paged while you scroll so even "All" stays snappy.
- **Click** a tile → its direct link is inserted at the end of the message box via Slate-aware `execCommand('insertText')` (the composer keeps working normally). **Shift-click** or **right-click** copies the link instead. Hover a tile and hit the **star** to favourite it.
- No chat box open? The link goes to your clipboard with a hint instead.
- **Esc** or clicking outside closes the panel; **Vault ↗** opens the full web vault in your browser.
- Animated tiles get a tiny gradient dot; broken/deleted emojis fall back to a 🖼 placeholder. The picker lives in a shadow root so Discord's CSS and ours never clash.

## How it works

```
free-nitro-hook.exe
   ├─ GET 127.0.0.1:9222/json/list          find the Discord app window
   ├─ WebSocket → DevTools protocol
   │    Page.addScriptToEvaluateOnNewDocument(injector)   re-added after reloads
   │    Runtime.evaluate(injector)                        install now
   └─ stays attached, reconnect loop if Discord goes away
injector (inside Discord's renderer)
   ├─ MutationObserver watches for the visible "Add Emoji" toolbar button
   ├─ appends one native-looking slot + happy-face button to that row (re-added after React re-renders)
   └─ the picker is fully self-contained (data embedded), so it even works if the hook is closed
```

- No Discord files are patched, no token is read, and **the hook never sends messages** — it only inserts text into the composer like a clipboard paste. You press Enter.
- The "free Nitro" trick is the same as ImageClipboard: a Discord CDN emoji URL pasted into chat unfurls as the emoji image; animated `.gif` URLs animate for everyone.
- Emoji index is embedded in the binary at compile time (`include_str!`) — the hook makes **no network requests**.

## Build from source

Requires Rust (stable). On Windows with Visual Studio Build Tools the default MSVC toolchain works. Without MSVC, use the GNU toolchain (includes everything except `dlltool`, which is not needed):

```powershell
cd hook
cargo +stable-x86_64-pc-windows-gnu build --release      # or: cargo build --release
.\target\release\free-nitro-hook.exe --version
```

Regenerate the data index after editing `web/packs` or `web/data/default.js`:

```bash
node hook/scripts/build-data.js      # writes hook/assets/emoji-data.json
```

CI (`.github/workflows/build.yml`) builds the exe on `windows-latest` and uploads it as the `free-nitro-hook-windows-x64` artifact.

Tested against Discord desktop **1.0.9275** (Dec 2026), Windows 11, 1366×738 window. Discord's class names change from time to time; the hook anchors on the stable `aria-label="Add Emoji"` button, and if Discord ever changes that, `findToolbar()` in `hook/src/inject.js` is the one function to update.

## ImageClipboard Vault (`web/`)

The full web app: paste image URLs, Discord emoji codes or `!text …`, click any tile to copy, favourites, delete mode, search, 33-pack library, JSON import/export, dedupe, reset — all in `localStorage` under the original `copyData` / `favData` keys. Zero build step, zero dependencies.

```bash
cd web
npx serve .            # or any static server
npx surge . imageclipboard-vault.surge.sh
```

See [`web/README.md`](web/README.md) for the full feature list.

## Notes & limitations

- Uses Discord's remote-debugging port; anyone with local access to that port can control the client, so close Discord or stop the hook when you don't need it. On Windows, local Chrome/Edge processes can also connect to an open debugging port, so use this on a machine you trust.
- Not affiliated with or endorsed by Discord. Client modification may be against Discord's Terms of Service — use at your own risk.
- A handful of emojis in the upstream data set were deleted from Discord's CDN; those tiles show the fallback placeholder.
- The web vault and picker data come from the MIT-licensed [BibiClover/imageclipboard](https://github.com/BibiClover/imageclipboard); the hook, picker UI and vault UI are original. MIT — see [LICENSE](LICENSE).
