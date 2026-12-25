# Bug Fix Log

A running record of notable bugs and security fixes: symptoms, root cause, change, and how each was verified. New entries go at the top of **Fixed**. Commit hashes refer to `sgdev-official/discord-free-nitro-anemated-emoji`.

## Fixed

### 6. Raw emoji URL shown when a message already had typed text

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.3 / picker 1.0.0–1.0.2 |
| **Fixed in** | Hook 0.1.4 / picker 1.0.3 |
| **Symptoms** | Clicking an emoji while the composer already contained typed text appended the bare `https://cdn.discordapp.com/emojis/…` URL, which Discord displayed as a long raw link instead of hiding it. |
| **Root cause** | `pick()` pasted the plain CDN URL. Discord only unfurls a bare CDN URL when it is the entire message; beside other text it stays as visible link text. |
| **Fix** | `markdownLink(url)` now wraps every inserted URL in a masked markdown link, `[.](https://cdn.discordapp.com/emojis/<id>.<ext>)`, and `pick()` pastes that link. Draft text is preserved because insertion still happens at the end of the composer's current content. Auto-send's existing check (`plainText(cur).indexOf(url)`) still matches because the markdown link contains the full URL. |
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
| **Fixed in** | Hook 0.1.2 / picker 1.0.2 |
| **Symptoms** | Synthetic Enter could fire before Discord's Slate editor finished handling the paste. The toast still said “Sent to chat ✨” even when the link remained in the composer. |
| **Root cause** | Enter was dispatched immediately after the paste event; Slate updates its value asynchronously. If the value was still empty at keydown, Enter was ignored. The success toast was optimistic rather than verified. |
| **Fix** | `pick()` now waits 70 ms after the paste before dispatching Enter, then 400 ms later re-checks the composer. If the link is still there it replaces the toast with “Inserted into your message — press Enter to send”. Enter is also re-dispatched on a fresh `findEditor()` result so it targets the live editor. |
| **Verification** | Live empty-composer click: message count increased, composer cleared, toast “Sent to chat ✨”, posted message contained the CDN link. |
| **Regression guard** | After any timing change, test with an empty composer and confirm both the message appearing in chat and the composer clearing, not just the toast. |

### 3. Filter chips overlapped the pack dropdown

| | |
| --- | --- |
| **Affected** | Hook 0.1.0–0.1.1 / picker 1.0.0 |
| **Fixed in** | Hook 0.1.2 / picker 1.0.1 (commit `326819e`) |
| **Symptoms** | In the picker, `All packs` select rendered on top of the `Animated / All / Favourites / Recent` chips. |
| **Root cause** | `.filters` was a single-row flex container; the chip row and the pack `<select>` competed for the same 392 px width. |
| **Fix** | `.filters` is now `flex-direction: column`; `.chips` takes a full-width single row with `flex-wrap: nowrap`, and `.pack-select` is a full-width row underneath. The footer was restructured to `count · Auto-send switch · hint`, with the hint allowed to truncate via ellipsis. |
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
| **Verification** | Synthetic paste + synthetic Enter on the live composer was accepted (`defaultPrevented: true`), the DOM showed the URL, a subsequent synthetic Enter sent the message (count 32 → 33, last message was the URL), and the composer cleared. |
| **Regression guard** | If editing insertion, verify: (a) pasted URL is still in the composer after pressing a normal key, (b) Enter sends it, (c) the URL survives draft text via “draft + click” flow. |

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
- **`--remove` undone by a running hook** — a live hook's observer would recreate the button after removal. `remove_button()` sets `window.__freeNitroHookDisabled = true`; any running injector checks the flag in `ensureButton()` and stops. A fresh hook launch clears the flag.
- **Duplicate buttons after UI re-renders** — React rebuilds the toolbar DOM. The injector reuses an existing `[data-ic-hook-btn]` slot and removes stray copies from other rows before appending.
- **Favourites / Auto-send state lost or storage errors** — Discord's renderer exposes no `localStorage` / `sessionStorage`. State was moved to `window.__freeNitroEmojiHookStore`, with `try/catch` around reads so a missing/corrupt store cannot break the picker.
- **Picker input stealing focus / closing when clicking a blank area** — panel `mousedown` no longer prevents default for inputs, selects, and the scrolling grid; outside-click detection uses `composedPath()` so clicks inside the shadow root do not count as outside.

## Not bugs (expected behaviour)

- **The link is sent as a text message containing a masked markdown link to a CDN URL.** It is not a real Nitro emoji and does not grant Nitro.
- **Draft present → nothing auto-sends.** If the composer already contains text, clicking a tile only appends the link so a half-written message is never posted unexpectedly.
- **No chat box open → link is copied instead.** Viewing a channel list, settings, or a view without a composer cannot insert text, so the picker falls back to the clipboard.
- **Emoji state resets on Discord reload.** Favourites, recents, and the Auto-send toggle live in the page because the renderer exposes no persistent storage.
- **Deleted upstream emojis show 🖼.** Those tiles are in the upstream data set but have been removed from Discord's CDN.
- **First run restarts Discord and can lose unsent draft text.** Discord only honours launch flags on first start; send drafts first.
- **Windows SmartScreen warning for the portable exe.** The binary is unsigned; this is expected for an open-source single-file tool.

## Reporting and fixing a bug

1. **Reproduce** with a minimal sequence and note the exact hook version (`free-nitro-hook --version`), picker version (`window.__freeNitroEmojiHook.version` in the Discord renderer), Discord version, and whether it happens with Auto-send on or off.
2. **Gather evidence** without exposing private data: screenshots of the picker/chat with unrelated content obscured; console/CDP errors if you built from source; never attach tokens or full account data.
3. **Identify the layer:** Rust launch/attach (no console `[hook] ready`, port missing, reconnect loop) vs injector (button missing, picker UI, paste/send). Most Discord-version breakage lives in `findToolbar()` or `findEditor()`.
4. **Fix and verify** the exact user flow (empty box, draft in box, Auto-send off, copy fallback) plus at least one reload of Discord.
5. **Add an entry above** with affected/fixed versions, symptom, root cause, fix, verification, and a regression guard. Bump the picker `VERSION` in `hook/src/inject.js` when injector behaviour changes so a running Discord replaces the old instance, and bump `version` in `hook/Cargo.toml` for releases.
