# Bug Fix Log

A running record of notable bugs and security fixes: symptoms, root cause, change, and how each was verified. New entries go at the top of **Fixed**. Commit hashes refer to `sgdev-official/discord-free-nitro-animated-emoji`.

## Fixed

### 9. Background copy never trimmed its working set while waiting, and `dfn stop` lagged

| | |
| --- | --- |
| **Affected** | DFN 0.2.0 |
| **Fixed in** | DFN 0.3.0 |
| **Symptoms** | A hidden background instance waiting for Discord kept ~4.8 MB working set; `dfn stop` could take up to the 1.5 s sleep before exiting. |
| **Root cause** | `SetProcessWorkingSetSize(-1, -1)` was only called after a successful injection, and `sleep_interruptible` checked only the Ctrl+C flag, not the named stop event. |
| **Fix** | Background mode now trims its working set after every loop iteration, and the interruptible sleep checks `win::stop_requested()` every 100 ms. |
| **Verification** | Hidden `--background --no-relaunch --port 1 --no-restore` instances measured **0.23–0.49 MB working set and 1.06–1.10 MB private commit** after trim; `dfn stop` ended each well within 1.2 s. |
| **Regression guard** | Treat the 0.50–1.50 MB target as a private-commit budget for the idle hidden watcher; attached sessions carrying the ~300 KB picker payload will use more while injecting. Never claim a hard working-set cap while attached. |

### 8. Two DFN copies, no `dfn` terminal command, no background start, plain console, missing exe icon

| | |
| --- | --- |
| **Affected** | DFN 0.1.x–0.2.0 (and legacy hook before) |
| **Fixed in** | DFN 0.3.0 |
| **Symptoms** | Launching DFN while another copy ran could produce two console windows and duplicate hooks; typing `dfn` in a terminal only worked if the folder was already on PATH; nothing started with Windows/Discord; the console had no DFN branding; the portable exe had no custom icon in Task Manager. |
| **Root cause** | No process-wide mutex, no PATH/Startup registration in the installer, a plain text banner, and no icon resource in the build. The MSVC release workflow had `rc.exe` but the local GNU toolchain did not, so a build-time `.rc` step would break local releases. |
| **Fix** | Added the `Local\DFN_SingleInstance_v1` mutex; `--background` hidden watcher plus Startup-folder shortcut (`--background --no-color`, minimized) installed by `install.ps1`; user PATH entry with `REG_EXPAND_SZ` preservation and `WM_SETTINGCHANGE`; `dfn stop` via `Local\DFN_Stop_v1`; ANSI truecolour DFN logo, first-run warning gate, `dfn developer mode` warning (diagnostics only, auto-send stays absent); `tools/make-icon.mjs` + `tools/embed-icon.ps1` to generate and embed `assets/dfn.ico` using Win32 resource APIs, so no `rc.exe`/`windres` is needed. Uninstall removes shortcuts, autostart and the PATH entry. |
| **Verification** | Second launch printed “DFN is already running (one process only)” and exited; `ExtractAssociatedIcon` returned the DFN 32×32 mark from the embedded `.rsrc`; foreground `developer mode` printed logo + red warning and toggled the marker; `install.ps1` parser check; live installer smoke test after release; CI icon smoke test. |
| **Regression guard** | Keep exactly one process: any new long-running mode must pass through the mutex. Never hide a console shared with the user's shell (`GetConsoleProcessList == 1` only). Developer mode must never add auto-send or synthetic Enter. Keep icon embedding in both CI workflows after every build. |

