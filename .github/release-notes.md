## Free Nitro Emoji hook — portable Windows x64 executable

This release ships the hook as a **single portable `.exe`** — there is no installer and nothing to unpack. It runs from wherever you save it.

### Download

| File | What it is |
| --- | --- |
| `free-nitro-hook-windows-x64.exe` | Portable Windows 10/11 x64 executable built by CI from the tagged source (same source and version as `hook/dist/free-nitro-hook.exe` on `main`; CI uses the MSVC toolchain while the committed copy is built with GNU, so byte hashes may differ) |
| `SHA256SUMS.txt` | SHA-256 checksum for the exe |
| License | Dual-licensed under MIT OR Apache-2.0 — see `LICENSE`, `LICENSE-MIT`, `LICENSE-APACHE` and `NOTICE` in the repository (bundled upstream emoji data remains MIT) |

Verify the download before running (PowerShell):

```powershell
Get-FileHash .\free-nitro-hook-windows-x64.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

### How to run

1. Save `free-nitro-hook-windows-x64.exe` to a folder you can write to (for example `Documents\free-nitro-hook\`).
2. Close or finish any unsent Discord draft — first launch restarts Discord.
3. Double-click the exe (or run it from a terminal).
   - Windows SmartScreen may warn about an unsigned app; choose **More info → Run anyway**.
   - The hook relaunches Discord with remote debugging on a **random loopback-only port** (`127.0.0.1`, never exposed to your LAN) and injects a happy-face button next to the GIF / Sticker / Emoji / Apps buttons in the message box.
4. Keep the console window open while you use the button. Open the picker, click an emoji:
   - empty message box + **Auto-send** on (default) → link is pasted and the emoji is posted for you;
   - draft already typed → link is appended, nothing is sent until you press Enter;
   - **Auto-send** off in the picker footer → click only inserts the link.
   - **Shift-click** or **right-click** copies the link instead.
5. When you're done, press **Ctrl+C** in the console window (or close it). The hook restarts Discord normally, which removes the button and closes the debugging port.

If the hook window was killed without Ctrl+C, run `free-nitro-hook-windows-x64.exe --restore` to close the port. `--remove` pulls the button out of the running Discord; `--help` lists all flags.

### Links

- [README / full usage](https://github.com/sgdev-official/discord-free-nitro-anemated-emoji#readme)
- [Architecture](https://github.com/sgdev-official/discord-free-nitro-anemated-emoji/blob/main/ARCH.md)
- [Bug fix log](https://github.com/sgdev-official/discord-free-nitro-anemated-emoji/blob/main/BUG-FIX.md)
- [Accessibility](https://github.com/sgdev-official/discord-free-nitro-anemated-emoji/blob/main/ACCESSIBILITY.md)
- [Contributing](https://github.com/sgdev-official/discord-free-nitro-anemated-emoji/blob/main/CONTRIBUTION.md)

### Notes and honest risks

- The "free Nitro" effect is a normal Discord message containing a masked markdown link `[.](cdn.discordapp.com/…)` to the emoji CDN URL, so no raw URL is shown. It does not unlock Nitro.
- Client modification and auto-sending messages may be against Discord's Terms of Service. Use at your own risk, don't spam, and prefer Auto-send off if you want to stay closer to a manual paste.
- While the hook runs, a debugging port is open on loopback. Other devices on your Wi-Fi cannot reach it, but programs on this PC could. Stop the hook when you're done.
- The exe is unsigned (no code-signing certificate), which is why SmartScreen may warn.
- Not affiliated with or endorsed by Discord.
