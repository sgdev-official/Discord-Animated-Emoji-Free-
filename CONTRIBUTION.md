# Contributing

Thanks for considering a contribution! This project is deliberately small: a single Rust file, a single injected JavaScript file, and plain static web assets. Bug reports, Discord-DOM fixes, documentation, and accessibility improvements are all useful.

By contributing you agree that your work is dual-licensed under the project's [MIT](LICENSE-MIT) OR [Apache-2.0](LICENSE-APACHE) license, at the recipient's option, without additional terms (the upstream emoji data keeps its own MIT attribution; see `NOTICE` and `LICENSE`).

## Ground rules (read first)

- **Use only accounts and machines you own.** Never test against other people's accounts or send test messages to busy channels. Use a private DM or a channel you control.
- **No automation of sending.** DFN only inserts a masked markdown link into the composer; the user always presses Enter themselves. Do not add auto-send, synthetic Enter/keyboard submission, mass-send, loops, scraping, or unsolicited messages.
- **No token handling, no self-bots, no credential collection.** Do not add code that reads Discord tokens, passwords, cookies, or message history, or that exfiltrates anything. The only network traffic DFN may generate is talking to Discord's loopback DevTools endpoint. Keep it that way.
- **Keep the debug endpoint loopback-only.** Do not reintroduce `--remote-allow-origins=*`, a fixed public port, or any binding other than `127.0.0.1`. DFN must keep trying to restore Discord (and close the port) when stopped.
- **Do not patch Discord's installation files.** DFN works at runtime through the Chromium remote-debugging protocol only.
- **Be honest in docs.** Do not claim WCAG conformance, "undetectable", "ban-proof", or that Nitro is unlocked. See [ACCESSIBILITY](ACCESSIBILITY.md) and the risk notes in [README](README.md).
- **Respect the Code of Conduct below.**

## Ways to contribute

1. **Bug reports** — include the DFN version (`dfn --version`), picker version (`window.__dfn.version`), Discord version/channel (stable/PTB/Canary), Windows version, and exact steps. Screenshots help; obscure unrelated chats. Never include tokens, email addresses, or full profile data.
2. **Discord DOM updates** — when Discord changes a label or layout, the fix is usually in `findToolbar()`, `findEditor()`, or the CSS/markup constants at the top of `hook/src/inject.js`.
3. **Accessibility** — work through items in the [ACCESSIBILITY roadmap](ACCESSIBILITY.md), or add tests/notes from your screen reader and zoom setup.
4. **Documentation** — clarify [ARCHITECTURE](ARCH.md), [BUG-FIX](BUG-FIX.md), the web vault docs, or translations of docs.
5. **Emoji data** — fixes to packs under `web/packs/` or the data generator.

## Development setup

**Requirements**