### 7. Auto-send could send messages without the user, and old “Free Nitro” naming

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.5 / picker 1.0.0–1.0.3 |
| **Fixed in** | DFN 0.2.0 / picker 1.0.4 |
| **Symptoms** | Picking an emoji with an empty composer dispatched a synthetic Enter and posted the message automatically. That is message automation the user did not ask for on each pick, and the “Free Nitro” branding overstated what the tool does. |
| **Root cause** | `pick()` called `sendComposer(editor)`, which synthesized `keydown`/`keypress`/`keyup` Enter events on Discord's Slate composer, gated by an `autoSend` preference that defaulted to on. |
| **Fix** | Removed the auto-send feature entirely from `hook/src/inject.js`: the `autoSend` state and preference, `sendComposer()`, the footer toggle and toolbar copy, and the delayed synthetic Enter. `pick()` now only inserts the masked markdown link and toasts “Inserted into your message — press Enter to send”. The user always presses Enter themselves. In the same release the hook was renamed from `free-nitro-hook` to `dfn`, package/binary to `dfn`, picker globals to `__dfn` / `__dfnDisabled` / `__dfnStore`, DOM IDs to `#dfn-root` / `#dfn-style` / `.dfn-trigger` / `[data-dfn-btn]`, and the product to **DFN — Discord Animated Emoji (Free)** across binaries, installer, site, workflows and docs. Legacy `__freeNitroEmojiHook` instances and old install folders/shortcuts are cleaned up. |
| **Verification** | JS syntax check on `hook/src/inject.js`; grep confirms no `sendComposer`, synthetic `Enter`, `autoSend`, or auto-send UI remains; Rust build + `--version`/`--help` smoke tests; installer syntax check; live site and release checks after deploy. |
| **Regression guard** | The picker must never dispatch keyboard events or call any send/submit action. Only user-generated Enter in Discord sends a message. Branding must stay “DFN — Discord Animated Emoji (Free)” and must not claim Nitro is unlocked. |

### 6. Raw emoji URL shown when a message already had typed text

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.3 / picker 1.0.0–1.0.2 |
| **Fixed in** | Hook 0.1.4 / picker 1.0.3 |
| **Symptoms** | Clicking an emoji while the composer already contained typed text appended the bare `https://cdn.discordapp.com/emojis/…` URL, which Discord displayed as a long raw link instead of hiding it. |
| **Root cause** | `pick()` pasted the plain CDN URL. Discord only unfurls a bare CDN URL when it is the entire message; beside other text it stays as visible link text. |
| **Fix** | `markdownLink(url)` now wraps every inserted URL in a masked markdown link, `[.](https://cdn.discordapp.com/emojis/<id>.<ext>)`, and `pick()` pastes that link. Draft text is preserved because insertion still happens at the end of the composer's current content. (At the time, Auto-send's check still matched because the markdown link contains the full URL; auto-send was later removed in 0.2.0.) |
| **Verification** | Static checks on `hook/src/inject.js` and a JS logic harness covering empty composer, composer with draft text, Auto-send on/off, and the copy fallback (raw URL is only used for clipboard copy). |
| **Regression guard** | Any composer insertion must use `markdownLink(url)`, never the bare CDN URL. When re-testing in Discord, type text first, click an emoji, and confirm the composer shows `[.](https://cdn.discordapp.com/…)` rather than the raw URL. |

### 5. Debugger port predictable (`9222`) and `--remote-allow-origins=*` enabled

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.2 |
| **Fixed in** | Hook 0.1.3 (commit `0da7cd3`) |
| **Issue** | Discord was relaunched with `--remote-debugging-port=9222 --remote-allow-origins=*`. Although Chromium binds remote debugging to loopback only, any local process could connect on a fixed, guessable port, and the wildcard origin flag removed WebSocket origin restrictions. The port also stayed open after the hook stopped. |
| **Root cause** | The launcher treated `9222` as a convenience default and added the wildcard origins flag copied from manual-launch instructions. There was no shutdown path for restoring Discord. |
| **Fix** | `relaunch_discord(0)` now passes `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1` with no wildcard origins flag. Chromium picks a random free loopback port, which the hook reads from `%APPDATA%\discord\DevToolsActivePort`. A `SetConsoleCtrlHandler` callback restarts Discord normally on Ctrl+C / console close (disable with `--no-restore`), and `--restore` does the same on demand. Port resolution now checks `9222` first only when something already listens there, otherwise uses the discovered port. |
| **Verification** | Live: after relaunch, the only Discord debugging listener was `127.0.0.1:57828`; nothing listened on `9222`; `DevToolsActivePort` showed `57828`; picker + button worked on the new port. Running `--restore` closed the debugging listener and left Discord running normally. |
| **Regression guard** | Never reintroduce `--remote-allow-origins=*`. Keep `--remote-debugging-address=127.0.0.1`. If changing startup, verify `Get-NetTCPConnection -State Listen` shows only `127.0.0.1` for Discord and that no fixed port is required. |

