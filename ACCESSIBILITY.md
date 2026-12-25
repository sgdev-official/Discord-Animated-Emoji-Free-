# Accessibility

This document describes the accessibility status of the **Free Nitro Emoji hook and picker**, what is implemented today, and where the gaps are. It is a self-assessment based on reading the source and exercising the picker with keyboard and mouse in Discord; **it is not a formal WCAG audit, and no assistive-technology (screen reader) test pass has been completed yet.** Nothing here should be read as a claim of conformance with WCAG 2.1 or 2.2.

The hook is a desktop overlay inside Discord's Electron/Chromium window (Windows). It inherits Discord's zoom and system colour behaviour where possible, but its picker lives in its own shadow root with its own styles.

## Summary

| Area | Status |
| --- | --- |
| Keyboard reachability of the picker and its main actions | Partial — button, open/close, search, filters, pack select, tile insert, Auto-send switch work from the keyboard. Focus is not trapped in the dialog, and favourite/copy actions have no keyboard path. |
| Semantics and names | Partial — roles and labels exist for the trigger, dialog, search, tabs, listbox, switch, and live toasts, but several ARIA patterns are incomplete and emoji options have weak accessible names. |
| Visual focus, colour, motion | Partial — visible `:focus-visible` styles exist; motion and forced-colour preferences are not yet handled; contrast has not been measured formally. |
| Screen reader behaviour | Untested — live regions and shadow-DOM content are present but have not been verified with NVDA, JAWS, or Narrator. |
| Web vault (`web/`) | Basic semantics present; not audited. Separate from the hook picker. |

## What is implemented

### Trigger button (injected into Discord's toolbar)

- Native `<button type="button">` appended as a sibling of Discord's own toolbar buttons; keyboard activation with **Enter** or **Space** works.
- `aria-label="Free Nitro Emoji — open emoji picker"`, `aria-haspopup="dialog"`, and `aria-expanded` updated when the panel opens and closes.
- `:focus-visible` outline (`2px solid #a78bfa`, offset `1px`) on the button.
- The SVG is `aria-hidden="true"` so it does not add noise.

### Picker dialog

- Panel has `role="dialog"` and `aria-label="Free Nitro Emoji picker"`.
- Opening the picker moves focus to the search field after 30 ms; closing with **Esc** or the close button returns focus to the trigger button. Clicking the backdrop closes the panel (focus is not returned; see gaps).
- **Esc** is captured at the document level while the panel is open, so it closes the picker even when focus is inside the shadow root.
- Close and Vault controls are real buttons/links with accessible names (`aria-label="Close picker"`, visible text “Vault ↗”).
- Search is a native text `<input>` with `aria-label="Search emojis"`; the magnifier icon is `aria-hidden`.
- Filter chips are `<button role="tab">` inside `role="tablist" aria-label="Filter emojis"` with `aria-selected` kept in sync.
- Pack chooser is a native `<select>` with `aria-label="Choose a pack"`; native keyboard behaviour and disabled state are preserved.
- Emoji tiles are native `<button type="button" role="option">` inside `role="listbox" aria-label="Emojis"`, with `title` naming the pack and whether the emoji is animated. Enter/Space on a tile triggers the normal click action (insert, or auto-send).
- The decorative star, fallback icon, and emoji `<img>` (with `alt=""`) are hidden from assistive tech so the tile's title is the accessible name.
- Empty state (no matches / no favourites / nothing recent) has `aria-live="polite"` and is re-inserted with a heading and explanation.
- Footer toggle is a native button with `role="switch"`, `aria-checked` kept in sync, `aria-label="Auto-send emojis"`, and a dynamic `title` explaining on/off behaviour. It is operable with Space/Enter.
- Feedback toasts use `role="status"` and `aria-live="polite"` inside the shadow root, so outcomes (“Sent to chat ✨”, “Link copied to clipboard”, “No chat box open …”) are exposed as live status text.
- Visible `:focus-visible` styles (`2px solid #a78bfa`) are defined for chips, tiles, icon buttons, the Vault link, the pack select, the Auto-send switch, and the trigger button. The search field uses a `:focus-within` border and ring on its wrapper.
- `prefers-reduced-motion` is not overridden, so no additional motion is added beyond the panel's own animations (see gaps).

## Known gaps and issues

These are real limitations of the current build. Each has a priority suggestion (P1 = blocking for keyboard/screen-reader users, P2 = important, P3 = polish).

### Focus management

- **P1 — No focus trap / `aria-modal`.** The panel lacks `aria-modal="true"` and does not wrap Tab/Shift+Tab. Pressing Tab past the last footer control moves focus to Discord's UI behind the dialog (or to the browser chrome), while the picker stays open. The backdrop visually blocks the page but does not make background content inert.
- **P1 — Closing with a mouse click on the backdrop does not restore focus** to the trigger (only Esc and the close button do).
- **P2 — No initial focus strategy beyond the search box.** For a list-picker dialog this is a reasonable choice (type to filter), but focus is moved with a `setTimeout(30)` and not always announced as entering a dialog by screen readers.

### Emoji grid keyboard model