- Windows 10/11 x64 for the full DFN workflow (Discord desktop and automatic relaunch/restore are Windows-specific; the Rust crate builds on other platforms for `--no-relaunch` use).
- [Rust](https://rustup.rs/) stable. MSVC toolchain works if Visual Studio Build Tools are installed; without MSVC use GNU:
  ```powershell
  cd hook
  cargo +stable-x86_64-pc-windows-gnu build --release
  ```
- Discord desktop installed under `%LOCALAPPDATA%\Discord\app-*`.
- Node.js 18+ only if you regenerate emoji data or run the optional local UI checks.

**Build and run locally**

```powershell
cd hook
cargo build --release
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\embed-icon.ps1 -Exe .\target\release\dfn.exe -Ico .\assets\dfn.ico
.\target\release\dfn.exe --version
.\target\release\dfn.exe --help
# then double-click or run:
.\target\release\dfn.exe
```

For a normal development run DFN will restart Discord on a random loopback debug port, inject the button, and restore Discord normally when you press Ctrl+C in its console. Unsent composer drafts may be lost when it restarts Discord, so send drafts first.

Useful flags while iterating:

| Flag | Why |
| --- | --- |
| `--no-relaunch` | Only attach; you start Discord with debugging yourself. |
| `--remove` | Remove the button/picker from the running Discord without stopping the dev loop. |
| `--restore` | Close the debug port and restart Discord normally when you're done. |
| `--no-restore` | Leave Discord running with debugging when DFN exits (remember to `--restore` afterwards). |
| `--port <PORT>` | Pin a port for manual DevTools testing. Avoid `9222` unless you started Discord yourself. |

**Validate the injector syntax before injecting**

`inject.js` is not a standalone Node module because of the `__IC_EMOJI_DATA__` token. To syntax-check it:

```powershell
cd hook
node -e "const fs=require('fs');let s=fs.readFileSync('src/inject.js','utf8');s=s.replace('__IC_EMOJI_DATA__',fs.readFileSync('assets/emoji-data.json','utf8'));fs.writeFileSync(process.env.TEMP+'/inject-check.js',s)"
node --check "$env:TEMP\inject-check.js"
```

For live checks, connect a local Puppeteer/Playwright script to the loopback debug port (read the port from `%APPDATA%\discord\DevToolsActivePort`) and evaluate DOM state. Do not commit throwaway test scripts into the repo.

**Regenerate emoji data** after editing `web/packs/` or `web/data/default.js`:

```bash
node hook/scripts/build-data.js
```

Then rebuild DFN (the data is embedded at compile time). Commit the regenerated `hook/assets/emoji-data.json` and the updated exe if you are preparing a release.

## Coding guidelines

### Rust (`hook/src/main.rs`)

- Keep it single-file, single-threaded, and dependency-light (`serde_json`, `tungstenite`, `std`). Propose a new crate only if there is a strong reason.
- Never log tokens, chat contents, or the DevTools websocket URL contents. Console messages should stay short and user-facing.
- Keep security properties: loopback-only, random port by default, no wildcard origins, `--restore` on exit unless `--no-restore`, and a clear `--help` security section.
- Non-Windows code paths must still compile (`cargo check`).
- Run `cargo build --release --locked` (CI uses `--locked`); if dependencies change, commit the updated `Cargo.lock`.

### Injected JavaScript (`hook/src/inject.js`)

- The file is an ES5-style IIFE (uses `var` and `function`) injected as a single string; no imports, no build step, no external network requests. Keep it self-contained and compatible with Discord's renderer (which has no `localStorage`).
- Everything user-facing lives in a shadow root (`#dfn-root`); never style Discord's own elements beyond the small light-DOM block for the toolbar slot.
- **Never dispatch keyboard events or submit the composer.** Picking an emoji only inserts the masked markdown link; the user always presses Enter themselves. Do not reintroduce auto-send, synthetic Enter, or any send/submit function.
- Keep `VERSION` in `inject.js` in sync with behaviour changes: when a new version is injected into a page that already has an older instance, the old instance is torn down and replaced. Update it whenever you change the injector's behaviour, not just for releases.
- **Composer interactions are timing- and state-sensitive.** Read the comments around `findEditor()`, `insertIntoComposer()`, and `pick()`, and test all of these in a live client:
  - empty composer → masked markdown link is inserted at the end; **nothing is sent**;
  - draft present → masked markdown link is appended after the draft; **nothing is sent**;
  - user presses Enter in Discord → the message sends normally;
  - Shift-click / right-click → masked markdown link copied to clipboard, no message change;
  - no chat box open → clipboard fallback with toast;
  - the channel search box (header) never receives the link.
- Use the existing `esc()` helper for any data interpolated into `innerHTML`; prefer `textContent`/DOM APIs for dynamic strings. Never inject unsanitized data.
- Mind the UI contract: picker width 392 px, height 540 px, centered fallback under 620×460 viewport. The filter row is `flex-direction: column` (chips row on top, full-width pack select below); do not put them back on one line.
- Accessibility is tracked in [ACCESSIBILITY](ACCESSIBILITY.md). If you change roles, focus order, keyboard handling, or accessible names, update that document and its checklist.
- When fixing a bug, add an entry to [BUG-FIX](BUG-FIX.md) (symptoms, root cause, affected/fixed versions, verification, regression guard) and bump `VERSION`.

### Web vault (`web/`)

- Plain HTML/CSS/JS with zero build step and zero dependencies. Keep it that way.
- Preserve the `localStorage` keys `copyData` and `favData` for backwards compatibility with existing users.
- The master copy of the deployed site lives in `web/`; the live deployment at `https://imageclipboard-vault.surge.sh` is published manually with Surge from a copy of `web/`.

### Commits and pull requests

- Small, focused commits/PRs with a clear subject. Example history style: `hook: insert masked markdown link into composer, fix picker filter layout`.
- Describe **what changed and how you tested it**. Include the flows you exercised and the Discord/DFN versions.
- Do not commit: `hook/target/`, local test scripts, screenshots with private chat content, credentials, or anything under `ui-test/`.
- If your change affects the binary, commit the rebuilt `hook/dist/dfn.exe` (CI builds its own artifact too, but releases and direct downloads use the built exe).
- Keep README and the other docs consistent with behaviour.

## Versioning and releases

DFN uses `0.y.z` versions while pre-1.0, with a separate picker version in `inject.js`.

To cut a release (maintainers):

1. Bump `version` in `hook/Cargo.toml` (and `Cargo.lock` updates on the next build) and `VERSION` in `hook/src/inject.js` if the injector changed.
2. Update [BUG-FIX](BUG-FIX.md) and, if relevant, [ARCHITECTURE](ARCH.md), [ACCESSIBILITY](ACCESSIBILITY.md), README, and `.github/release-notes.md`.
3. Build release, smoke test, and copy the binary to `hook/dist/dfn.exe`:
   ```powershell
   cd hook
   cargo build --release --locked
   powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\embed-icon.ps1 -Exe .\target\release\dfn.exe -Ico .\assets\dfn.ico
   .\target\release\dfn.exe --version
   .\target\release\dfn.exe --help | Select-Object -First 6
   Copy-Item target\release\dfn.exe dist\dfn.exe -Force
   ```
4. Commit everything and push `main`. Wait for the **build** workflow to pass.
5. Tag and push a tag that matches the Cargo version, e.g. `v0.3.0`:
   ```powershell
   git tag -a v0.3.0 -m "DFN 0.3.0 — Discord Animated Emoji (Free)"
   git push origin v0.3.0
   ```
6. The **release** workflow (`.github/workflows/release.yml`) checks that the tag matches `Cargo.toml`, builds on `windows-latest`, smoke-tests the exe, and publishes a GitHub Release with:
   - `dfn-windows-x64.exe` — portable, single-file exe (no installer),
   - `SHA256SUMS.txt` — checksum.
7. Verify the release page, download the asset, check the SHA-256, and run `--version` on a clean machine if possible.

Do not reuse a tag: bump the version and create a new tag instead. The release workflow reruns for an existing tag upload assets with `--clobber` if the release already exists.

## Site and installer deployment

`site/` is the static landing page plus `install.ps1` served at **https://dfn.sgdev.is-a.bot** and published to Surge by `.github/workflows/deploy-site.yml` on every push to `main` that touches `site/` (or by manual `workflow_dispatch`).

- The Surge token is stored only as the repository secret **`SURGE_TOKEN`** (`Settings → Secrets and variables → Actions`). Never commit it, print it, or pass it to pull requests from forks. A domain-scoped token (`surge tokens add --domain dfn.sgdev.is-a.bot -m "github actions"`) limits the blast radius; revoke and re-mint it with `surge tokens rem` if it leaks.
- DNS for `dfn.sgdev.is-a.bot` lives at the registrar/nameserver (Hurricane Electric for `sgdev.is-a.bot`), not in this repo. Add: `CNAME dfn → geo.surge.world`. `site/CNAME` records the domain for tooling and is checked by the workflow.
- If the live check warns that the domain is unreachable, publish still succeeded on Surge; fix DNS and re-run the workflow.
- To test the installer without launching Discord: `powershell -File site/install.ps1 -InstallDir <temp-dir> -NoShortcuts -NoLaunch`, then `-Uninstall -NoRestore` on the same directory.

## Testing checklist for pull requests

- [ ] `cargo build --release --locked` succeeds (and `cargo check` on a non-Windows target if you touched `#[cfg]` code).
- [ ] `dfn --version` and `--help` print sensibly.
- [ ] Injector syntax check passes (`node --check` after substituting the data token).
- [ ] DFN installs the button, picker opens, and **all composer flows** listed above pass in a live Discord client.
- [ ] `Escape`, outside click, close button, and toolbar toggle behave; reload still re-adds the button.
- [ ] `--remove` removes the button even while another DFN loop is running; `--restore` closes the debug port.
- [ ] Only `127.0.0.1` is listening for debugging; no `--remote-allow-origins=*` anywhere.
- [ ] Keyboard pass: Tab order, Enter/Space activation, visible focus ring, no overlap at 392 px and centered narrow mode.
- [ ] Docs updated if behaviour, flags, security, or accessibility changed.

## Code of Conduct

This project follows the [Contributor Covenant, version 2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct/). In short: be respectful, assume good faith, give constructive feedback, and do not harass or discriminate. Report unacceptable behaviour privately to the maintainer via the contact on the GitHub profile (`sgdev-official`). Maintainers may edit or remove contributions and ban participants who violate these expectations.

## Questions

Open a GitHub issue with the **question** label, or start a discussion if enabled. For security problems, avoid posting exploit details publicly; describe the impact and a safe reproduction privately to the maintainer first.

Thanks for helping make this a little nicer and safer for everyone.