### 4. Auto-send could claim "Sent" when the message was not sent

| | |
| --- | --- |
| **Affected** | Hook 0.1.2 / picker 1.0.1 |
| **Fixed in** | Hook 0.1.2 / picker 1.0.2 (auto-send was later removed entirely in 0.2.0) |
| **Symptoms** | Synthetic Enter could fire before Discord's Slate editor finished handling the paste. The toast still said “Sent to chat ✨” even when the link remained in the composer. |
| **Root cause** | Enter was dispatched immediately after the paste event; Slate updates its value asynchronously. If the value was still empty at keydown, Enter was ignored. The success toast was optimistic rather than verified. |
| **Fix** | `pick()` waited 70 ms after the paste before dispatching Enter, then 400 ms later re-checked the composer and corrected the toast if the link was still there. (Superseded: 0.2.0 removed auto-send and synthetic Enter completely.) |
| **Verification** | Live empty-composer click at the time: message count increased, composer cleared, posted message contained the CDN link. |
| **Regression guard** | Auto-send must stay removed. If any future change reintroduces message submission, it must verify the actual send result and never claim success optimistically. |

### 3. Filter chips overlapped the pack dropdown

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.1 / picker 1.0.0 |
| **Fixed in** | Hook 0.1.2 / picker 1.0.1 (commit `326819e`) |
| **Symptoms** | In the picker, `All packs` select rendered on top of the `Animated / All / Favourites / Recent` chips. |
| **Root cause** | `.filters` was a single-row flex container; the chip row and the pack `<select>` competed for the same 392 px width. |
| **Fix** | `.filters` is now `flex-direction: column`; `.chips` takes a full-width single row with `flex-wrap: nowrap`, and `.pack-select` is a full-width row underneath. The footer was restructured to `count · hint`, with the hint allowed to truncate via ellipsis (the Auto-send switch was removed in 0.2.0). |
| **Verification** | Screenshot of the reopen picker (`v2-picker-layout.png`) showed chips on row 1, “All packs” select on row 2, and a single-line footer. |
| **Regression guard** | Check picker at 392 px width and in narrow centered mode (<620 px or <460 px tall); no element in `.controls` should overlap. |

### 2. Picked link vanished on the next keystroke, and Enter did nothing

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.1 / picker 1.0.0–1.0.1 |
| **Fixed in** | Hook 0.1.2 / picker 1.0.1 (commit `326819e`) |
| **Symptoms** | The link appeared in the message box but typing more text replaced it; pressing Enter did not send; after a reload it was gone. |
| **Root cause** | Insertion used `document.execCommand('insertText')`. In Discord's Slate-based composer that mutates the DOM without updating Slate's internal editor state. Slate then re-rendered from its stale (empty) state, wiping the text, and its Enter handler saw an empty message. |
| **Fix** | `insertIntoComposer()` now focuses the composer, collapses the selection to the end, and dispatches a synthetic `ClipboardEvent('paste')` with a `DataTransfer` containing `text/plain`. Slate's own paste handler processes it and updates state exactly as for a real paste. `execCommand` remains only as a fallback. |
| **Verification** | Synthetic paste on the live composer was accepted (`defaultPrevented: true`), the DOM showed the link, a subsequent real Enter sent the message, and the composer cleared. |
| **Regression guard** | If editing insertion, verify: (a) pasted link is still in the composer after pressing a normal key, (b) the user's own Enter sends it, (c) the link survives draft text via the “draft + click” flow. |