- **P1 — The listbox pattern is incomplete.** The grid has `role="listbox"` with `role="option"` children, but options do not expose `aria-selected`, have no roving `tabindex`, and there is no arrow-key navigation or `aria-activedescendant`. Every rendered tile (88 initially, more as you scroll) is a separate Tab stop, which is slow for keyboard users. The grid itself (`tabindex="-1"`) is not focusable.
- **P2 — Accessible names are weak.** Each emoji button's name comes from its `title` (pack name + “animated”), and the `<img>` is intentionally `alt=""`. Many tiles therefore share the same name, and the name does not identify the specific emoji. The embedded data has no per-emoji short name/shortcode to use.
- **P2 — Favourite state is not exposed.** A favourite tile gets a visual gold star and a CSS class only; there is no `aria-pressed` / `aria-selected` or label such as “in favourites”.

### Actions that are mouse-only

- **P1 — Favouriting requires a mouse.** The star is a `<span>` with `aria-hidden="true"` inside the tile; it is not focusable and has no keyboard activation. Keyboard users cannot add or remove favourites (the Favourites tab itself is reachable and works).
- **P2 — Copy-only requires a mouse.** Shift-click and right-click (context menu) copy the link instead of inserting it. Enter/Space on a tile always performs the primary action; there is no keyboard equivalent for “copy only”.
- **P3 — No keyboard shortcut to open the picker** other than tabbing to the toolbar button (Discord's own keyboard navigation applies).

### Filter tabs and search hint

- **P2 — Tab pattern is incomplete.** Chips use `role="tab"`/`role="tablist"` with `aria-selected`, but there is no associated `role="tabpanel"`/`aria-controls`, and Left/Right arrow keys do not move between tabs; every chip is a separate Tab stop. Using toggle buttons with `aria-pressed` (or completing the tabs pattern) would be more predictable.
- **P2 — “/” key hint is decorative.** The search field shows a `<kbd>/</kbd>` hint, but no key handler implements a `/` shortcut yet. Either wire it (when focus is not in a text field) or remove the hint.
- **P2 — Result count is not announced.** The footer count (e.g. “1,979 emojis”) updates on filter/search, but it has no live-region semantics, so screen-reader users do not hear how many results a query returned. The empty state is announced, but the count is not.
- **P3 — Search has no visible persistent label** (placeholder + `aria-label` only); placeholder text disappears while typing.

### Visual accessibility

- **P2 — Reduced motion not honoured.** `.panel.open` animates with `icpop`/`icfade` (~160 ms scale/fade/translate), tiles lift and scale on hover/active, and the switch knob slides. There is no `@media (prefers-reduced-motion: reduce)` block to disable or shorten these.
- **P2 — Forced colours / High Contrast not handled.** Text colours, backgrounds, borders, and the gradient SVG icon are author-set with no `@media (forced-colors: active)` rules. In Windows High Contrast mode the panel may lose borders or icon visibility; focus rings may or may not be preserved depending on the browser. Not tested in High Contrast.
- **P2 — Contrast not formally measured.** Primary text (`#eef0ff`) and muted text (`#b8bedc`, `#9aa1c4`, `#8b91b5`) sit on a dark gradient panel, and most look reasonably contrasted, but the panel background is a gradient and several colours are low-emphasis (search placeholder `#7c82a6`, disabled controls at 45% opacity, footer hint `#8b91b5` at 11 px). These have not been measured against WCAG 1.4.3 (4.5:1 normal text) yet, and 11 px text is small for low vision.
- **P3 — Text scaling / text spacing.** Panel width (392 px), height (540 px), control heights, and `white-space: nowrap` on chips/hints/labels limit reflow. Zoom and increased text spacing (WCAG 1.4.4 / 1.4.12) have not been tested; narrow mode triggers on viewport size, not text size.
- **P3 — Touch target sizes.** Most clickable controls are 24–40 px (trigger 32 px, close 28 px, tiles 40 px, chips ~29 px high, pack select 30 px, Auto-send ~24 px high). WCAG 2.2 AA minimum 24×24 is mostly met, but these are smaller than the 44×44 touch guideline. The picker is primarily a desktop mouse/keyboard surface.

### Screen reader and platform

- **P1 — No assistive-technology test pass has been run.** The semantics above are from code review; real behaviour with NVDA, JAWS, Narrator, and VoiceOver is unknown. In particular, live regions and focus changes inside `#ic-free-nitro-root`'s shadow root depend on the screen reader's shadow-DOM support.
- **P2 — Toast announcements are not verified.** Toasts are set visible for ~1.9 s and replaced by newer toasts; rapid actions may coalesce or not be announced. The same string repeated may not re-announce in some screen readers.
- **P2 — English only.** All labels and messages are in English; there is no localization and no `lang` attribute management inside the shadow root (it inherits from the Discord document).
- **P2 — Discord's own accessibility settings (e.g. reduced motion, saturation, zoom) are not explicitly integrated**, though standard CSS media queries would pick up OS/browser preferences if added.

## Recommended roadmap

Ordered by user impact. Items marked ✓ are done; the rest are open for contributions.

1. **Trap focus inside the dialog and mark it `aria-modal="true"`.** Listen for Tab/Shift+Tab on the shadow root and cycle within focusable controls; make background content inert where feasible; return focus to the trigger on any close path, including backdrop clicks. Add a visually hidden “Close” affordance at the start/end if needed.
2. **Give the emoji grid one stop and arrow-key navigation.** Use roving `tabindex` (or `aria-activedescendant` on a focusable listbox) so Up/Down/Left/Right/Home/End/PageUp/PageDown move between options, Enter/Space inserts, and screen readers announce the focused option. Expose selected/favourite state.
3. **Make favourite and copy keyboard-accessible.** Turn the star into a real focusable button with `aria-label="Add to favourites"` / `"Remove from favourites"` and `aria-pressed`, or add keyboard shortcuts on the focused tile (e.g. `F` to favourite, `C` to copy) and document them in the footer/title.
4. **Repair the filter/search semantics.** Either complete the tabs pattern (`aria-controls`, arrow-key roving, tabpanel) or switch chips to `aria-pressed` toggle buttons. Wire the `/` shortcut or remove the `<kbd>` hint. Announce the result count (e.g. a visually hidden `aria-live="polite"` span).
5. **Motion and high-contrast support.** Add `@media (prefers-reduced-motion: reduce)` to disable `icpop`/`icfade`, hover transforms, and knob transitions. Add `@media (forced-colors: active)` rules (e.g. `ButtonText`, `CanvasText`, `Highlight`) and test in Windows High Contrast themes.
6. **Contrast and type pass.** Measure all text/background pairs against 4.5:1 (3:1 for large text and UI components); raise small muted text sizes/contrast; verify focus indicator contrast (3:1 against adjacent colours).
7. **Screen-reader test matrix.** Test with NVDA (Chrome/Electron), Narrator, and JAWS on Windows; record findings here and fix shadow-DOM/live-region issues. Test at 200% zoom and with increased letter/word/line spacing.
8. **Optional: persistent, labelled emoji metadata.** If per-emoji names/shortcodes are added to the data index, use them in each option's accessible name (e.g. “Cat, animated, Animal Crossing pack”).

## Testing checklist (manual)

Use a test DM or a channel you control; do not spam.

**Keyboard only (no mouse)**

- [ ] Tab from the Discord composer to the happy-face button; press Enter and Space to open/close the picker.
- [ ] With the picker open, press Tab repeatedly: focus stays inside the dialog; Shift+Tab wraps backwards.
- [ ] Press Esc: picker closes and focus returns to the happy-face button.
- [ ] Search for a pack name or emoji ID; confirm the empty state appears when nothing matches.
- [ ] Switch chips and pack with the keyboard; Space/Enter selects.
- [ ] Reach a tile with Tab; Enter/Space inserts the link (with Auto-send on/off and with a draft).
- [ ] Toggle Auto-send with Space/Enter; verify the footer hint and switch state change.
- [ ] Toggle a favourite and copy a link using the keyboard (currently expected to fail — track progress).
- [ ] Open a link (“Vault ↗”) with Enter; Shift+Tab back to close.

**Screen reader (NVDA / Narrator / JAWS)**

- [ ] Picker opening is announced as a dialog named “Free Nitro Emoji picker”.
- [ ] Search field, chips, pack select, switch, and close button announce their names/roles/states.
- [ ] Result counts and empty states are announced when filtering/searching.
- [ ] Toast messages are announced for insert/send/copy/errors.
- [ ] Emoji options announce meaningful names and favourite state.
- [ ] Closing returns focus to the trigger and announces the collapsed state.

**Visual / OS settings**

- [ ] Windows High Contrast: panel, search, chips, tiles, focus ring, and icon remain visible.
- [ ] Windows “Show animations” off / `prefers-reduced-motion`: panel opens without scale/slide motion.
- [ ] 200% zoom and increased text spacing: no content clipped or overlapping; picker switches to centered mode when the viewport is narrow.
- [ ] Measure text and focus-ring contrast with a contrast analyser.

## Web vault (`web/`) — out of scope for the hook, basic notes

The ImageClipboard Vault page is a separate web app and has not been audited either. It already includes `aria-hidden` on decorative icons/background orbs, labelled nav/inputs/search, `role="tablist"` with `aria-selected` on view tabs, `aria-pressed` on mode buttons, dialog roles with `aria-labelledby`/`aria-modal`, and an `aria-live="polite"` toast stack. Likely gaps to check: modal focus trapping/restore, tab keyboard navigation, contrast of muted text, and keyboard access to tile actions. Treat it as a future audit item.

## Contributing

Accessibility fixes are very welcome. Keep changes small, test with the checklist above where you can, and note in the PR what was tested (browser/Electron version, screen reader and version, OS settings). If you change focus order, roles, or accessible names, update this document's status and gaps so it stays honest. Do not claim WCAG conformance in docs or UI without a completed audit.

Related: [Architecture](ARCH.md) for how the picker is structured, [Bug fix log](BUG-FIX.md) for the regression log, [Contributing](CONTRIBUTION.md) for build and release steps.
