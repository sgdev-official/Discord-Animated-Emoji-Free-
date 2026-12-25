## DFN — Discord Animated Emoji (Free)

DFN adds a happy-face emoji picker to the Discord desktop message box. Pick an emoji and it inserts a masked markdown link, `[.](https://cdn.discordapp.com/…)`, into your message. **You press Enter yourself** — DFN never sends messages automatically.

### Download

| File | What it is |
| --- | --- |
| `dfn-windows-x64.exe` | Portable Windows 10/11 x64 executable built by CI from the tagged source (same source and version as `hook/dist/dfn.exe` on `main`; CI uses the MSVC toolchain while the committed copy is built with GNU, so byte hashes may differ) |
| `SHA256SUMS.txt` | SHA-256 checksum for the exe |
| License | Dual-licensed under MIT OR Apache-2.0 — see `LICENSE`, `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE` in the repository (bundled upstream emoji data remains MIT) |

Verify the download before running (PowerShell):

```powershell
Get-FileHash .\dfn-windows-x64.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

### How to run

1. Save `dfn-windows-x64.exe` to a folder you can write to (for example `Documents\DFN\`).
2. Finish any unsent Discord draft — first launch restarts Discord.
3. Double-click the exe (or run it from a terminal).
   - Windows SmartScreen may warn about an unsigned app; choose **More info → Run anyway**.
   - DFN relaunches Discord with remote debugging on a **random loopback-only port** (`127.0.0.1`, never exposed to your LAN) and adds a happy-face button next to the GIF / Sticker / Emoji / Apps buttons in the message box.
4. Keep the console window open while you use the button (minimise it; don't close it). Open the picker and click an emoji:
   - the masked markdown link is inserted at the end of whatever is already in the message box;
   - nothing is sent — press **Enter** in Discord when you are ready;
   - **Shift-click** or **right-click** copies the markdown link instead.
5. When you're done, press **Ctrl+C** in the console window (or close it). DFN restarts Discord normally, which removes the button and closes the debugging port.

If the DFN window was killed without Ctrl+C, run `dfn-windows-x64.exe --restore` to close the port. `--remove` pulls the button out of the running Discord; `--help` lists all flags.

### Links

- [README / full usage](https://github.com/sgdev-official/discord-free-nitro-animated-emoji#readme)
- [Architecture](https://github.com/sgdev-official/discord-free-nitro-animated-emoji/blob/main/ARCH.md)
- [Bug fix log](https://github.com/sgdev-official/discord-free-nitro-animated-emoji/blob/main/BUG-FIX.md)
- [Accessibility](https://github.com/sgdev-official/discord-free-nitro-animated-emoji/blob/main/ACCESSIBILITY.md)
- [Contributing](https://github.com/sgdev-official/discord-free-nitro-animated-emoji/blob/main/CONTRIBUTION.md)

### Notes and honest risks

- DFN does not unlock Nitro and does not modify Discord's installed files. It is a normal message containing a masked markdown link to a Discord CDN emoji URL.
- Client modification may be against Discord's Terms of Service. DFN does not automate sending, does not read tokens or messages, and makes no network requests itself — use it at your own pace and don't spam.
- While DFN runs, a debugging port is open on loopback. Other devices on your Wi-Fi cannot reach it, but programs on this PC could. Stop DFN when you're done.
- The exe is unsigned (no code-signing certificate), which is why SmartScreen may warn.
- Not affiliated with or endorsed by Discord.