### 1. Clicking an emoji put the link in the channel search bar instead of chat

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.1 / picker 1.0.0 |
| **Fixed in** | Hook 0.1.2 / picker 1.0.1 (commit `326819e`) |
| **Symptoms** | Clicking a tile appeared to do nothing to the message box. Earlier test text ended up in the header's “Search …” field. Enter did not send a message. |
| **Root cause** | `findEditor()` returned the first visible Slate editor (`[data-slate-editor="true"]`). Discord's renderer has at least two: the channel-search box in the header (`role="combobox"`, `aria-label="Search …"`, no `<form>` ancestor) and the message composer (`role="textbox"`, `aria-label="Message …"`, inside the message `<form>`). The header search box appears first in document order. |
| **Fix** | `findEditor()` now only accepts a visible Slate editor inside a `<form>` whose `aria-label` starts with `Message` or whose `role` is `textbox`; other editors are skipped. The old non-form fallback was tightened to only `[role="textbox"]` editors. |
| **Verification** | Live CDP inspection: the chosen editor had label `Message @Hemant_playzZ`, `role=textbox`, `inForm=true`; the header search editor had `role=combobox`, `inForm=false`. Clicking a tile inserted only into the composer; the channel search field remained clean. |
| **Regression guard** | Assert that the selected editor is inside `closest('form')` and its label is not `Search …`. |

## Earlier fixes (before this log existed)

- **Relaunch swallowed by Discord's single-instance lock** — a second launch of an already-running Discord keeps the old process and ignores the debug flag. Relaunch now kills all processes of that channel before spawning the debug-enabled instance, then waits for the port / window.
- **`--remove` undone by a running instance** — a live observer would recreate the button after removal. `remove_button()` sets `window.__dfnDisabled = true` (legacy flag `window.__freeNitroHookDisabled` is also checked/cleared); any running injector checks the flag in `ensureButton()` and stops. A fresh DFN launch clears the flag.
- **Duplicate buttons after UI re-renders** — React rebuilds the toolbar DOM. The injector reuses an existing `[data-dfn-btn]` slot (legacy `data-ic-hook-btn` was replaced) and removes stray copies from other rows before appending.
- **Favourites / recent state lost or storage errors** — Discord's renderer exposes no `localStorage` / `sessionStorage`. State lives in `window.__dfnStore` (formerly `__freeNitroEmojiHookStore`), with `try/catch` around reads so a missing/corrupt store cannot break the picker.
- **Picker input stealing focus / closing when clicking a blank area** — panel `mousedown` no longer prevents default for inputs, selects, and the scrolling grid; outside-click detection uses `composedPath()` so clicks inside the shadow root do not count as outside.

## Not bugs (expected behaviour)

- **The link is inserted as plain message text containing a masked markdown link to a CDN URL.** It is not a real Nitro emoji and does not grant Nitro.
- **Nothing is ever sent by DFN.** A click only inserts the masked link into the composer; the user always presses Enter in Discord themselves.
- **Draft text is preserved.** If the composer already contains text, the masked link is appended at the end.
- **No chat box open → link is copied instead.** Viewing a channel list, settings, or a view without a composer cannot insert text, so the picker falls back to the clipboard.
- **Emoji state resets on Discord reload.** Favourites and recents live in the page because the renderer exposes no persistent storage.
- **Deleted upstream emojis show 🖼.** Those tiles are in the upstream data set but have been removed from Discord's CDN.
- **First run restarts Discord and can lose unsent draft text.** Discord only honours launch flags on first start; send drafts first.
- **Windows SmartScreen warning for the portable exe.** The binary is unsigned; this is expected for an open-source single-file tool.

## Reporting and fixing a bug

1. **Reproduce** with a minimal sequence and note the exact DFN version (`dfn --version`), picker version (`window.__dfn.version` in the Discord renderer), and Discord version/channel.
2. **Gather evidence** without exposing private data: screenshots of the picker/chat with unrelated content obscured; console/CDP errors if you built from source; never attach tokens or full account data.
3. **Identify the layer:** Rust launch/attach (no console `[dfn] ready`, port missing, reconnect loop) vs injector (button missing, picker UI, composer insert). Most Discord-version breakage lives in `findToolbar()` or `findEditor()`.
4. **Fix and verify** the exact user flow (empty box, draft in box, shift-click copy, no-composer fallback) plus at least one reload of Discord.
5. **Add an entry above** with affected/fixed versions, symptom, root cause, fix, verification, and a regression guard. Bump the picker `VERSION` in `hook/src/inject.js` when injector behaviour changes so a running Discord replaces the old instance, and bump `version` in `hook/Cargo.toml` for releases.
