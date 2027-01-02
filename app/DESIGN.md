# Scanline app design standards

Source of truth: `scanline-uiux/src/design_spec.md` (v1.10), `scanline-uiux/src/tokens.json`,
`scanline-uiux/assets/components.js` (icon registry) and `scanline-uiux/assets/components.css`.
Every value in `app/theme.json` maps to those tokens (or, for `appbar-h`/`tabbar-h`, to the prototype
`components.css` until `tokens.json` gains them); presentation code uses semantic tokens only.

## Targets

- Desktop primary (Windows delivery target; Linux headless dev verification), compact pointer density.
- Terminal surface is always dark (`bg-term`), in both appearances. The CRT scanline overlay (feature 23) is
  on by default (`scanline.toml` `scanlines = true`, flat or `[appearance]`): `TerminalPane` renders an
  `absolute inset-0`, `pointerEvents: "none"` `View` (`scanlines-<panel>`) above the terminal surface and
  below the focus ring/ghost/search/drawer surfaces, using the prototype `themes-tryon.html` `.scan` gradient
  `repeating-linear-gradient(0deg, transparent 0 2px, color-mix(in srgb, <shadow-color> 16%, transparent) 2px 3px)`
  via NSH `backgroundImage` (`scanlineOverlayGradient` in `terminal/crt.ts`). `shadow-color` (`#000000`) is
  mirrored from `tokens.json`'s constant semantic token; no raw color literal is used. Turning `scanlines`
  off removes the layer for pure rendering; live config reload toggles it without remounting the session.
  Roadmap deviation: feature 23 anticipated a desktop custom-renderer escape hatch, but NSH's native
  `backgroundImage` supports the repeating gradient and `color-mix()` directly, so no native renderer was
  added; amber/ice chrome (including scanline tint remap) still lacks tokens. The default Phosphor CRT palette comes from
  `theme.json`; Amber CRT and Ice CRT are selectable (`scanline.toml` `theme`, tests/previews) and remap only
  the terminal surface (`term`) and ANSI 0–15 exactly as `scanline-uiux/src/tokens.json` `$amber`/`$ice`
  specify (`CORE_CRT_THEME_DEFS` / `applyThemeInfo` in `terminal/crt.ts`, with `term === ansi-0`). Core themes
  are registered with the trusted `core` owner through the public `themes.register` API; extensions can register
  additional themes (`label`/`hint` providers or locale maps, accent, optional 16-color palette, `cursorSlot`),
  and `SettingsView` renders the picker from `workspace.themeList()` while `StatusBar` shows the registry label.
  Chrome tokens and direct 256/24-bit program colors are untouched (tokens carry no amber/ice chrome values yet;
  see follow-ups); extension-theme palettes likewise cover only the terminal surface and ANSI 0–15.
  The theme family also owns its cursor (`themeCursorSpec` / `crtCursorSpec`: identity slot phosphor `ansi-2`,
  amber `ansi-3`, ice `ansi-6`, extension `cursorSlot` 0..15 default 2; native blink). NSH `Terminal` has no
  cursor-shape API and its only cursor animation is the native blink (disabled under reduced motion), so cursor
  shape/animation beyond blink is deferred.
- Tabs and split panes (feature 10) are implemented on `nsh/base` `DockArea`. The 48px app-level activity
  rail (design spec §3) sits between the caption bar and status bar and switches four whole views with the
  same names/icons/order as the mobile Tab Bar: Terminal / Hosts / Block history / Settings
  (`ActivityRail.tsx`). Active item = `bg-tint` + primary icon; inactive = `ink-3` (the closest token to
  the prototype's `ink-4`, which `theme.json` does not define), hover `bg-tint`, focus ring, 120ms
  background/opacity transition and `active:scale-95` (disabled under reduced motion). The terminal
  workspace stays mounted while another view is active (hidden with `visibility: hidden` so layout and PTY
  size are preserved); `Terminal` becomes `readOnly`, and app-level keybindings, ghost, paste, pane/tab
  navigation and agent-pane Escape are suppressed outside the terminal view. Switching away closes
  transient terminal overlays and is refused while a global approval or paste confirmation owns the
  screen; pressing the active non-terminal rail item pops its push view (block detail/trust rules) back to
  the view root; Esc returns to the terminal from a view root when no push view or approval is open. Push
  overlays (`BlockDetail`, `TrustRules`) and floating overlays (`TrustToast`, `AgentRadar`) position
  through `chromeInsets()`: after the rail, below the caption bar and above the status bar on desktop;
  below the app bar and above the status bar + Tab Bar on Android.
- Responsive: layout follows `horizontalSizeClass()`. Regular (window width ≥ 600pt) shows the caption
  subtitle, status PID and theme label; compact hides the subtitle, PID and theme label while keeping
  session state, detail and PTY size. Long subtitles and error details clamp to one line with an ellipsis.
  Rows use logical flex direction so an RTL locale mirrors them. Below 600pt `DockArea` shows one pane
  group at a time (the focused pane's group) and switches on focus; widening restores the full split.
  On the compact shell the terminal keeps full width and the PTY size still follows the layout.
- Platform containers (M4 step 2): Linux is the current headless GTK verification host; macOS
  (AppKit + `/bin/zsh -l`) and iOS (its §7.0 style layer) cannot be built or verified here. The
  **web** target keeps the desktop container (`platform.os === "web"`; browsers have no local PTY, so
  `terminal/transport.ts` selects `WebTerminalTransport`, which throws the localized
  `terminal.webUnavailable` message and leaves the session failed with that message in the status
  bar; rail, history, settings and hosts views still work). On the web, `ShellIntegration` and
  Rust `TrustStore` file I/O return `null` (`Ok(None)`); trust rules and the audit log persist
  through NSH `Storage` instead (`terminal/trustStorage.ts`: keys `scanline.trust.rules.json` /
  `scanline.trust.audit.json`, per-origin, 5 MB cap, 512 KiB per-file cap, plain text readable by
  same-origin scripts; async reads applied after startup and merged with changes made meanwhile;
  `Storage.on("change")` propagates other tabs' edits and `trustStorageFailed` surfaces failed
  writes in `TrustRules`; a web note `trust-rules-web-note` states the site-storage boundary). The **Android mobile
  container** (design spec §7.6) switches when `platform.os === "android"` (`ui/platform.ts`
  `isMobilePlatform()`): `MobileAppBar` (`terminal/MobileAppBar.tsx`) renders the 56px app bar
  (left-aligned title = current session name on the terminal view or destination/settings-group
  name, back button for pushed settings groups, sessions drawer and pane/split menu on the terminal
  view with 44px touch triggers); `TerminalScreen` swaps the 48px rail for a 64px bottom Tab Bar
  (`MobileTabBar`, same `RAIL_ITEMS` source, 22px icon + 11px/600 label, `bg-elevated`, bottom
  safe-area padding) and hides the desktop session tab strip and pane toolbar (`tabBarClass="hidden"`
  + `display: none`, `renderToolbar={undefined}`). The terminal workspace stays mounted across views.
  The desktop status bar stays above the key bar/Tab Bar (it is not part of the mobile prototypes).
  The terminal view adds two 52px floating actions (`MobileFabs`: palette ball above the new-session
  FAB, clear of the key bar) and a 34px touch key bar (`MobileKeyBar`: Esc/Ctrl/Tab/arrows/`-`/`|`,
  33×26 caps) above the status bar + Tab Bar; taps send bytes straight to the focused session via
  `workspace.sendTouchKey()` without stealing focus, with a sticky Ctrl modifier (Esc or re-tap
  cancels; arrows use xterm modifier 5 and symbols send C0 controls). `SettingsView` becomes a group
  list whose rows push details (app bar back; re-tapping the active Tab pops to the list); `Menu`
  renders as a bottom sheet with 44px rows; `BlockDetail`/`TrustRules` push views, the trust toast and
  the agent radar use `chromeInsets()` and mobile push views take over the app bar area (`top: 0`)
  while keeping the Tab Bar visible and reachable (`push 保留 Tab Bar`). `HistoryView` hides its
  in-view title and uses 44px filter chips/card buttons on compact widths. Tokens `appbar-h` (56),
  `tabbar-h` (64), `keybar-h` (34), `keycap-w`/`keycap-h` (33/26) and `fab-size` (52) mirror the
  prototype `.appbar` / `.tabbar` / key-bar / FAB CSS. On mobile the command palette follows
  `palette-mobile.html`: a full-width bottom sheet anchored to the stage bottom edge, 20px top
  radius + top border (no side/bottom border), `px-3.5 pb-3.5 pt-3`, a 44px search field (`TextField
  size="lg"`), 44px close button and 44px result rows, with the desktop `mod+k` chip and arrow-key
  footer hint hidden. Not yet mapped (see follow-ups): auto-hiding the key bar for a physical
  keyboard, the keybar editor/TOML key set (`keybar-editor-mobile.html`), double-tap Tab pop,
  long-press/swipe gestures, and iOS (§7.0 style layer) are pending.
- Language: every user-visible string comes from `locales/app.yml` through `nsh/i18n` `t()`; currently
  `en` and `zh-CN`, following the user's preferred languages (`setLocale` overrides). Brand names
  (`Scanline`, `Phosphor CRT` / `Amber CRT` / `Ice CRT`) and OS/PTY error text stay as returned.
- Configuration file: `<dataDir>/scanline.toml` (optional; polling reload) sets theme, scanlines, font
  family/size, line height and scrollback. Unknown keys/tables are ignored; invalid edits keep the last
  valid config. Theme/scanlines/font/size/line-height apply live to the current session; NSH `Terminal`
  reads its `scrollback` capacity once when creating the emulator, so a scrollback edit applies on the
  next mount without disturbing the session.

## Theme tokens (`app/theme.json`)

- Colors: `base`, `elevated`, `elevated-2`, `sep`, `sep-row`, `sep-strong`, `ink-title`, `ink-1..3`,
  `ink-dis`, `card`, `primary`, `primary-pressed`, `tint`, `brand`, `brand-tint`, `success`, `warning`,
  `danger`, `pin`, `on-accent` (`#FFFFFF`), `on-success` (`#05230F`), `fill-input`, `fill-search`, plus the
  constant terminal tokens `term`, `term-ink`, `term-ink-2`, `term-card`, `term-elev`, `term-sep`,
  `term-sep-row`, `term-brand`, `term-brand-tint`, `term-danger` and `ansi-0..15`. The three constant
  brand/danger roles were added to `tokens.json` and mirrored in `theme.json` so AI controls on the
  always-dark terminal surface stay ≥ 6:1 in both appearances (light `brand #17A24A` on `term-elev` is
  only ~4.7:1 and drops below 4.5:1 over `brand-tint`). `on-success` is the closest deep-green token the design source has to
  an on-brand ink; it is used for the glyph on the `brand` title-bar tile (tokens have no `c-on-brand`).
  `shadow-color` (`#000000`) is mirrored from `tokens.json` semantic (constant) for the scanline overlay
  and prototype shadows.
- Radii: `r-card`, `r-btn`, `r-input`, `r-block`, `r-seg`, `r-chip`, `r-pill`, `r-capsule`, `r-glyph`.
  `r-glyph` (5px) comes from the caption bar glyph in `components.css`; `r-card` (16px) from `tokens.json`.
- Components: `captionbar-h` 36, `appbar-h` 56, `tabstrip-h` 38, `tabbar-h` 64, `statusbar-h` 28, `rail-w` 48, `sidebar-w` 220,
  `input-h` 40, `stage-w` 1240, `stage-h` 710 (from `tokens.json` `stagewin`), `caption-glyph` 18,
  `control-sm` 24, `control-md` 32, `control-lg` 36 (from `components.css` `.sbtn` 32 and `.actbar` item 36).
- Type: `text-large-title` 30/42 through `text-micro` 10.5/15, `text-tab-label` 11/15, `font-sans`,
  `font-mono`; terminal defaults `term-font-size` 13, `term-line-height` 18, `scrollback-default` 1000.
  Line heights follow `line-height-ui` 1.4 (`30 × 1.4 = 42`). Classes use `text-(length:--text-*)` because
  bare `text-<step>` utilities are not generated for custom-named steps; the `--line-height` tokens are
  declared but not yet consumed because the class only sets font-size (explicit `leading-[…]` or a
  binding is required where a line-height differs from default).
- Motion tokens: `motion-instant` 120ms, `motion-fast` 180ms, `motion-base` 240ms, `motion-slow` 360ms,
  `motion-slower` 500ms; `ease-enter` cubic-bezier(0.22,1,0.36,1), `ease-between` cubic-bezier(0.4,0,0.2,1),
  `ease-leave` cubic-bezier(0.4,0,1,1). Class code currently spells `duration-[120ms]` for the instant step
  (variable-form duration classes are not recognized by the build); NSH's built-in `transition` curve is
  `ease-between`, which is what running controls use. `ease-enter`/`ease-leave` are reserved for future
  enter/leave motions and are not yet consumed. M3 palette/card transitions use the instant step only.
- Icons: `ui/Icon` only, SVG files in `assets/icons/` (24-unit grid, stroke 2, round caps/joins, opaque
  `#000` shapes recolored by `tintColor` from a semantic tone). Icons are rendered at 14px or larger so the
  `<14px → 1.6 stroke` rule in `design_spec §7.4` does not apply. The `terminal` icon matches
  `components.js` `ICONS.terminal` (window frame + prompt chevron + underscore). Feature 10 adds
  `plus` (new tab), `split` (pane menu) and `close` (close pane); feature 11 adds `search` (search field),
  `chevron-up` and `chevron-down` (previous/next match); feature 13 adds `blocks` (block drawer toggle),
  `copy` (copy command/output), `rerun` (rerun block) and `sparkles` (explain failure), all drawn in the
  same 24-unit grid and stroke family. Feature 21 adds `play` (done agent step) and `clock` (waiting/note
  agent step); `Icon` gains the `success-text` tone (`token("success-text")`) for done step glyphs. No text
  glyphs or emoji as icons.

## Component layer (`app/ui`)

| Component | Purpose | Variants / sizes |
| --- | --- | --- |
| `Icon` | SVG icon tinted by semantic tone | tones `brand`, `on-accent`, `on-success`, `success-text`, `ink-1..3`, `term-ink`, `term-ink-2`, `term-brand`, `term-danger` |
| `Button` | Action control on `nsh/base` Button | `primary`, `secondary`, `ghost`, `outline`, `danger`, `term-ghost` (`term-ink` label on transparent, hover `term-elev`, for block cards on the constant terminal surface), `term-brand` (`term-brand` label on `term-brand-tint`, for the explain-failure/AI actions on the constant terminal surface); `sm`, `md`; `primary`/`danger` labels use `on-accent`; `busy` also blocks presses via `disabled` |
| `IconButton` | Icon-only action on `nsh/base` Button | `ghost`, `secondary`, `term-ghost` (`term-ink-2` on transparent, hover `term-elev`, for controls on the terminal surface); `sm`, `md`, `lg`; `selected` exposes toggle state to assistive tech |
| `Menu` | Menu wrapper on `nsh/base` Menu / MenuItem / MenuSeparator | `MenuIconTrigger` (`sm`/`md`, default `md`); items support icon, shortcut label and disabled |
| `TextField` | Single-line styled input on `nsh/base` Input | `value`, placeholder, accessible label, leading icon, `autoFocus`, `maxLength`, `inputRef`, `onChange`/`onSubmit`; `control-sm` height, `r-seg`, `fill-input` |
| `Surface` | Themed background surface | `base`, `chrome`, `terminal`, `card` |
| `TitleBar` | Self-drawn caption bar for a hidden system title bar; `role="group"` with localized accessible name | title, subtitle (`ink-2`, focused session's OSC title; hidden in compact, truncated in regular); reserves `titleBar().left/right` |
| `StatusBar` | Session status strip | localized `starting`, `running`, `exited`, `failed`; exit code / error detail, pid, cols/rows, theme label; optional live search segment (`n/N · Enter next`, no-match, invalid regex, truncated `+`); optional Agent segment (`status-agent`: waiting count in `warning-text`, active `agent:<CLI>` or agent count; opens the Agent activity radar); compact hides pid and theme label; `status` live regions cover dot + label + detail and the search segment |

Rules: components take variants, sizes, states, slots and events — never colors or radii. Controls wrap
their `nsh/base` counterpart. Features compose `ui` components and never import `nsh/base` controls or raw
hex colors. `TitleBar` uses `desktop={{ windowDrag: true }}`; `Terminal` is the one `nsh/base` element
composed by the terminal screen because it has no styled wrapper needed yet.

## Tabs and split panes (M2 feature 10)

- Structure: `DockArea` (`nsh/base`) driven by a controlled layout from `TerminalWorkspace`; up to 4 pane
  groups per window (`design_spec §4.4`). Each group has a `tabstrip-h` (38) tab bar and its own pane
  toolbar; `TitleBar` subtitle shows the focused session's OSC title.
- Tab: 27pt high (`h-[27px]`), `r-seg` radius, icon 14 + truncated title (max 180, `text-caption`) +
  ordinal 1..9 (`text-micro`, `ink-3`) + optional mirror chip (`tabs.mirrored`, `brand-tint`/`brand`,
  `r-chip`). Selected tab is `card` fill + `sep` border + `ink-1`; rest `ink-2` on transparent.
- Toolbar: tab bar order is tabs → `+` (`IconButton md`, `tabs.new`) → flexible space → command-block
  drawer toggle (`IconButton md`; label `blocks.toggle`, switching to `blocks.close` and `selected` when
  open) → split menu (`MenuIconTrigger md`, `tabs.paneMenu`). Menu items: split right/down, mirror
  right/down, close pane; split/mirror items disable at the 4-pane limit; each shortcut shows via
  `keymap.label`.
- Focus: focused pane draws a 1.5px `brand` inset border at 55% opacity (`pointerEvents: none`); unfocused
  panes dim their cursor to `opacity-35`. The focused view's size drives the PTY; focus follows real
  `focusIn` and shortcut/menu actions.
- Sessions: a session owns one PTY and survives tab/pane moves; closing a pane with several groups merges
  its tabs into the neighbor (`layout.mergeGroupIntoNeighbor`), closing the last panel spawns a fresh
  session. Mirrored panes share one session (input from any view reaches the PTY; new mirror views sync
  live output only, without replaying prior history — NSH `Terminal` has no replay API).
- Shortcuts (all `when: "always"`, `overFocused`): `mod+t` new tab, `mod+\` split right, `mod+shift+\`
  split down, `mod+w` close focused pane/tab, `ctrl+tab`/`ctrl+shift+tab` cycle tabs, `alt+1..9` select
  tab in the focused group (bound only when >1 tab), `alt+arrow` move focus between panes (bound only
  when >1 pane, so a lone pane never swallows Alt keys).
- Deferred pane operations (documented, not in feature 10): swap with opposite, move tab into other pane,
  best-fit layout, resize mode, drag-and-drop tab/pane moves; `Ctrl+A` prefix sequences; type menu;
  agent-split entry; `Ctrl+K` chip; input bar / block stream; paste confirmation; async progress.

## Scrollback search (M2 feature 11)

- Trigger: `Ctrl+F` opens the overlay on the focused pane; pressing it again while open re-focuses the
  field and selects the query (and refreshes matches). Mobile app-bar entry is not built yet.
- Structure (`terminal/SearchOverlay.tsx`): an overlay anchored to the pane's top-right (`top-2 right-3`,
  following the spec text "流区右上"; compact adds `left-3` so it fits the window). Row: `TextField`
  with leading `search` icon (`w-[230px]`, `shrink`) · live count `n/N` (semibold, `ink-3`, tabular, `+`
  when truncated) · `Aa` and `.*` toggle `Button`s (`sm`; `primary` + `selected` when on) · previous/next
  `IconButton`s (`sm`, `chevron-up`/`chevron-down`, disabled with no matches) · close `IconButton`
  (`sm`, `close`). Below, when the query is non-empty: the current match's 1-based line number
  (`search.line`) plus a flattened, windowed line preview (`matchPreview`, mono `text-micro`, truncated
  at 360pt); invalid regex shows `search.invalid` in `danger-text`; no match shows `search.noMatches`.
  Container: `bg-elevated`, `sep-strong` border, `r-input`, `p-2`, 8pt gaps; field `fill-input`, `r-seg`,
  `control-sm` height.
- Search engine (`terminal/search.ts`, pure): plain queries escape regex metacharacters and run through
  `RegExp`; `.*` runs the query as a regex; case-insensitive by default, `Aa` matches case; zero-width
  matches are skipped; invalid patterns report `invalid` with no matches. Bounds: 128-char query
  (`maxLength` and clamp), 1000 matches (`truncated`, shown as `+`), 16 Ki chars per line and 2 MiB of
  scanned text before stopping as truncated. Matches are computed on a snapshot of
  `TerminalRef.text()` (scrollback + screen) and refresh on query/option edits (60ms debounce) or a
  second `Ctrl+F` — not continuously as output streams.
- Interaction: focus moves into the field while terminal output keeps rendering below (invariant 8); type
  to refresh the count and preview instantly; Enter = next, Shift+Enter / `↓` button = next, `↑` button =
  prev, both wrap; Esc / close returns focus to the pane's terminal. `onLayout` does not steal focus while
  search is open on that pane. Opening search or changing pane focus closes/reset the search (search is
  per pane, with a fresh query each open). `StatusBar` mirrors the count (`search.status`, `-Truncated`,
  `-None`, `-Invalid`) in a polite live region when the query is non-empty.
- Capability boundary (NSH `TerminalRef`): `text()` returns a snapshot only — there is no in-grid highlight,
  current-match outline, or scroll-to-match API. The overlay's line preview and the status-bar count
  compensate; in-grid highlighting/scrolling awaits an upstream capability or the native escape hatch.
- Deferred: mobile app-bar search trigger, live match refresh while output streams, in-grid highlights
  and scroll-to-match, search across block metadata (`terminal/blocks.ts`) separately from the grid,
  search-options persistence across opens, RTL-specific mirroring checks.

## Command blocks drawer (M2 feature 13)

- Capability boundary: NSH `Terminal` is a single grid with no cell-level access or replay API, so the
  design spec §4 inline block stream cannot replace the grid yet. Feature 13 renders the captured OSC 133
  blocks as a per-pane overlay drawer over the terminal; it is opened/closed by the toolbar `blocks`
  `IconButton` (`blocks-toggle-<panel>`) or Esc and does not steal keyboard focus from the terminal
  (typing continues behind the drawer). Opening search closes the drawer and vice versa; changing pane
  focus / creating a tab / splitting closes another pane's drawer; each pane owns its own drawer.
- Structure (`terminal/BlocksPanel.tsx`, `terminal/blockView.ts`): `absolute top-2 right-3 bottom-2`,
  `left-3` when compact (`w-[380px]` otherwise), container `bg-elevated`, `sep-strong` border, `r-input`,
  `p-2`. Header: `blocks.title` (`text-caption` 600 `ink-1`) + block count (`text-micro` `ink-3`
  tabular) + close `IconButton sm`. Empty state: centered `blocks.empty` (`text-caption` `ink-3`).
  List: `Scroll` (not virtualized; the panel requests the newest `RECENT_BLOCKS_LIMIT = 50` running/done
  blocks and `Each` keeps rows by block id), 6pt gaps, follows the newest block on growth.
- Block card (same `.block` / `.blk-*` anatomy and `--term-*` tokens as the prototype):
  `rounded-(--r-block)`, `border-term-sep`, `bg-term-card`, `overflow-hidden`.
  - Header (`bg-term-elev`, `border-b border-term-sep-row`, `px-2.5 py-1.5`, gap 8): 8px status dot
    (`bg-success` ok / `bg-danger` err / `bg-warning` run / `bg-ink-3` idle), command short title
    (first two words of the first non-empty command line, `font-mono` `text-caption` 600 `term-ink`,
    truncated at 32 chars with `…`, fallback `blocks.untitled`), meta (`text-caption` mono `term-ink-2`:
    `blocks.running` while running, else `blocks.exitCode` + duration ` · `).
  - Command line: full command bounded to 4096 chars with `…` (`blockCommandDisplay`), `px-2.5 py-1.5`
    `font-mono` `text-caption` `term-ink`.
  - Output preview: first 2 lines, at most 240 chars total, `…` when clipped (TS-side bounded scan up to
    64 KiB raw input; there is no `-webkit-line-clamp` in NSH), `text-caption` mono `term-ink-2`; hidden
    when output has no visible preview.
  - Action row (`gap 6` via `gap-1.5`, `px-2.5 pb-2`): Copy (`copy`, copies the sanitized command),
    Copy output (when output non-empty, copies sanitized output), Rerun (`rerun`, disabled while the shell
    is not running, the active block is still running, or the captured command is multi-line/contains
    control, bidi or zero-width characters), and on failing blocks (`exitCode` non-null ≠ 0) Explain
    failure (`sparkles`, `term-brand`), wrapping to a second line when the 380pt drawer is narrow.
    M3 expands this into the inline `BlockAiExplain` panel (guidance when unconfigured, explanation when
    configured); only the last card follows the scroll end on expansion, so expanding an older block
    does not jump the list.
- Untrusted text (`terminal/safeText.ts`): card titles, command lines, output previews and the paste
  overlay first line strip C0/C1 controls (except tab/LF in multi-line text), bidi overrides/isolates/line
  separators, ALM (U+061C), zero-width marks, invisible operators/word joiners (U+2060–2064) and BOM
  before rendering; tabs become spaces in one-line titles/labels.
  The paste encoder also strips those invisible formatting marks (`stripInvisibleMarks`) so sent bytes
  match the confirmation preview. Display clipping uses surrogate-safe `clipTextEnd`/`clipTextRange`.
  The command shown in the rerun confirmation uses sanitized single-line text capped at 4096 chars with
  `…` (the full pending command is still what gets sent).
- Behavior: Rerun always asks for confirmation first (`confirmKind: "rerun"` in `PasteConfirm.tsx`),
  showing the sanitized command preview (`blocks.rerunConfirmTitle`/`Hint`/`Command`, buttons Cancel / Run;
  Enter confirms, Esc cancels, Terminal `readOnly`). Confirming sends the command as input (`encodePaste(trimmed, bracketed) + "\r"`) and
  closes the drawer, returning focus to the terminal; text already typed at the prompt stays in front of
  the command (documented residual). Copy writes via `Clipboard.writeText`. Blocks are untrusted
  in-band text (see the adapter section): cards are display hints only; the UI never executes captured
  metadata directly. `canRerun` is only an enable hint: OSC 133 cannot prove the shell's foreground
  process is idle, so every rerun requires the confirmation above and rejects multi-line or
  control/bidi/zero-width commands. Focus returns via `scheduleRefocus` on the next tick after the
  overlay state flips (re-checking focus/overlay/panel), and `requestPaste` rejects opening while search
  or another confirmation is open (checked before and after the async clipboard read); closing a
  non-focused pane keeps focus on the focused pane.
- Update throttling: `TerminalSession.blocksRevision` is bumped at most every 80ms while output streams;
  the drawer materializes only the newest N blocks (`recentBlocks(limit)`), and unchanged slots keep a
  stable cached `CommandBlock` identity so keyed cards do not recompute every tick; `activeState` avoids
  materializing text for `canRerun`; card copy/rerun sanitize full fields only on press. The header
  count uses `BlockStore.visibleCount` (running/done total) and shows `50+` beyond `RECENT_BLOCKS_LIMIT`.
  Residual: while the drawer is open and a running block streams, materializing the newest running block
  still joins its output (bounded by the 256 KiB field cap).

## Paste protection (M2 feature 13, design spec §4)

- Trigger: `Ctrl/Cmd+V` (`mod+v` keymap, `when:"always", overFocused`, installed only while no search
  overlay is open so the search field keeps its own paste) and the terminal context menu
  (`onContextMenu` → `workspace.requestPaste(panelId)`) both read the clipboard and pass it through
  `needsPasteConfirmation(text)` — any `
` or `
` requires confirmation.
- Single-line clipboard text goes straight to `session.pasteText` (same `encodePaste` bracketed tracking).
- Multi-line: `terminal/PasteConfirm.tsx` overlay on the pane — `absolute inset-0` centered, scrim
  `token("term")` at 0.45 opacity, card `w-[420px] max-w-full`, `bg-elevated`, `sep-strong` border,
  `r-btn` (14px), `p-3`, gap 8, role `alertdialog` with localized label. Content: `paste.confirmTitle`
  (`text-subhead` 600 `ink-1`), `paste.confirmLines` (`text-caption` `ink-2`, line count),
  first-line preview box (`border-sep`, `bg-term`, `r-seg`, `px-2.5 py-2`: `paste.firstLine` label
  `text-micro` `ink-3` + first line clipped to `MAX_PASTE_PREVIEW_CHARS = 120` in mono
  `text-caption` `term-ink`, stripped of controls/bidi/zero-width/BOM via `safeText`), and
  right-aligned Cancel (`secondary sm`) / Paste (`primary sm`) buttons. The same overlay serves block
  rerun confirmation (`confirmKind: "rerun"`): title `blocks.rerunConfirmTitle`, hint
  `blocks.rerunConfirmHint`, sanitized command preview (max 4096 chars + `…`) labeled
  `blocks.rerunConfirmCommand`, Cancel / Run.
- Keyboard: Enter confirms, Esc cancels (both `when:"always", overFocused`); the pane's `Terminal` is
  `readOnly` while the dialog is open so stray keys do not reach the shell. Confirm sends the text via
  `session.pasteText` (bracketed paste keeps it in the prompt until Enter) or runs the confirmed block
  command; cancel/confirm schedules focus return for the next tick (`scheduleRefocus`) after re-checking
  state. `pasteSummary` scans at most the first 1 MiB for the line count (a lower bound beyond that)
  and sanitizes the visible first line; `requestPaste` does not overlap search or an existing confirmation.
- Search: regex mode caps each line at 2 KiB and checks a 50ms wall-clock budget every 256 lines
  (`truncated`); preview slices use surrogate-safe clipping and replace CR in place to keep offsets.
- Capability boundary / residual: NSH `Terminal` has no `onPaste` hook, so paste events injected directly
  by the platform (`app.paste()`, Edit → Paste, Shift+Insert, middle-click) bypass this confirmation;
  only the app's `mod+v` and context-menu paths are guarded.

## AI surfaces (M3 features 13–17)

The M3 surfaces extend the terminal chrome without replacing the design system: every new element reuses
`ui/Button`, `ui/IconButton`, `ui/TextField`, the icon family and the existing `--term-*`/surface tokens.

- **Block explanation (`terminal/BlockAiExplain.tsx`)**: expands inside the existing `.block` card under the
  output preview (command/output stay unchanged). Header row follows the AI explain prototype `.aih`:
  full-bleed `bg-term-brand-tint` strip with `sparkles` `term-brand` icon + `ai.explainTitle`
  (`text-caption` 600 `term-brand`) + close `IconButton sm` (`term-ghost`, label `ai.close`). When
  configured: source line `ai.onlyThisBlock ·
  <Local/Remote>` (`text-micro` `term-ink-2`); loading text
  (`ai.explainLoading`), localized error + retry (permission/endpoint/HTTP message, upstream body never shown,
  shown in constant `term-danger`), or explanation body (`text-caption` `term-ink`, wrapped, capped by
  client to `AI_MAX_TEXT_CHARS`). Action rows wrap (`flex-wrap`). Actions use `term-ghost` Copy /
  Regenerate and `term-brand` Generate fix, matching block-card actions. When
  unconfigured: guidance box (`bg-term-card`, `border-term-sep`, `r-seg`, `px-2 py-1.5`) with
  `blocks.aiUnavailable` + `ai.guideHint`; no request is sent. The same scope/source labelling and
  confirmation gate (via `PasteConfirm`) apply to AI-generated fix commands.
- **Ghost completion strip (`TerminalScreen.tsx`)**: anchored at the bottom of the pane
  (`absolute bottom-2 left-3 right-3`), `bg-elevated` + `border-sep-strong` + `r-seg` + `px-2.5 py-1.5`,
  non-interactive (`pointerEvents: "none"`) with `role="status"` and full suggestion accessibility label.
  Because TSX `Terminal` has no cell-level grid positioning, the strip sits on the bottom `terminal-surface`
  (`border-t border-term-sep bg-term-card`, full width) instead of the prototype's inline gray text in the
  input line — a documented deviation. Left: model `sparkles` icon + prefix (clipped to 200 chars,
  `font-mono` `term-ink`) + suffix (clipped to 24 chars, `font-mono` `term-ink-2`); right:
  `ghost.acceptHint` (`text-micro` `term-ink-2`). Source is mirrored in the status bar chip (`status.completionHistory` /
  `status.completionModelLocal`), not duplicated inside the strip.
- **Command palette (`terminal/Palette.tsx`)**: modal overlay over the focused pane, `absolute inset-0`
  centered with `px-3 pt-10`; scrim `token("term")` at 0.45; card `w-[640px] max-w-full` (compact `w-full`),
  `bg-elevated`, `sep` border, `r-btn` (14), `p-2`, `transition-[opacity,transform] duration-[120ms]`,
  reduced-motion class. On mobile (`isMobilePlatform()`) the overlay is `flex-col justify-end` and the card
  is a full-width bottom sheet (`rounded-t-[20px]`, `border-t border-sep`, `px-3.5 pb-3.5 pt-3`; 20px is a
  literal from `palette-mobile.html` — no radius token) with a 44px `TextField size="lg"` and 44px rows
  (`min-h-[44px] px-3 py-2`); the `mod+k` chip and `palette.navigateHint` are hidden. Top row: `TextField` with `command` icon (`fill-input`, `r-seg`,
  `autoFocus`), `mod+k` keycap chip (`r-chip`), close `IconButton sm`. List: `Scroll` `max-h-[360px]` with
  AI pinned first (the NL row stays visible even with an empty query), then section headers Commands /
  Plugins / Snippets / Tabs / Blocks (`text-micro` 600 `ink-3`; Plugins and Tabs appear only when they have
  rows, Tabs only for multiple sessions with a non-empty query); rows `rounded-(--r-seg)` with icon, title
  (`text-caption` `ink-1`), optional subtitle (`text-micro` `ink-3`), shortcut keycap (`r-chip`,
  `border-sep`, `bg-card`, `text-micro` `ink-3`); selected row `border-transparent bg-tint` (no brand
  border, per prototype), unselected row hover `bg-tint`, active `bg-fill-search`
  (`transition-colors duration-[120ms]`, reduced-motion class).
  Filtering and ranking are fuzzy (`terminal/fuzzy.ts`): every whitespace token must match within one
  candidate field (case-insensitive contiguous substring, word-start acronym such as `nwtb` → New terminal
  tab, or cross-field across separate tokens), preferring earlier/shorter matches; scattered mid-word
  coincidences are rejected; empty query keeps catalog order. Matched characters in the visible title are
  rendered as nested `Text` spans with `bg-brand-tint` tint plus theme-adaptive ink: light `text-ink-title`,
  dark `text-brand` (the prototype's brand-colored `<b>` highlight; tint + text color instead of bold to
  avoid layout jitter). Light brand on `brand-tint` is 2.4–3.1:1 (< AA 4.5:1), so light uses `ink-title`
  (≈15:1) while dark keeps brand (8–11:1); the tint fill carries the brand cue in both themes. Segment
  spans are keyed by `${index}:${hit ? "h" : "p"}` so a character flipping between plain and hit as the
  query changes rebuilds its `If` branch instead of reusing the first render's style (NSH `Each` keys
  reuse rows by key; positional index keys kept the old plain/hit branch after a query update). Tab rows
  use `SESSION_ICON` and `sessionEntryLabel`/`sessionTypeLabel` from `terminal/sessionEntry.ts` (shared
  with `MobileAppBar`), `ink-2` icon (active tab `ink-title` in light / `brand` in dark — same AA reason
  as hit text), `accessibilityState={{ selected: tabActive() }}`, `rowLabel` appending `palette.tabCurrent`,
  and the active tab carries a trailing `palette.tabCurrent` badge (`r-chip`, `bg-brand-tint`,
  `text-ink-title` in light / `text-brand` in dark, `text-micro`). Activating a tab row closes the
  palette, switches to the terminal view if needed and `selectPanel`s the tab. Tabs are a fifth scope
  alongside the spec's four-in-one input (commands / NL / blocks / snippets, `scanline-uiux/src/design_spec.md` §6)
  — a documented deviation pending spec/user ruling; they appear only when multiple sessions exist and
  the query is non-empty, after Snippets. Snippet form: `bg-card`, `border-sep`, `r-seg`, `p-2`, param fields
  `ui/TextField`, preview box `bg-term` + `border-sep` + `r-seg` `px-2.5 py-2` (label `text-micro` `ink-3`,
  command `text-caption` mono `term-ink`), inline validation `text-micro` (`ink-3` for incomplete params,
  `danger-text` for over-limit or insert refusal), primary Insert button. AI card: `bg-card` +
  `border-sep-strong` + `r-seg` + `p-2`, `sparkles` brand + title, loading/error/preview states, source
  label (`Ollama · model`), preview box `bg-term` + `border-sep` + `r-seg` `px-2.5 py-2`, Insert
  (`secondary`) and Run… (`primary`) actions, Back (`secondary`) on error/preview. Footer row: navigation
  hint (`palette.navigateHint`, `text-micro` `ink-3`) and AI/config status (`palette-footer-ai`,
  `text-micro` `ink-3`). Non-empty queries default selection to the first concrete match; otherwise the
  pinned AI row is selected. Errors use `danger-text`. Escape closes (or backs out of snippet form/error);
  Enter activates; ↑↓ move selection; focus returns to the terminal. Compact width keeps the card within the window and list scrolls.
- **AI status (`ui/StatusBar.tsx`)**: `AI: <Provider>` / `AI: <Provider> (local)` (`text-micro`
  `ink-3`, localized `status.aiProvider*`, `isLocal` from loopback endpoint) and completion source chip
  (`Completion: local history` / `local model (<Provider>)`) appear on the right after theme/status segments;
  both are outside the polite live region and update in place.
- **BYOK config (`settings/config.ts`)**: `[ai]` + `[snippets.<id>]` (plus `[snippets.<id>.defaults]`
  for `name`/`command` parameters) parsed/validated like the existing TOML; errors surface through the
  same `appConfigErrors` line (no separate settings page in M3).
- **Security/trust boundaries**: block content is untrusted in-band text (prompts wrap it as JSON
  `untrusted: true`, separate from system instructions); model output is never executed directly — fix/Run
  flows go through `PasteConfirm` and insertion gates require native shell foreground + known empty prompt
  (non-empty prompt surfaces a clear-prompt error for Rerun/Run/Insert/Fix); remote providers never receive
  automatic ghost input; endpoints/key env are provider-bound and limited to loopback or built-in official
  hosts; response bodies are bounded (128 KiB) and upstream error bodies hidden. Unix foreground detection
  uses `tcgetpgrp` plus canonical echo-off hidden prompts (`ECHO` off and `ICANON` on, covering
  `read -s` / `stty -echo` while keeping `stty -echok` readline prompts foreground). Non-canonical
  echo-off input (`read -s -n`, `/bin/sh stty -icanon -echo; read`) is not guessed from termios at the
  native layer (limitation: without a loaded OSC 133 bash integration it is indistinguishable from a
  `stty -echok` readline prompt): keyboard input during a running OSC 133 block is treated as untrusted
  stdin, resets the tracked line, and marks it for recovery; once the block ends and native foreground is confirmed,
  output processing automatically restores a known empty prompt and bumps `promptRevision` (no extra
  Enter/Ctrl+C). Windows enumerates shell child processes via Toolhelp32 (conservative for background
  jobs and enumeration failures; non-fresh cache is invalidated on PTY output; same-process hidden
  prompts like PowerShell `Read-Host -AsSecureString` remain undetected until Windows real-machine
  verification).

## Trust surfaces (M4 feature 20)

M4 trust views follow the existing design system and the HTML prototypes (`trust-approval.html`,
`trust-rules.html`, `block-detail.html`): every element reuses `ui/Button`, `ui/IconButton`, `ui/Icon`,
`ui/Menu`, `ui/TextField`, the icon family and the existing `--term-*`/surface tokens.

- **Execution approval (`terminal/ApprovalOverlay.tsx`)**: global overlay `absolute inset-0` centered at
  `pt-[110px]` (`zIndex 20`), scrim `token("term")` at 0.45; card `w-[560px]` (`w-full` compact),
  `bg-elevated`, `sep` border, `r-btn` (14), `overflow-hidden`, `boxShadow 0 24px 64px rgba(0,0,0,0.5)`,
  `role="alertdialog"` + `accessibilityLabel` title. Header strip `bg-danger/10 px-4 py-3` with `warning`
  `danger-text` icon + `text-subhead` 600 `danger-text` title (source-dependent: agent / plugin / AI). Source
  line `text-footnote` `ink-2` (`actor · session · task` or `actor · session`); command box `mx-4 my-2
  rounded-(--r-seg) border-sep bg-term px-3 py-2.5` mono `text-footnote` `term-ink`; impact preview
  `border-warning/40 bg-warning/10 px-3 py-2.5` `text-caption` `ink-1` with `approval.impact` sentence
  (irreversible notice appended by `impactPreview`); note row `text-micro` `ink-3`; action row
  `gap-2.5 px-4 py-3.5`: Allow once (`success lg`, `check` icon), Add to allowlist (`secondary lg`), Deny
  (`danger lg`, `close` icon) in three equal `flex-1` columns. Esc denies (`dismissApproval`). The terminal
  output behind stays visible; status bar shows `Approval pending — output stays visible` (`status.approvalPending`,
  warning dot + `warning-text`).
- **Allowlist rule request (`terminal/TrustRuleOverlay.tsx`)**: same overlay geometry as the execution approval
  (`absolute inset-0` centered at `pt-[110px]`, `zIndex 20`, `term` scrim at 0.45, `w-[560px]` / `w-full`
  compact, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"`). Header `bg-danger/10` with `warning`
  icon + `ruleApproval.title`; source line `Request source: plugin:<owner>` (`ruleApproval.source`); pattern in
  the same `border-sep bg-term` mono box as the approval command; scope line (`rules.scopeGlobal` /
  `rules.scopeTerminal`) with `ruleApproval.scope`; wide-match patterns show the `rules.wideMatch` warning strip
  (`border-warning/40 bg-warning/10`, `warning` icon) above the explanation box (`ruleApproval.explanation`).
  Action row has two equal columns: Add to allowlist (`success lg`, `check`) and Deny (`danger lg`, `close`);
  note `ruleApproval.note` (`text-micro ink-3`). Esc/back deny (`dismissRuleApproval`); only approval writes the
  rule and shows the allowlist toast. Removal requests (`trust.requestRuleRemoval`) reuse the same card with
  `ruleApproval.removeTitle`, `ruleApproval.removeExplanation` and `ruleApproval.removeNote`; the action row
  becomes destructive `Remove rule` (`danger lg`, `check`) and `Deny` (`secondary lg`, `close`), and only
  approval revokes the rule and shows the `Rule removed` toast.
- **Terminal write request (`terminal/TerminalWriteOverlay.tsx`)**: same overlay geometry as the other trust
  confirmations (`absolute inset-0` centered at `pt-[110px]`, `zIndex 20`, `term` scrim at 0.45, `w-[560px]` /
  `w-full` compact, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"`). Header `bg-danger/10` with
  `warning` icon + `terminalWrite.title`; source → target → optional task lines (`terminalWrite.source` /
  `terminalWrite.target` / `terminalWrite.task`, `text-footnote ink-2`, each `px-4 pb-2` row); raw input preview
  box in the same `border-sep bg-term` mono box with length label (`terminalWrite.preview`, `text-caption
  term-ink-2`, code-point count) and a `Scroll` (`max-h-[140px] min-h-0`, `terminal-write-preview-scroll`) holding
  `terminalWritePreview` (`text-footnote term-ink`, `testID="terminal-write-preview"`): injective escapes for
  literal `\`, CR/LF/TAB, controls and invisible code points; default max 256 matches the write limit so the
  whole payload is shown (worst case 2× = 512 = audit command cap) with no truncation; a danger strip
  (`border-danger/40 bg-danger/10`, `warning` icon `danger-text`, body `ink-1`, `terminalWrite.newlineWarning`)
  appears only when the text contains CR/LF; an error strip (`terminalWrite.unavailable`) appears when approval
  finds the session no longer running and disables Write to terminal; warning box (`border-warning/40
  bg-warning/10`, `terminalWrite.warning`) states approving sends the text unchanged, bypassing command approval
  and the allowlist, and that the preview escapes CR/LF/TAB/invisible characters so shown input matches sent bytes.
  Action row has two equal columns: Write to terminal (`success lg`, `check`, disabled on unavailable error) and
  Deny (`danger lg`, `close`); note `terminalWrite.note` (`text-micro ink-3`); there is no allowlist button because
  raw input can never be allowlisted. Esc/back deny (`dismissTerminalWrite`).
- **Session close request (`terminal/SessionCloseOverlay.tsx`)**: same overlay geometry as the other trust
  confirmations (`absolute inset-0` centered at `pt-[110px]`, `zIndex 20`, `term` scrim at 0.45, `w-[560px]` /
  `w-full` compact, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"`). Header `bg-danger/10` with
  `warning` icon + `sessionClose.title`; source → target → optional task lines (`sessionClose.source` /
  `sessionClose.target` / `sessionClose.task`, `text-footnote ink-2`, each `px-4 pb-2` row; source shows
  `plugin:<owner>`, target shows the session label, task shows the cleaned request task when present); an error
  strip (`sessionClose.unavailable`) appears when approval finds the session no longer open and disables Close
  session; warning box (`border-warning/40 bg-warning/10`, `sessionClose.warning`) states closing ends the session
  and its shell process (running commands terminate) and that the session closes only after explicit approval.
  Action row has two equal columns: Close session (`danger lg`, `close`, disabled on unavailable error) and Deny
  (`secondary lg`, `check`); note `sessionClose.note` (`text-micro ink-3`); there is no allowlist button because
  session close is never added to the allowlist and either choice is audited. Esc/back deny
  (`dismissSessionClose`).
- **Block delete request (`terminal/BlockDeleteOverlay.tsx`)**: same overlay geometry as the other trust
  confirmations (`absolute inset-0` centered at `pt-[110px]`, `zIndex 20`, `term` scrim at 0.45, `w-[560px]` /
  `w-full` compact, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"`). Header `bg-danger/10` with
  `warning` icon + `blockDelete.title`; source → target (`<session> · block #<id>`) → optional task lines
  (`blockDelete.source` / `blockDelete.target` / `blockDelete.task`, `text-footnote ink-2`, each `px-4 pb-2`
  row); captured command in a `border-sep bg-term` mono box with label (`blockDelete.command`, `text-micro
  term-ink-2`) and single-line sanitized command inside a bounded `Scroll` (`max-h-[140px] min-h-0`, matching the
  terminal write preview; `block-delete` `text-footnote term-ink`, canonical command sanitized by the workspace and
  clipped to 512 chars with an explicit `…` marker (matching the audit entry), `#<id>` fallback when empty); an error strip (`blockDelete.unavailable`) appears when approval
  finds the block/session gone or the block no longer finished and disables Delete block; warning box
  (`border-warning/40 bg-warning/10`, `blockDelete.warning`) states deleting removes the finished block from the
  session history so its command and output can no longer be viewed, starred or re-run. Action row has two equal
  columns: Delete block (`danger lg`, `close`, disabled on unavailable error) and Deny (`secondary lg`, `check`);
  note `blockDelete.note` (`text-micro ink-3`); there is no allowlist button because block deletion is never
  added to the allowlist and either choice is audited. Esc/back deny (`dismissBlockDelete`).
- **Local close confirmation (`terminal/CloseConfirmOverlay.tsx`)**: same overlay geometry as the other
  trust confirmations (`absolute inset-0` centered at `pt-[110px]` desktop / `pt-[72px] pb-3` compact,
  `zIndex 20`, `term` scrim at 0.45, card `w-[560px] max-h-full` desktop / `w-full h-full` compact so the
  body scrolls on short viewports, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"` +
  `accessibilityLabel` `closeConfirm.title` + `accessibilityDescription` = warning text). It reuses the
  confirmation shell but is not a trust decision: no allowlist, audit entry or extension actor is
  involved. Header `bg-danger/10` with `warning` icon (`ink-1`) + `closeConfirm.title` (`text-subhead`
  semibold `ink-title`, matching `TransportRuleOverlay` contrast); target line `closeConfirm.target`
  (`Terminal: <label>`, or `closeConfirm.targetUntitled` when the session has no title yet,
  `text-footnote ink-2`, `px-4 pb-2 pt-2.5`); body wrapped in a `Scroll` (`min-h-0 flex-1` compact /
  `flex-initial` desktop, `testID` `close-confirm-body-scroll`); optional captured command box
  (`border-sep bg-term` mono, `closeConfirm.command` label + sanitized command clipped to 120 chars with
  an explicit `…` when `commandTruncated`, `Scroll max-h-[140px] min-h-0`, hidden for foreground /
  reported-working closes without a running block); warning box (`border-warning/40 bg-warning/10`,
  `closeConfirm.warningForeground` / `warningRunning` / `warningWorking` / `warningWaiting` by `reason`);
  action row has two equal columns: Close anyway (`danger lg`, `close`, `compactTouch`) and Cancel
  (`secondary lg`, `check`, `compactTouch`); note `closeConfirm.note` (`text-micro ink-2`). Esc/back
  cancel (`dismissCloseConfirm`) and keep the session; allow (`resolveCloseConfirm("allow")`) re-checks
  that the panel/session still exist and closes the panel directly without asking again. The prompt opens
  only when the terminal panel is the last view of a running session with active work (`closeActivity()`:
  foreground child on a local PTY, running OSC 133 block, or reported `working`/`waiting-on-user` status;
  synthetic no-pid sessions and remote transports skip the foreground query), so shared/mirrored panes,
  idle terminals, tunnels, SFTP and RDP close without a prompt. Opening the prompt dismisses same-panel
  search/blocks/paste overlays and any tunnel rule form or SFTP conflict above it; while it is open a
  single `modalOpen()` predicate gates navigation, creation, search, paste, view switches, shortcuts and
  refocus (`handleBack` closes it after host credential/key, rule approval, terminal write, session
  close, block delete, AI explain and transport rule requests, and before search/palette/blocks/radar).
- **AI explain request (`terminal/AiExplainOverlay.tsx`)**: same overlay geometry as the other trust
  confirmations (`absolute inset-0` centered at `pt-[110px]` desktop / `pt-[72px] pb-3` compact, `zIndex 20`,
  `term` scrim at 0.45, `w-[560px]` desktop / `w-full h-full` compact so the body can scroll inside the
  viewport, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"` + `accessibilityDescription`
  `aiExplain.warning`). Header `shrink-0 bg-brand-tint` with `sparkles` icon (`ink-1` tone) + `aiExplain.title`
  (`text-ink-title`) for AA contrast in both themes. Body is a `Scroll` (`min-h-0 flex-1` compact, `flex-col`
  desktop): source → target (`<session> · block #<id>`) → optional task → AI provider lines (`aiExplain.source`
  / `aiExplain.target` / `aiExplain.task` / `aiExplain.providerLocal` / `aiExplain.providerRemote`,
  `text-footnote ink-2`, each `px-4 pb-2` row; source shows `plugin:<owner>`, provider states whether the
  request stays on this machine); captured command in a `border-sep bg-term` mono box with label
  (`aiExplain.command`, `text-micro term-ink-2`) inside a bounded `Scroll` (`max-h-[140px] min-h-0`, already
  sanitized and clipped to the 2000-char prompt limit by `explainBlockPreview`, `#<id>` fallback when empty);
  captured output in a matching box (`aiExplain.output`, `Scroll max-h-[120px] min-h-0`,
  `aiExplain.outputEmpty` when empty, clipped to the 4000-char prompt limit from the same shared payload); a
  truncation hint (`aiExplain.truncated`, `text-caption ink-2`, `testID="ai-explain-truncated"`) appears when
  the shared sanitize-then-clip pipeline shortened the command or output, and a task-length hint
  (`aiExplain.taskTruncated`, `testID="ai-explain-task-truncated"`) appears when `taskTruncated` is set; the preview strings equal the provider body fields byte-for-byte;
  a working strip (`role="status"` `accessibilityLiveRegion="polite"`, `border-brand/35 bg-brand-tint`,
  `aiExplain.working`) appears in place while the host-side request is in flight; an error strip
  (`role="alert"` `accessibilityLiveRegion="polite"`, `border-danger/40 bg-danger/10`, `text-ink-1`,
  `aiExplain.unavailable` or the localized `aiErrorMessage`, including `aiExplain.configChanged` when the AI
  provider or scope changed while the request was pending) appears when approval finds the block/session gone,
  `ai.explain` disabled (`aiExplain.disabled`) or the provider misconfigured; `unavailable` and any
  non-retryable error disable Explain with AI (deny and request again after a config change), while provider
  errors keep it enabled and relabel it `aiExplain.retry`; warning box (`shrink-0 border-warning/40 bg-warning/10`, `aiExplain.warning`) states
  approving sends the command and output to the configured provider and the explanation is stored on the
  block. Action row has two equal columns: Explain with AI (`success lg`, `sparkles`, busy while loading,
  disabled when unavailable or on a non-retryable error) and Deny
  (`secondary lg`, `check` idle / `close` while loading, label `aiExplain.cancel` while loading to abort the
  in-flight request); note `aiExplain.note` (`shrink-0 text-micro ink-2`); there is no allowlist button because
  AI explanation is never added to the allowlist and either choice is audited. Esc/back deny
  (`dismissAiExplain`).
- **Transport rule request (`terminal/TransportRuleOverlay.tsx`)**: same overlay geometry as the other trust
  confirmations (`absolute inset-0` centered at `pt-[110px]` desktop / `pt-[72px] pb-3` compact, `zIndex 20`,
  `term` scrim at 0.45, `w-[560px]` desktop / `w-full h-full` compact so the body can scroll inside the
  viewport, `bg-elevated`, `sep` border, `r-btn`, `role="alertdialog"` + `accessibilityDescription`
  `transportRule.warning` / `transportRule.warningGlobal`). Header `shrink-0 bg-danger/10` with `warning` icon
  (`ink-1` tone) + `transportRule.title` (`text-ink-title`) for AA contrast in both themes because saving
  a tunnel rule opens a listener on the host. Body is a `Scroll` (`min-h-0 flex-1` compact, `flex-col` desktop):
  source → destination → optional task (`transportRule.source` / `transportRule.target` /
  `transportRule.task`, `text-footnote ink-2`, each `px-4 pb-2` row; source shows `plugin:<owner>`,
  destination shows the host label or `tunnel.scopeGlobal` for the global library); a task-length hint
  (`transportRule.taskTruncated`, `text-caption ink-2`, `testID="transport-rule-task-truncated"`) appears
  when `taskTruncated` is set; a global-library request also lists the open tunnel tabs that would adopt
  the rule (`transportRule.affectedHosts` / `affectedHostConnected` / `affectedHostDisconnected`, or
  `transportRule.affectedHostsNone` when none are open, `testID="transport-rule-affected"`); the rule preview sits in a `border-sep bg-term` mono box (`mx-4 mb-2
  rounded-(--r-seg) px-3 py-2.5`, `testID="transport-rule-box"`) with label/value pairs for rule name
  (`tunnel.ruleNameLabel`), type (`tunnel.ruleKind` + localized `TUNNEL_KIND_LABEL`), and path
  (`tunnel.colPath` + `tunnel.rulePath`: an empty listen host binds loopback in every kind and renders
  `127.0.0.1` in the preview; remote automatic port `0`/empty renders `transportRule.portAuto`; dynamic
  targets render `tunnel.targetDynamic`); conditional
  warning strips inside the scroll: wildcard bind addresses (`border-warning/40 bg-warning/10`, `warning`
  icon `ink-1`, `tunnel.wildcardWarning` `text-ink-1`, `testID="transport-rule-wildcard"`) and dynamic
  SOCKS5 (`tunnel.socksUnauthNote`, `text-caption ink-2`, `testID="transport-rule-dynamic"`). Fixed below the
  scroll (always visible): an error strip (`role="alert"` `accessibilityLiveRegion="polite"`, `border-danger/40
  bg-danger/10`, `text-ink-1`, `testID="transport-rule-error"`) when approval fails (`transportRule.unavailable`
  when the host is gone, `transportRule.unavailableStore` when the vault is unavailable, `transportRule.revoked`
  when the owner's `transports.write` permission was revoked, `transportRule.hostChanged` when the host was
  renamed while the request was open, otherwise the localized tunnel rule error such as conflict or vault
  storage failure). Retryable failures (`storage`, `unavailableStore`, `hostChanged`) keep approval enabled
  with `transportRule.retry`; permanent failures disable approval until Deny; warning box
  (`shrink-0 mx-4 mb-3 border-warning/40 bg-warning/10`, `transportRule.warning` for host scope /
  `transportRule.warningGlobal` for the global library) states the rule is only saved after approval and a
  connected tunnel tab will start the forward (the global copy notes affected and later tunnel tabs adopt it).
  Action row has two equal columns: Save rule (`success lg`, `check`, busy and disabled while saving or after a
  permanent error; shows `transportRule.retry` on retryable failures) and Deny (`secondary lg`, `close`,
  disabled while saving); a wildcard listen address requires a second confirming press, turning the primary
  button into the danger `tunnel.wildcardConfirm` (armed state bound to the request state so a new request or
  a failed save re-arms it); note `transportRule.note` (`shrink-0 text-micro ink-2`); there is no allowlist
  button because tunnel rule requests are never added to the allowlist and either choice is audited. Esc/back
  deny (`dismissTransportRule`), but decisions are ignored while a vault write is in flight; removing the
  requesting owner closes the pending overlay silently.
- **Trust rules push view (`terminal/TrustRules.tsx`)**: full-content push view `absolute left-0 right-0
  top-(--captionbar-h) bottom-(--statusbar-h) bg-base` (`zIndex 15`). 44px header (`border-b border-sep px-4
  gap-2.5`): `‹ Back` (`chevron-left` `primary` + `rules.back` `text-subhead` 600 `primary`, `r-seg` hover/active
  wash), title `text-callout` 700 `ink-title`, `⋯` `MenuIconTrigger` (`ellipsis`, `rules.menu`) opening
  Export (`export`) / Restore defaults (`rerun`, disabled when empty). Body `Scroll` `px-4 pb-4`: brand guide
  strip `mt-3.5 rounded-(--r-input) border-brand/35 bg-brand-tint px-3.5 py-2.5` `text-footnote` `ink-1`;
  editor card `rounded-(--r-input) border-sep-strong bg-elevated p-3.5` with `TextField`, scope segmented
  buttons (Global / Terminal session), live validation error `danger-text` (rendered only when present),
  wide-match warning (`warning` icon + `rules.wideMatch` `warning-text`), Save (`primary`) / Cancel
  (`secondary`); rules list sorted by last hit inside one `rounded-(--r-card) border-sep bg-card` card:
  row `px-3.5 py-2` with mono pattern `text-footnote` 600 `ink-1`, meta `text-caption` `ink-3`
  (`Scope … · Source …`), hit chip (`Never hit` / `Last hit …`, `r-chip`), wide-match row `bg-danger/10`
  + `Warning` chip `danger-text` and `chevron-right`; expanded editor shows Edit/Delete and hit records
  (`rule-hit` audit events, newest first) with `clockTime` and decision; empty state `rules.empty`;
  separate Add rule card `mt-3.5 rounded-(--r-card) border border-sep bg-card` with `+ Add rule` (`plus`
  icon, `primary` label) and hint `rules.addHint`. Esc cancels an open editor first, otherwise closes the
  view. Status bar shows `Trust rules` (`status-view`) instead of the session segments. Compact: Back,
  Add row and all editor buttons keep a 44pt touch target (`min-h-[44px]`, `Button compactTouch`).
- **Block detail push view (`terminal/BlockDetail.tsx`)**: same 44px push header (`‹ Back` / `Block details ·
  <title>` truncated / `⋯` menu with Star–Unstar, Copy command, Export block, Delete) and `zIndex 15`. Body
  `Scroll`: meta chips row (status dot + `Failed · exit code 1` / `Running` / `Completed`, duration, origin
  `User input` / `Agent request` / `Natural language confirmed`, approval `Approved once · actor` /
  `Approved by allowlist · actor` / `Denied`, relative age), command box `bg-term` mono, output section
  (`bg-term`, mono `text-caption` `term-ink-2`, failure's last line `term-danger`; empty `blockDetail.noOutput`),
  AI explanation section (`sparkles` `brand` + `AI explanation` + `Only this block` chip + source
  `Ollama local` / remote, loading/error/hint/body, Regenerate button gated by `ai.explain` with a disabled
  hint when turned off; persisted `aiExplain` is shown without re-requesting), audit timeline (`blockDetail.sectionAudit`): chronological rows with `clockTime` mono
  `ink-3`, `ink-3` dot, label `text-caption` `ink-2` (Block created, Local execution / Approval recorded /
  Denied / Allowlist hit, Running / Exit code N · duration, AI explanation generated · source). Object menu
  actions: star toggle, copy sanitized command, export sanitized command+output to clipboard, delete block
  (closes detail and removes the card). Esc closes back to the drawer/terminal. Compact: Back and AI
  buttons keep a 44pt touch target.
- **Trust toast (`terminal/TrustToast.tsx`)**: bottom-right `absolute bottom-3 right-3` (`zIndex 30`),
  `rounded-(--r-input) border-sep-strong bg-elevated px-3 py-2`, shadow, `role="status"`
  `accessibilityLiveRegion="polite"`; message (`Added to allowlist` / `Rule removed` / `Rules exported to
  clipboard` / `Default rules restored`), allowlist-only Manage rules (`ghost sm`), close `IconButton xs`;
  auto-dismiss 6s.
- **Icons (`ui/Icon.tsx`, `assets/icons/*.svg`)**: `check`, `chevron-left`, `chevron-right`, `doc`, `ellipsis`,
  `export`, `shield`, `star`, `warning` — all vector SVGs in the existing 24px stroke family, no text glyphs
  or emoji.
- **Deviations (documented)**: the prototype's file-diff preview is represented by the command box + local
  impact analysis (no file-content diff yet); impact analysis classifies the command locally and does not
  resolve branch/commit counts or remote state (`git push --force` facts are not parsed); block detail chips
  omit host/cwd because the block model records neither (no SSH session layer yet); block detail lives in a
  push view rather than a routed page because TSX has no router; `zIndex` layering is fixed (push 15 /
  approval 20 / toast 30) since the design system has no z-layer tokens; desktop touch targets are
  prototype-sized (36px buttons), while compact windows raise them to ≥44pt.

## Agent surfaces (M4 feature 21)

Agent split view carries third-party CLIs only (Claude Code / Codex CLI), no built-in agent; every agent
request still passes the feature-20 trust gate. The surfaces follow the design authority
`design_spec §4 / §4.4 / §6 / §6.1` and the HTML prototypes `agent-pane.html`, `agent-radar.html`,
`agent-pane-mobile.html`; every element reuses the existing `ui` layer, icons and tokens.

- **Program status protocol (`terminal/agent.ts`)**: five states `idle` / `working` / `waiting-on-user` /
  `finished` / `failed`; OSC `9;4` progress (`0` clear, `1` normal, `2` error, `3` indeterminate, `4` warning;
  percent absent/malformed → `null`, clamped 0..100); OSC `1337;Scanline;<verb>` (`status`, `agent`, `step`,
  `ask`, `tokens`) parsed defensively, steps sanitized and capped (200 chars × 50), tokens 1..1e9 with a
  local-day counter. `blocks.ts` records `progress` and `programStatus` on the active block; `session.ts`
  exposes `reportProtocol` as a trusted host-hook channel that feeds the same display state and counters
  (`ask` still goes through `workspace.requestApproval`).
- **OSC 7501 Program Status (`terminal/agent.ts`)**: defensive parser for `ESC ] 7501 ; key=value:... BEL/ST`
  (≤4096 UTF-8 bytes; `?` query answered with the fixed whitelist reply in the same terminator only
  from the in-band pipeline, only when a foreground program—not the shell prompt—owns the PTY, rate
  limited to 8 replies/s; the reply invalidates the tracked prompt line),
  a 256-record id tree (`clear` removes subtrees, prompt drops working/blocked, seen drops done, summary
  ranks blocked > error > working > done > idle with `/`-inherited app), mapped to the five states.
  `blocks.ts` records `programApp/programTitle/programMessage/programKind` (running blocks only) plus
  working → normal / blocked → warning progress; `session.ts` tracks `programSummary` and a status owner so
  a later program `clear` never overrides a `StatusBar`/agent protocol status. `workspace.agentSummaries`
  emits `source: "program"` rows (app name or localized `program.unnamed`, kind label + message/percent)
  when no agent pane or pending approval owns the session; program rows never open the agent pane and the
  status bar says `<N> program waiting on you` when only programs wait. Block cards (`block-program-<id>`)
  and block detail (`block-detail-program`) show the sanitized program line; the tab progress falls back to
  the program summary when no running block reports progress.
- **Agent pane (`terminal/AgentPane.tsx`)**: opened by `Ctrl+Shift+A` (`mod+shift+a`), the toolbar `sparkles`
  toggle, or the command palette (`palette.cmd.agentPane`). Regular: a right split pane `w-[380px]`
  (`border-l border-sep bg-card`) inside the terminal view, re-splittable as a special pane; compact:
  full-cover `absolute inset-0` (`zIndex 10`) over `DockArea` with a 56px header and a `‹ Close` back
  button (`agent-back`, `min-h-[44px]`) that returns to the terminal in one step; Esc also closes the cover
  when no global approval is pending; switching tabs keeps the
  pane state because `agentPaneOpen` lives on the session. Header: `sparkles` brand 14 + `agent · <CLI>`
  (`text-caption` 600 `ink-1`) + grow + `⋯` menu (`agent-menu`: switch Claude Code / Codex CLI with check
  on the active preset, disabled while an approval is pending; close pane) + close `IconButton`
  (`agent-close`). Step stream `Scroll` (`agent-steps`): empty state `agent.empty` (`ink-3`); `done` rows
  use `play` + `success-text`; `note` rows use `clock` + `warning`; pending row `clock warning` +
  `Request to run:` + mono 600 command (`agent-pending-command`) + `— waiting for approval`; inline approval
  card (`agent-approval-card`): `term-card` + `term-sep`, warning dot + `Approval request`, sanitized
  command in mono (`agent-approval-command`), and for in-band requests a warning row (`warning` 14 +
  `approval.selfReported`, `agent-approval-self-reported`), `Allow` (`bg-success/15 text-success-text`, 14% chip,
  `agent-allow`) and `Deny` (`border-term-sep`, `agent-deny`) chip buttons (`min-h-[44px]` compact, 28px
  regular). Bottom input: `TextField size="md"` (38px, `r-input` 9px, `p-2.5` footer) with placeholder
  `Tell the agent…`; submit goes through `workspace.requestAgentInstruction` (trust gate), draft clears on
  success and on session change, steps follow the scroll end on growth.
- **Status bar Agent segment (`ui/StatusBar.tsx`)**: rendered only with agent/program activity; `role="button"`
  `status-agent`; waiting → warning dot + `Agent N waiting for approval` (`text-warning-text`; program-only
  waiting → `N program waiting on you`), active pane → `agent:<CLI>`, else `Agent N`; hover `bg-tint`,
  active `bg-fill-search`; opens/closes the radar.
- **Agent activity radar (`terminal/AgentRadar.tsx`)**: anchored `absolute right-3.5 bottom-10 w-[340px]`
  (`left-3 right-3` compact), `zIndex 18`, `bg-elevated`, `border border-brand/40`, `rounded-(--r-input)`,
  `px-3.5 py-2.5`, `boxShadow 0 12px 40px rgba(0,0,0,0.45)` (prototype shadow — DESIGN deviation). Header:
  `sparkles` brand + `Agent activity` + grow + `N sessions · N agents` (`text-micro ink-3`, agents counted
  as distinct `agentId`s). Rows
  (`role="button"`, `agent-radar-row-<sid>`, `py-[7px] border-b border-sep-row hover:bg-tint
  active:bg-fill-search`): 8px dot (`working` primary / `waiting-on-user` warning / `finished` success /
  `failed` danger / `idle` ink-3), name semibold + ` · <session>` (`text-micro ink-3`), latest action
  `text-micro ink-3` (waiting with a command shows `Waiting for approval: <cmd>`), and a five-state chip
  (`bg-primary/15 text-primary`, `bg-warning/15 text-warning-text`, `bg-success/15 text-success-text`,
  `bg-danger/15 text-danger-text`, idle `bg-fill-search text-ink-2`). Empty state `agent.radarEmpty`.
  Footer: `Today <tokens> tokens` + grow + `Manage rules ›` (compact `min-h-[44px]`; closes radar, opens
  `TrustRules`). Esc closes
  unless a global approval is pending; selecting a row jumps to the session/pane (`jumpToAgent`).
- **Tab badge and progress dual anchor (`TerminalScreen.tsx`)**: `SessionTab` root is `relative
  self-stretch`; a 2px `Progress` (`tab-progress-<panel>`) is anchored to the bottom edge (`absolute
  bottom-0 left-1 right-1`) and mirrors the latest running block's OSC `9;4` progress on the same-session
  tab (determinate width; indeterminate `w-1/2` + `pulse`, including a running block with
  `programStatus === "working"` and no OSC 9;4). The pane toolbar toggle uses `agent.menuClose` when open
  and `palette.cmd.agentPane` when closed. Tab badge (`tab-badge-<panel>`): pending
  approval or `agent.awaiting` → `waiting-on-user` brand dot with `pulse` 1.4s; otherwise `failed` →
  `danger` dot. The pane toolbar adds the `sparkles` agent toggle (`agent-toggle-<panel>`, label
  `palette.cmd.agentPane`, `selected` reflects the pane state).
- **Block drawer extensions (`BlocksPanel.tsx`)**: running block cards render a `Progress`
  (`block-progress-<id>`) under the header (determinate/indeterminate with the same `working` fallback,
  `term-sep` track; pulse disabled by `reduceMotion()`), and a `text-micro term-ink-2` OSC 7501 program line
  (`block-program-<id>`, `app · title · kind — message`) above it; block detail shows the same metadata as
  a chip (`block-detail-program`); the header has a
  five-state filter menu (`blocks-filter-<panel>`, All + five states with check on the selected item,
  `blocks-filter-label-<panel>`), and an empty filtered state (`blocks.emptyFilter`).
- **Trust gate integration**: `ApprovalRequest` carries `surface: "global" | "inline"` and
  `agentSessionId`; inline only when `inline && !irreversible && pane open on that agent session's panel`.
  Dangerous commands or a closed/switched pane escalate to the global overlay (`escalateInlineApproval`);
  `hasGlobalApproval()` gates terminal input, navigation and overlays. Inline cards do not block the
  terminal. Allow / allowlist / deny all settle the agent ask and record audit events. In-band OSC
  `agent-ask` carries `channel: "in-band"` and never auto-runs an allowlist rule—it always opens an
  approval—and its audit events keep `channel` (the block-detail timeline adds a localized "Untrusted
  in-band terminal request" line); host-hook asks keep the allowlist shortcut. Pane input and protocol
  `ask` go through `requestApproval` (documented limitation: requires `commandGate === "ok"`, so a
  third-party CLI holding the foreground PTY cannot inject asks until the shell prompt is idle; see
  README/GTD).
- **Deviations / mapping (documented)**: compact cover overlays the whole `DockArea` including the tab strip
  (on Android the bottom Tab Bar is outside the cover, so "Tab Bar stays" maps to preserving session/pane
  state + one-step back); radar and inline card shadow values come from the prototype rgba (no shadow token); agent state
  and today's token counter are in-memory per workspace (not persisted), and radar scope is current
  workspace sessions; the design's mobile OS notification is deferred; in-band `status`/`agent`/`step`/`tokens`
  share display state with the trusted host hook, so terminal output can spoof those hints (asks still
  require approval; the daily token total is capped at 1e9) and is never trusted for execution.

## Motion inventory — M1 terminal shell + M2 tabs/panes/search/blocks + M3 AI surfaces + M4 trust + agent surfaces + activity rail views

| Change | Motion | Tokens / reduced motion |
| --- | --- | --- |
| Button / IconButton hover | Background transition for washes; opacity 90% for `primary`/`danger` fills | `transition-[background-color,border-color,opacity,transform]`, `duration-[120ms]`, NSH default `ease-between`; `motion-reduce:transition-none` |
| Tab hover / selection | Background, text and border color crossfade on the tab chip | `transition-[background-color,color,border-color]`, `duration-[120ms]`, NSH default `ease-between`; `motion-reduce:transition-none` |
| Split handle hover / drag | Handle thumb (`3×38`, `r-2px`, `chevron`) fades in on group hover/active; drag resizes panes live through `DockArea` | `transition-opacity`, `duration-[120ms]`; `motion-reduce:transition-none` |
| Pane focus change | Focus border and unfocused cursor dim swap in place; no transition (matches the instant focus ring of controls) | instant; `If` binding + `opacity-35` class |
| Tab / pane add, close, merge, split | Instant layout reflow through `DockArea` (controlled layout swap); sessions keep their state; compact switches the visible group on focus | no motion; reduced motion unaffected |
| Pane menu open / close | `nsh/base` Menu popup transition, anchored to the toolbar trigger; `ui/Menu` adds opacity/transform fade-in | popup `transition-[opacity,transform] duration-[120ms]` with NSH default `ease-between`; `motion-reduce:transition-none` |
| Search overlay open / close | Overlay appears/disappears in place at the pane's top-right; focus moves into the field on open and returns to the terminal on close | instant; no transition (`If` mount/unmount); reduced motion unaffected |
| Search query edit | Count, preview row, invalid/no-match message and status segment swap in place; field text and caret are native Input | instant text bindings; no transition; 60ms refresh debounce is scheduling, not motion |
| `Aa` / `.*` toggle | Button variant swaps `ghost` ↔ `primary` and `selected` state; same transitions as `Button` | `Button` transition list (`duration-[120ms]`, reduced-motion honored) |
| Search prev / next | Match index, count, line preview and status segment swap in place; no transition | instant; `stepMatch` wraps |
| Button / IconButton press | Scale to 0.95; `primary`/`danger` dim to 80%; `secondary` switches to `fill-search`; `outline`/`ghost` use hover wash | same narrow transition list + scale; `motion-reduce:transition-none motion-reduce:active:scale-100` |
| Button / IconButton focus | 2px `primary` focus-visible ring with 2px `base` offset; appears at once because box-shadow is outside the transition list | instant; no transition |
| Button / IconButton disabled | Opacity 40%, presses blocked (`disabled` set when `busy` too) | static state |
| Status dot state change (`starting` → `running` → `exited`/`failed`) | Color crossfade on the dot; label changes in place and is announced by the polite live region (dot + label + detail only) | `duration-[120ms]`; `motion-reduce:transition-none` |
| Status detail / PID / size / theme text | Instant update (reported values, updates on resize/exit); outside the live region so they do not re-announce | no motion |
| Compact ↔ regular layout | Subtitle, PID and theme label appear/disappear with the resize; no transition (layout reflow only) | instant; `horizontalSizeClass` binding |
| Language change (`setLocale`) | Status label, exit code, PID and accessible names swap in place; the live region re-announces the label | no motion; `t()` is reactive |
| Long subtitle / error detail | Single-line ellipsis (`truncate`), width constrained by `flex: 1; minWidth: 0` | static |
| Block drawer open / close | Drawer appears/disappears in place over the pane's right side (or full width when compact); focus stays on the terminal | instant; no transition (`If` mount/unmount); reduced motion unaffected |
| Block card appear / update | New card appended at the list end (follow-scroll to end); meta/dot/action enabled state swap in place as blocks stream (80ms revision throttle) | instant bindings; no transition; `Each` keyed by block id |
| Block card actions | `term-ghost` / `term-brand` buttons share `Button` hover/press/focus transitions | same `Button` transition list (`duration-[120ms]`, reduced-motion honored) |
| Rerun confirmation open / close | Overlay appears/disappears in place over the pane (`If` mount/unmount); drawer stays behind until confirm; Terminal read-only while open | instant; no transition; reduced motion unaffected |
| Paste confirmation open / close | Modal card over dimmed scrim appears/disappears in place; Terminal becomes read-only while open | instant; no transition (`If` mount/unmount); scrim `token("term")` at 0.45 |
| Paste confirm buttons | Cancel (`secondary`) / Paste (`primary`) share `Button` hover/press/focus transitions | same `Button` transition list |
| Terminal cursor | Theme-family `crtCursorSpec`: block cursor colored from the identity slot (phosphor `ansi-2`, amber `ansi-3`, ice `ansi-6` via `cursorClass`), native blink while focused; unfocused pane dims to 35% | `cursorBlink`; Terminal disables blink under reduced motion |
| Terminal surface | `px-3 py-2` inset inside `bg-term`; fills remaining height | static layout |
| CRT scanline overlay | `scanlines` on renders the static 1px/3px repeating gradient over the terminal surface; live config toggle mounts/unmounts the layer in place | static; no animation (`If` mount/unmount); `pointerEvents: none`; reduced motion unaffected |
| CRT theme change (phosphor/amber/ice) | Whole-app palette swap (`setTheme` with full `theme.json` merge); status label updates in place | no motion; instant recolor |
| Config reload (font/size/line-height/theme) | Terminal reflows and PTY resizes on the next layout; scrollback capacity stays until next mount | instant; no session restart |
| Selection copy / context-menu paste | Clipboard write on release; bracketed paste text enters at the cursor | no motion; terminal owns selection and cursor |
| Window resize | Terminal reflows to its layout size and `onResize` resizes the PTY; no animation | — |
| Title bar | Static; window dragging handled by the platform | — |
| AI explanation expand / collapse | Panel mounts/unmounts inside the block card; the card reflows in place; only the last card follows the drawer scroll end | instant (`If` + `onLayout`); inner buttons share `Button` transitions; reduced motion unaffected |
| AI explain loading / done / error | Text, source line, error color and action rows swap in place; no crossfade | instant bindings; action buttons share `Button` transitions |
| Ghost strip appear / dismiss | Full-width bottom strip appears/disappears in place as the tracked line changes; no layout animation | instant (`If`); pointer-events none; reduced motion unaffected |
| Command palette open / close | Overlay and card mount/unmount in place; card carries opacity/transform transition (on mobile the sheet mounts bottom-anchored full width) | `transition-[opacity,transform] duration-[120ms]`, NSH default `ease-between`; `motion-reduce:transition-none` |
| Command palette row hover / selection | Background color crossfade on hover and selection; AI pinned row moves none | `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Command palette AI request states | Loading, preview card and error text swap in place; buttons share `Button` transitions | instant bindings; no transition |
| AI status bar chips | Provider/completion source text updates in place outside the live region | instant; no transition |
| Snippet form open / close | Form replaces the list in place; parameter fields are native inputs | instant (`If`); no transition |
| Approval overlay open / close | Global overlay and card mount/unmount in place over the dimmed terminal; status bar swaps to the approval-pending segment | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions |
| Approval choice (allow / allowlist / deny) | Overlay disappears; allowed command runs behind; allowlist shows the trust toast bottom-right | instant; toast appears in place (no slide); buttons share `Button` transitions |
| Trust rule approval overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; wide-match warning strip swaps in place with the request; approve adds or revokes the rule and shows the trust toast, deny/Esc/back closes without changing rules | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| Terminal write request overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; newline/error strips swap in place with the request state; approve writes the raw input only while the session runs, deny/Esc/back closes without writing | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| Session close request overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; error strip swaps in place when the session is gone; approve closes the session only while it is still open, deny/Esc/back closes without closing | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| Local close confirmation overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; the command box appears only when a running block supplied a command; warning text and `accessibilityDescription` swap in place with the reason (`foreground`/`running`/`working`/`waiting`); Close anyway closes the panel directly and Cancel/Esc/back dismisses without closing | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| Block delete request overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; error strip swaps in place when the block/session is gone or no longer finished; approve deletes the block only while it is still finished, deny/Esc/back closes without deleting | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| AI explain request overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; task/command/output truncation hints and working/error strips swap in place while the host-side request runs or fails; approve starts the host AI request and closes once the explanation is stored (or keeps the overlay with a localized error and a `Retry` label for retry; a config change while pending shows `aiExplain.configChanged` and disables approval), deny/Esc/back closes without sending, and the Deny button swaps to `Cancel request` with a `close` icon while an approved call is in flight | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| Tunnel rule request overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal; wildcard/dynamic/affected-hosts strips and task/error strips swap in place with the request state; approve saves the rule, closes the overlay and starts the forward; deny/Esc/back record a deny; wildcard first press swaps the primary action to the danger confirm label in place; retryable errors swap the label to Retry and keep the card open | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; `motion-reduce:transition-none` |
| Host key overlay open / close / decision | Global overlay and card mount/unmount in place over the dimmed terminal (zIndex 21); new vs changed key swaps title, fingerprint card and action rows in place; remember/update/reject closes the overlay and records the decision | instant (`If` mount/unmount); scrim `term` at 0.45; buttons share `Button` transitions; reduced motion unaffected |
| Host credential overlay open / close / error | Global overlay and card mount/unmount in place (zIndex 22); password vs passphrase swaps title/label/note/placeholder in place; wrong passphrase shows the error line and keeps the mask focused; submit/cancel/Esc/back closes it | instant (`If` mount/unmount); scrim `term` at 0.45; inputs are native; buttons share `Button` transitions; reduced motion unaffected |
| Host library connect pending / error strip | Connect clears the previous error; the error strip mounts in place at the list end and Dismiss removes it; Connect disables while pending or unavailable | instant (`If` bindings); strip/button hover/active `transition-colors`/`transition-opacity duration-[120ms]`; `motion-reduce:transition-none` |
| Trust rules push view open / close | Push view covers the content area between caption and status bars in place; status bar swaps to `Trust rules` | instant (`If` mount/unmount); Back/row hover/active washes `transition-colors duration-[120ms]`, `motion-reduce:transition-none` |
| Trust rule editor open / close | Editor card mounts above the list (new) or replaces the row (edit); validation error and wide-match warning swap in place | instant; inputs are native; buttons share `Button` transitions |
| Trust rule hit records expand / collapse | Hit list unfolds under the row; `Each` keyed by event id | instant; no transition |
| Block detail push view open / close | Push view covers the content area in place; status bar swaps to `Block details` | instant (`If` mount/unmount); Back/row hover washes `duration-[120ms]` |
| Block detail AI explanation generate | Hint/loading/error/body swap in place; Regenerate shares `Button` transitions | instant bindings; no transition |
| Trust toast show / dismiss | Bottom-right toast appears/disappears in place; allowlist toast carries Manage rules | instant (`If`); 6s timer; buttons share `Button` transitions |
| Agent pane open / close | Regular: right 380px split pane mounts/unmounts beside the terminal (terminal reflows); compact: full-cover layer mounts/unmounts over the terminal | instant (`If`); compact cover `zIndex 10`; buttons share `Button` transitions; reduced motion unaffected |
| Agent CLI preset switch | Title, step stream (cleared) and pending state swap in place; menu closes | instant bindings; menu popup transition as `Menu` |
| Agent step stream growth | New step rows append and the list scrolls to the end; pending row and inline card mount/unmount in place | instant (`Each` keyed by step id); reduced motion unaffected |
| Agent inline approval card | Card mounts/unmounts inside the pane; Allow/Deny chips share `Button`-like hover/active transitions; allow/deny closes the card and updates the step stream | instant (`If`); `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Agent radar open / close | Floating panel appears/disappears in place above the status bar; Esc closes unless a global approval is pending | instant (`If`); no transition; reduced motion unaffected |
| Agent radar row hover / press | Row background wash on hover and press | `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Status bar Agent segment | Label (`Agent N waiting`, `agent:<CLI>`, `Agent N`) and dot color swap in place outside the live region | instant binding; hover/active wash `duration-[120ms]` |
| Tab five-state badge | `waiting-on-user` brand dot pulses while waiting (approval or agent ask); `failed` shows a static danger dot | `animationName: "pulse"` 1.4s infinite, set to `"none"` when `reduceMotion()` is true |
| Tab / block progress bar | OSC `9;4` or OSC 7501 progress on the running block, its session tab (summary fallback) and card: determinate width updates in place; indeterminate half-width bar pulses | determinate binding; indeterminate `w-1/2` + `animationName: "pulse"` (`"none"` under `reduceMotion()`) |
| Block drawer status filter | Filter menu opens from the header; selecting a state filters cards and swaps the empty state/label in place | `Menu` popup transition; instant list binding |
| Agent pane compact back | `‹ Close` or Esc returns to the terminal in one step; header and cover unmount | instant (`If`); `min-h-[44px]` compact target |
| Activity rail item hover / selection / press | Background and opacity crossfade between inactive (transparent/`ink-3`) and active (`bg-tint`/primary); press scales the 36px target to 0.95 | `transition-[background-color,opacity] duration-[120ms]`, NSH default `ease-between`, `active:scale-95`; `motion-reduce:transition-none motion-reduce:active:scale-100` |
| Activity rail view switch | Whole view mounts/unmounts in place over the always-mounted terminal workspace (terminal hidden via `visibility: hidden`); status bar title swaps; focus moves to the view on open and back to the terminal on Esc/rail | instant (`If` mount/unmount); reduced motion unaffected; push views (`BlockDetail`/`TrustRules`) and floating overlays follow `chromeInsets()` (rail/caption/status on desktop; app bar + status bar + Tab Bar on Android) |
| Mobile app bar | 56px app bar replaces the caption bar on Android; session/group title and back button update in place; no drag or caption controls | instant (`If` bindings); menus use `Menu` popup transition |
| Mobile Tab Bar item hover / selection / press | Same destinations as the rail (shared `RAIL_ITEMS`); icon and 11px/600 label crossfade inactive (`ink-3`) ↔ active (`primary`); press scales the 64px item to 0.95 | `transition-[color,opacity] duration-[120ms]`, NSH default `ease-between`, `active:scale-95`; `motion-reduce:transition-none motion-reduce:active:scale-100` |
| Mobile app bar menus | Sessions drawer and pane/split menu open as bottom sheets (`Menu` compact auto); rows are 44px; selecting closes the sheet and switches session/pane in place | `Menu` popup transition; instant view/geometry binding; reduced motion unaffected |
| Mobile touch key bar | 34px bar above the status bar + Tab Bar; 33×26 caps crossfade inactive (`bg-fill-input`/`ink-2`) ↔ armed Ctrl (`border-brand/45 bg-brand-tint text-brand`); press scales the cap to 0.95 | `transition-[background-color,color,border-color,transform] duration-[120ms]`, `active:scale-95`; `motion-reduce:transition-none motion-reduce:active:scale-100` |
| Mobile key set editor open / close | Push view covers the content area between the app bar and status/Tab bars in place; long-press on the key bar or the settings terminal row opens it; Back or app-bar back closes it | instant (`If` mount/unmount); app bar title/back bindings swap in place; rows and save button hover/active `transition-colors`/`transition-opacity duration-[120ms]`; `motion-reduce:transition-none` |
| Mobile key set presets / preview / key rows | Preset tabs crossfade active (`bg-brand-tint`/`text-brand`) ↔ inactive (`text-ink-2`/`hover:bg-tint`); preview caps and rows reflow in place on preset/remove/add/drop; add panel mounts below the add row; save status swaps error → saving → saved in place | preset/button `transition-[background-color,color] duration-[120ms]`; instant `Each`/`If` bindings; `motion-reduce:transition-none` |
| Mobile key set drag reorder | Row drag carries the key id and drops before the target row; order updates in place | native drag (`dragValue`/`canDrop`/`onDrop`); instant list binding; no custom animation |
| Mobile double-tap Tab pop | Double-tap on the active Tab pops one push layer (keybar editor → block detail → trust rules → settings group) without leaving the current view; app bar title/back swap in place | instant (`If` bindings); Tab item hover/selection `transition-[background-color,opacity] duration-[120ms]`, `active:scale-95`; `motion-reduce:transition-none` |
| Mobile edge swipe back / Android back | Left-edge drag (≥64px) or system back unwinds one layer at a time (overlays → push stack); no transition animation | instant (`If` mount/unmount); reduced motion unaffected |
| Mobile pinch font step | Two-finger pinch crosses 1.15 / 0.85 thresholds to step terminal font size one step (clamped 6..72, step -4..+8); grid reflows in place | instant size binding; no animation |
| Mobile history selection mode | Long-press on a mobile history card enters selection mode: selection bar mounts below filters, checkboxes and count/selected border update in place, Copy exits selection after copying | instant (`If` bindings); card body hover/active `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Mobile key bar auto-hide on hardware keyboard | Key bar unmounts when the last input modality is keyboard with no soft keyboard; first touch remounts it; FABs/terminal reclaim the 34px | instant (`If` mount/unmount); reduced motion unaffected |
| Mobile FABs | 52px new-session FAB and palette ball sit bottom-right above the key bar; hover wash and press scale | `transition-[background-color,opacity,transform] duration-[120ms]`, `active:scale-95`; `motion-reduce:transition-none motion-reduce:active:scale-100` |
| Mobile settings group push | Group list row mounts detail Scroll in place; app bar title swaps to the group name and shows the back button | instant (`If` bindings); row hover/active `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Mobile history chips / card actions | Compact filter chips and card Copy/Details use 44px touch targets; results update in place | instant bindings; `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Block history search / filters | Query text, result cards, counts and empty/no-results states swap in place; filter chips and session menu selection update in place | instant bindings; chip hover `transition-colors duration-[120ms]`, `motion-reduce:transition-none`; `Menu` popup transition |
| Block history card hover / press | Card body background wash on hover and active press | `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| Settings view | Destination mounts in place; settings values update live on config reload; buttons share `Button` transitions | instant (`If`); no enter transition; reduced motion unaffected |
| Hosts / Keys library (feature 26) | Destination mounts in place; `Hosts` / `Keys` tab selection crossfades (`bg-tint`/`primary`); search filters groups and key rows in place; the `＋` object menu opens as a `Menu` popup (new host / import hosts; generate key / import key / new identity / reference agent key enabled); row cards update in place after saves; the agent group card is a pressable row that pushes the agent-key page and shows the registered count | tab/row/chip `transition-colors duration-[120ms]`, row hover/active wash (`hover:bg-tint active:bg-fill-search`), `motion-reduce:transition-none`; `Menu` popup transition; instant (`If`/`Each`) list bindings |
| Host / key push pages | `HostEditPage`, `KeygenPage`, `ImportKeyPage` and `KeyDetailPage` cover the content area in place; desktop mounts a 44px push header (Back + title + ⋯) while mobile uses the app bar title/back; status bar swaps to the view title | instant (`If` mount/unmount); Back/row/menu item hover/active `transition-colors duration-[120ms]`, `motion-reduce:transition-none`; buttons share `Button` transitions |
| Key generation states | Algorithm rows crossfade selected (`border-brand bg-brand-tint`) ↔ unselected; passphrase switch mounts/unmounts the passphrase field; Generate swaps idle → busy (`keygen-busy`) → result card (`keygen-saved`, fingerprint, public key) or inline error in place | `transition-[background-color,border-color] duration-[120ms]` on algorithm rows; instant `If` bindings; copy button uses `Button` transitions |
| Key detail actions | Public key copy swaps the button label to `Copied` for 1.6s; referenced keys keep Delete disabled with the referencing hosts/identities listed; inline rename and delete confirmation update in place | instant bindings; `copied` timer clears on unmount; confirm buttons share `Button` transitions |
| Host edit object menu / delete confirm | ⋯ menu opens as a `Menu` popup (Connect disabled, Duplicate, Delete); Delete mounts the inline confirmation card above the form | `Menu` popup transition; instant (`If` mount/unmount); confirm buttons share `Button` transitions |
| Mobile hosts / keys | Library uses the 52px FAB: Hosts opens the new-host push page; Keys opens the key-source `Menu` popup (generate key / import key file / new identity / reference agent key), mirroring the desktop `＋` menu; push pages take over the app bar title and back button (Back pops to the library, Android system back does the same); desktop push headers are hidden | instant (`If` bindings); FAB hover/active wash and press scale as other FABs; `Menu` popup transition; `motion-reduce:transition-none` |
| Host import preview (feature 26 B/D) | Push page mounts in place; scan state swaps "Scanning ~/.ssh…" → ~/.ssh summary/counts plus PuTTY/MobaXterm/SecureCRT rows (each showing detected host count, read error, unavailable or unsupported honestly) and preview sections merged across all sources; conflict rows expand their Keep both / Merge group segmented control when not skipped; key include switches and pending-conflict warning/CTA enabled state update in place; Rescan re-runs the scan and updates counts | instant (`If`/`Each`) bindings; row/chip/button hover/active `transition-colors duration-[120ms]`; segmented option `Button` transitions; `motion-reduce:transition-none` |
| Identity edit page (feature 26 B) | Push page mounts in place; key/agent segmented selection crossfades and the key select mounts/unmounts with the auth choice; save/delete errors, inline delete confirmation and reference list update in place | instant (`If`/`Each`) bindings; segmented/select/button transitions `duration-[120ms]`; `motion-reduce:transition-none` |
| Host edit key-library jump (feature 26 D) | At most one jump control shows per authentication state ("Open key library" beside the key select; "Reference agent key" on the agent method row); jumping unmounts the host form and mounts the library with a tinted return banner; returning remounts the host form with the draft values restored; switching tabs or leaving the view dismisses the banner and clears the draft | instant (`If` bindings); banner/button hover/active `transition-colors duration-[120ms]`, `motion-reduce:transition-none` |
| Agent key reference page (feature 26 D) | Push page mounts in place; the live card swaps "Reading keys from the local SSH agent…" → rows (label, algorithm · short fingerprint, Reference button) or the honest unavailable/timeout error with Rescan, or the empty-agent note; referencing a key swaps its button for a Registered chip and appends a row to the registered card; Reference all disables once every live key is registered; Remove deletes a row and re-enables its Reference button | instant (`If`/`Each`) bindings; row/chip/button hover/active `transition-colors duration-[120ms]`, `motion-reduce:transition-none`; `Menu` popup transition for the entry |
| Import key file page (feature 26 D) | Push page mounts in place; the file card swaps "No file selected yet." ↔ picked file name + algorithm/fingerprint meta and "Choose file…" ↔ "Choose another…"; the name/public-key card mounts once a key parses; picker busy, save busy ("Importing…"), inline error and CTA enabled state update in place; Save pushes the key detail page | instant (`If`/`Each`) bindings; file/name/error/CTA via `Button` transitions (`duration-[120ms]`, `motion-reduce:transition-none`); `Picker` system dialog is native and not animated by the app |
| Desktop settings group nav | 200px left nav rows crossfade inactive (`text-ink-2`/`hover:bg-tint`) ↔ selected (`bg-tint`/`text-primary`/semibold); the right pane swaps group cards in place with the heading binding | `transition-colors duration-[120ms]` on nav rows; instant (`If`) group content; `motion-reduce:transition-none` |
| Composition diagnostics export (feature 29) | About → Diagnostics `Copy composition report` row copies the bounded `scanline-composition-report` JSON (profile layers, service providers, event subscribers, contributions, extension states, recent plugin errors) through `workspace.exportCompositionDiagnostics()`; the inline status line swaps to `Composition report copied to clipboard` (or the failure line) in place; no setting values, secrets, commands or output are included | no new motion; row shares `SettingButtonRow` hover/active `transition-colors duration-[120ms]`; status text instant (`If`); `motion-reduce:transition-none` |
| Settings field editing (all nine groups) | Theme rows (driven by the public registry `workspace.themeList()`, including extension themes when loaded), switches, segmented controls, selects, text fields and shortcut recorder update the live app in place after `saveConfig` (`theme`/`colorScheme`/terminal/AI/`[keys]` write back to `scanline.toml`); the inline `Saving…`/`Saved` status swaps in place and clears after 1.8s; validation errors (AI, shortcut invalid/reserved/conflict, save failure) appear/disappear in place | theme row and nav-row hover/active washes `transition-colors duration-[120ms]`, theme preview block uses the theme palette; `Switch`/`Segmented`/`Select`/`ShortcutInput` share `Button` transitions (`duration-[120ms]`, `motion-reduce:transition-none`); status/error text instant (`If`) |
| Theme editor & import (Nex suggestion 4) | The root-level `ThemeEditorOverlay` mounts over the whole window for create / edit / import: header + scrollable preview (prompt in chosen accent, sample ANSI/256/truecolor rows, cursor slot block, 16 swatches, scanline overlay) + name, background/ANSI color fields, accent/cursor `Select`s, error alert, optional inline delete confirmation and Cancel/Save footer; import parses the picked file then opens the editor in import mode (nothing stored or applied until Save); Escape cancels delete confirmation before closing; Android back pops confirmation then editor and returns to the Appearance group; compact uses full-height card with 44px fields/selects and rows | instant (`If`/`Each`) mount/unmount and preview/binding updates; theme rows and create/import rows `transition-colors duration-[120ms]`; `Switch`/`Segmented`/`Select`/`TextField`/`Button`/`IconButton` share `Button` transitions (`duration-[120ms]`, `motion-reduce:transition-none`); error/warning banners and delete confirmation swap instant (`If`, live regions) |
| Plugin-contributed settings (feature 29) | The Plugins group reads `kernel.snapshot()` / `listSettingDefs()` and renders contributed toggle/select/text/secret rows in a `Plugin settings` group with label/description/placeholder/option text resolved through `localizedSettingText` for the active `locale()`; toggle/select write the owner's kernel namespace immediately and persist through `pluginSettingSave` into `scanline.toml` `[plugin_settings."<owner>"]`; text keeps a draft with `Apply` disabled while unchanged (Enter also applies); external writes discard a stale draft (even if the stored value later returns to the old text) and show the stored value; secret uses a masked write-only field that always renders empty, clears after Apply, is never persisted or hydrated once declared secret (a late secret declaration scrubs a previously hydrated text value and drops the in-memory file mirror; the on-disk value is left untouched; hint notes memory only), and rejects cross-owner API writes via the bound `apiFor(owner)` facade; write failures turn the row hint into a localized error and clear on edit or value change; a failed `scanline.toml` save shows a warning block above the owner list that clears on the next successful save; disposing a contribution removes its row without erasing persisted values | no new motion; `Switch`/`Select`/`TextField`/`Button` transitions (`duration-[120ms]`, `motion-reduce:transition-none`); row/hint/warning swaps instant (`If`/`Each` bindings); Android text fields use the `lg` 44px control and `compactTouch` Apply |
| Plugin management (feature 29) | The Plugins group reads `ExtensionControl.list()` and renders a Safe mode `SettingRow` + `Switch`, a `Plugin package` `SettingRow` + `Install package…` button, an install outcome block, plus one row per managed host module / NSH package (unmanaged kernel owners stay read-only); each row shows id, state chip, source/version/trust meta, contribution counts, error, state hint and inline action error; Enable/Disable persist the user profile choice through `workspace.setExtensionEnabled` into `[profile.user] disabled` (a failed write shows the same warning banner style at `settings-plugin-profile-warning` while the in-memory toggle stays live; a later successful save clears it; enabling a disabled/blocked NSH package clears its profile entry and leaves the loader's restart-required hint), Reload/Uninstall press `ExtensionControl` directly except Uninstall goes through `workspace.removeExtension` (which also clears any persisted disable entry), and the row swaps state, chip dot/label, counts, hint and button set in place when the control's `onChange` bumps `pluginRevision`; the pressed action shows busy while all row actions disable until it finishes; a blocked untrusted host module shows a disabled Enable with the safe-mode hint while trusted active modules keep Disable/Reload; NSH rows use a danger Uninstall trigger that opens an inline `border-danger` confirmation prompt (Cancel / danger Uninstall with id-bearing labels, alert live region, error inside) while the action row stays mounted and disabled; confirming replaces the row at its sorted position with a polite `Uninstalled` notice; `Install package…` opens the native file picker filtered to `.nshpkg` (64 MiB cap), disables under safe mode, shows busy while installing, keeps the previous result on cancel, then swaps in a status/alert block for installed/updated/failed detail/too large/unreadable; state chip, install outcome and uninstall notice are polite live regions; `settings.plugin*` strings resolve through `t()` for the active locale | no new motion; chip/row/hint/prompt/notice swaps instant (`If`/`Each` bindings); `Switch`/`Button` transitions (`duration-[120ms]`, `motion-reduce:transition-none`); `Picker` system dialog is native and not animated by the app; Android uses `compactTouch` buttons |
| Tunnel session panel (feature 26 D) | Tunnel tab mounts in place (banner with status chip, `via <host>`, `up <duration>`, traffic, New rule / Disconnect; desktop rule table and 172px Recent events log; compact rule-card stack); rule rows swap state chip (`Starting`/`Active`/`Paused`/`Stopped`/`Failed`), path, bind/actual port, inline error and stats in place on each 1s tick and action; pause/resume disables its button while busy; delete opens an inline confirm bar (Cancel / Delete); compact cards expand in place on tap to show the up/down traffic detail; disconnecting swaps the chip to `Tunnel disconnected`, mounts the disconnected note with Close tunnel tab and disables New rule/Disconnect/pause; rule menus use the `Menu` popup transition; banner/table/log buttons share `Button`/`IconButton` transitions | instant (`If`/`Each`) bindings keyed by rule id; `Menu` popup transition; button hover/press/focus via `Button` (`duration-[120ms]`, `motion-reduce:transition-none`; status dot/chip `transition-colors duration-[120ms]`); status bar tunnel segment (`status-tunnel`) is a static `role="status"` reading (live region), dot `transition-colors duration-[120ms]` |
| Tunnel rule form open / close | Root-level global overlay (`TerminalScreen`) mounts over the whole window: card `w-[480px]` (full width compact, scrollable inside) at top offset 110px, header with close `IconButton`, name/kind (`Segmented` Local L / Remote R / Dynamic SOCKS5 with SOCKS unauth note), listen host/port, target host/port (hidden for Dynamic), scope (`Segmented` This host / Global library), inline error (`role="alert"` live region) / wildcard warning block, Cancel / Save rule; wildcard listen addresses need a second confirming press (`Save on all interfaces`, danger); Enter in a field submits; Esc, scrim click or Cancel closes (blocked while saving) | instant (`If` mount/unmount); scrim `token("term")` at 0.45; `zIndex: 22`; inputs/segmented/buttons share `Button` transitions; `motion-reduce:transition-none` |
| Session type menu (tabs + compact drawer) | The desktop tab-bar chevron after `+` opens the `Menu` list (new terminal, new SFTP, tunnel disabled with hint, new remote desktop, new agent pane; entries follow host services); on mobile the same type entries live in the `⋯` sessions drawer with the tunnel hint directly under the disabled tunnel item; selecting opens the tab/placeholder in place; the tunnel menu entry is disabled with a hint pointing to the host library's Open tunnel menu | `Menu` popup transition; instant (`If`/`Each`) bindings; `Menu` item hover/active `transition-colors duration-[120ms]`; `motion-reduce:transition-none` |
| RDP honest placeholder | RDP placeholder panel mounts in place in the tab (monitor icon tile, title, description, Close on keyboard/desktop); app bar/title bar swaps to `Remote desktop`; status bar shows the placeholder identity instead of a terminal state/size; Close removes the tab and returns to the previous panel; on compact the `⋯` drawer carries the close item | instant (`If` mount/unmount); close button shares `Button`/`IconButton` transitions; reduced motion unaffected |
| Host connect options menu | The host row/edit overflow menu opens as a `Menu` popup (`Connect terminal`, `Open tunnel`, `Open SFTP` enabled when the saved host has the sftp service and disabled with a hint otherwise, RDP disabled with an honest label, tunnel disabled with a hint when the saved host lacks the tunnel service); choosing Open tunnel / Open SFTP pushes the credential overlay when needed and opens the tunnel / SFTP tab | `Menu` popup transition; item hover/active `transition-colors duration-[120ms]`; disabled items 40% opacity; `motion-reduce:transition-none` |
| Mobile tunnel app bar / cards | Android app bar keeps the title (`<host>`), trailing `+` new-rule and `⋯` tunnel menu (sessions list, Disconnect, Close tunnel tab); compact tunnel body shows rule cards with `↑/↓` traffic, expandable traffic detail and pause/resume/menu; new-rule form takes the compact card width and scrolls inside the card; RDP placeholder shows a `⋯` sessions drawer (session rows, new session items, close item) | instant (`If`/`Each`) bindings; `IconButton`/`Menu` transitions (`duration-[120ms]`, `motion-reduce:transition-none`); compact touch targets `min-h-[44px]` | 
| SFTP session panel (feature 26 D, v1.0) | SFTP tab mounts in place: single-pane desktop is a 40px path bar (up button, `user@host:/path` mono label, chevron, selected count, Connected chip, `Dual pane` toggle, Upload / Download) over a 34px-header file table (Name / Size / Modified / Permissions, 34px rows with folder/doc/sync icons) and the 162px transfer queue; row hover/selection crossfades (`bg-tint`), selected count and Download enabled state update in place; entering a folder / downloading on double press swaps the listing in place with the path label; the optional dual-pane layout swaps the body for local (`bg-card`) + 130px middle transfer column (`Transfer to remote`/`Transfer to local`, enabled by selection) + remote (`bg-term`) panes, with the path bar reduced to the `Dual pane · Local ⇄ Remote` state label, chip and `Single pane` toggle; queue rows (30px) update progress bars and state text in place on every chunk (primary upload / success download / danger error fill, done success fill), Pause all/Resume all and Clear finished mount/unmount with live/finished rows, per-row pause/resume/retry/reveal/remove buttons swap by state, each row carries an accessible `Transfer <name>: <state>` label; errors mount as inline `role="alert"` danger lines; disconnected status swaps the chip to Disconnected, mounts the note strip with Close session and disables Upload/Download; no-session SFTP tab shows the connect guide (icon tile, title, description, Open host library) | instant (`If`/`Each`) bindings keyed by entry name / transfer id; row, remote dual-pane row hover, and status chip `transition-colors duration-[120ms]`, buttons via `Button`/`IconButton` (`duration-[120ms]`, `motion-reduce:transition-none`); queue progress width is a direct binding (no CSS transition) |
| SFTP conflict dialog | Root-level global overlay (`TerminalScreen`) mounts over the whole window when a same-name target exists: card `w-[440px]` (full width compact) with warning icon + title, description with the file name, mono destination line, Replace (danger) / Keep both (primary) / Skip (secondary) and, only when more than one queued transfer remains, an `Apply to all remaining conflicts` footer row (outline buttons with distinct accessible labels); Esc, scrim press or close IconButton skips; choosing resolves the transfer and unmounts the dialog in place; buttons disable while busy | instant (`If` mount/unmount); scrim `token("term")` at 0.45; `zIndex: 22`; shadow deviation `0 24px 64px rgba(0, 0, 0, 0.5)` as other overlays; buttons share `Button` transitions; `motion-reduce:transition-none` |
| Mobile SFTP session | Android app bar keeps the host title with trailing upload IconButton and `⋯` menu (Disconnect, Close session, sessions list); body is the path bar (up, `user@host:/path`, Connected chip) over a single-column list of tap rows (44px-min pressable rows: icon, name, folder/file meta with time/size, 16px icons; tap a folder enters it, tap a file selects and opens the meta detail row with size/time/permissions, long press toggles multi-selection); the selection action bar mounts in place with count and Download / Clear selection; bottom 42px queue bar shows the live row (icon, name, progress bar, state text/percent, pause/resume/cancel or retry/remove) or the idle queue title, and its chevron expands the full queue sheet (max 220px) in place; the round 44px upload FAB sits above the queue bar while connected and the queue sheet is closed; disconnected note strip with Close session | instant (`If`/`Each`) bindings; row `active:bg-tint` + `transition-colors duration-[120ms]`, bars/buttons via `Button`/`IconButton`; queue bar expand/collapse swaps the sheet in place (no height animation); touch targets `min-h-[44px]`; `motion-reduce:transition-none` |

Verification: inspect the running shell in light and dark (plus amber/ice screenshots) with scanlines on and off, hover/press/focus
controls, resize the window (regular and compact), switch locale (`zh-CN`), open/close/switch tabs, split
and mirror panes (focus ring, 4-pane cap, merge on close), switch rail views (hosts/history/settings) and return via Esc/rail while a session stays alive, open search with `Ctrl+F`, type a query, toggle
`Aa`/`.*`, step matches with Enter/Shift+Enter and the buttons, close with Esc and confirm typing reaches
the terminal again, open the command-block drawer from the toolbar, run commands (with bash integration
present) to see ok/error/running cards, copy/rerun/explain, close with Esc and type again, paste a
multi-line clipboard with `Ctrl/Cmd+V`/right-click to see the confirmation (Esc cancel, Enter/button
paste), paste a single line directly, and exit the shell (`exit 3`) to see the status transition. Reduced-motion preference is reported by the Terminal cursor-blink behavior; verify via a
`reducedMotion: true` test open when possible. Current screenshots live in `docs/screenshots/`.

Feature 26 D deviations recorded on 2027-01-01: the desktop session-type menu opens from a separate
chevron after `+` (the existing `new-tab-*` button keeps its direct-new-tab behaviour and tests); the
menu omits the prototype's `[MVP]/[v1.0]` tags and keeps the Native `Menu`'s single-line rows (no
subtext/primary-accent "new terminal session" row in the compact sessions drawer); the host row adds
an overflow menu that `sessions-hosts.html` does not prototype (the row Connect button remains);
on Android the type entries live in the `⋯` sessions drawer (matching `terminal-mobile.html`) with the
Tunnel entry disabled plus `session.typeTunnelHint` pointing to the host library's Open tunnel menu; the
compact rule card shows both `↑`/`↓` counters as its summary (the prototype's single-direction summary)
and expands to the full up/down detail; compact banner/event-header typography is slightly denser than
the prototype (event header 12 vs 11); the placeholder panels carry no per-host note; no Android
screenshot is generated by the Linux GTK capture pass (`--target linux` cannot switch to android), so
the compact tunnel/app-bar/placeholder states are covered by `TunnelUi.test.tsx` under Android headless.
Feature 26 D SFTP deviations recorded on 2027-01-01: the single-pane desktop path bar keeps the
prototype's order (up, `user@host:/path`, chevron, selected count, Connected chip, Dual pane toggle,
Upload, Download); the file table renders `—` for folder sizes and sorts folders first then names
(prototype order is static seed order); the conflict dialog has no prototype and follows the approval /
tunnel overlay language (`w-[440px]`, `term` 0.45 scrim, `0 24px 64px rgba(0, 0, 0, 0.5)` shadow as the
other overlays), shows the file name in the description and the full destination only once in the mono
line, and shows the apply-to-all footer only when more than one queued transfer remains; the
dual-pane layout is desktop-only (`terminal.dual_pane` in `scanline.toml`); mobile renders the
prototype's 44px round upload FAB above the queue bar (hidden while the queue sheet is open); drag-and-
drop file transfer (prototype pin 1) is not implemented in this slice; double-pressing a file downloads
it instead of an in-app viewer (the prototype's "view" action); on mobile the up button pops one
directory instead of the prototype's per-segment path backtracking, and the file row meta shows
size/time while permissions live in the expansion detail row; the mobile queue sheet has no animation
(`If` mount/unmount); GTK capture covers the single, dual and conflict states only
(`current-sftp.png`, `current-sftp-dual.png`, `current-sftp-conflict.png`); the Android SFTP
app bar/list/selection/queue/FAB states are covered by `SftpUi.test.tsx` (no Android PNG).

Nex suggestion 2 deviation recorded on 2027-01-02: the design authority does not specify a close-running
confirmation; the local close prompt reuses the trust confirmation shell (`w-[560px]` / `w-full` compact,
`term` 0.45 scrim, `zIndex 20`, danger header) without an allowlist or audit row, because it is a local
safety prompt rather than a trust decision. The captured running command is clipped to 120 chars
(instead of the 512-char audit cap) because it is informational only.

## Finishing checklist

- Radius: title-bar glyph `r-glyph` (5), status dots capsule, tab `r-seg`, mirror chip `r-chip`, split
  handle thumb `2px`, search overlay `r-input`, search field `r-seg`, block drawer `r-input`, block card
  `r-block` (12), block action buttons `r-seg`, paste confirm card `r-btn` (14), first-line preview box
  `r-seg`, approval card `r-btn` (14), approval command/impact boxes `r-seg`, local close confirm card
  `r-btn` (14), close confirm command box `r-seg`, trust push header Back
  `r-seg`, guide strip/editor/rule rows `r-input`, hit chips `r-chip`, block detail command/output boxes
  `r-input`, toast `r-input`, tunnel chip `r-chip`, tunnel rule-card/empty card/events card `r-card`,
  tunnel new-rule overlay card `r-btn` (14), tunnel form inputs `r-input`; SFTP path-bar chip `r-chip`,
  dual panes `r-input`, conflict card `r-btn` (14), conflict scrim `term` 0.45.
- Typography: caption-bar name 12/600 `ink-2`; subtitle 12 `ink-2`; status text 12 `ink-2`; tab label
  `text-caption`, tab ordinal/mirror `text-micro`; search field `text-caption`, count `text-caption` 600
  `ink-3` tabular, preview `text-micro` mono `ink-2`, line label `text-micro` `ink-3`, invalid
  `text-micro` `danger-text`; block drawer title `text-caption` 600 `ink-1`, count `text-micro` `ink-3`,
  empty state `text-caption` `ink-3`; block card title/meta/command/output/preview `text-caption` mono
  (`term-ink` / `term-ink-2`, title 600); explain hint `text-micro` `term-ink-2`; paste confirm title
  `text-subhead` 600 `ink-1`, lines `text-caption` `ink-2`, first-line label `text-micro` `ink-3`,
  first-line preview `text-caption` mono `term-ink`; approval title `text-subhead` 600 `danger-text`,
  source `text-footnote` `ink-2`, command `text-footnote` mono `term-ink`, impact `text-caption` `ink-1`,
  note `text-micro` `ink-3`; trust push header title `text-callout` 700 `ink-title`, Back
  `text-subhead` 600 `primary`, guide `text-footnote` `ink-1`, editor title `text-footnote` 600 `ink-2`,
  rule pattern `text-caption` mono `ink-1`, meta `text-micro` `ink-3`, hit chip `text-micro` `ink-3`;
  block detail chips `text-micro` `ink-2`, section headings `text-caption` 600 `ink-2`, timeline time
  `text-micro` mono `ink-3`, timeline label `text-caption` `ink-2`; tunnel banner chip/path/traffic
  `text-caption` (`ink-2`/`ink-1` mono for path), rule table header `text-micro` 600 uppercase `ink-3`,
  row name `text-caption` 500 `ink-1`, events log `text-caption` mono `term-ink-2` with time `ink-3`;
  tunnel rule form title `text-body` 600 `ink-title`, field labels `text-caption` 500 `ink-2`, error
  `text-caption` `danger-text`; SFTP path label `text-caption` mono `ink-2`, table header `text-micro`
  `ink-3`, row name `text-footnote` `ink-1`, size mono `text-caption` `ink-2` tabular, time/permissions
  `text-caption` `ink-3` (permissions mono), queue title `text-caption` 600 `ink-2`, row label
  `text-caption` `ink-1`, state mono `text-caption` `ink-2`, conflict title `text-subhead` 600 `ink-1`,
  description `text-caption` `ink-2`, destination mono `text-caption` `ink-3`; close confirm title `text-subhead`
  600 `ink-title` (icon `ink-1`, same contrast as `TransportRuleOverlay`), target `text-footnote` `ink-2`,
  command label `text-micro` `term-ink-2`, command `text-footnote` mono `term-ink`, warning `text-caption`
  `ink-1`, note `text-micro` `ink-2`; terminal mono 13/18.
- Spacing: caption bar 36 high with 12pt left + native inset, 4pt right + native inset; tab strip 38 high
  with 8pt horizontal padding and 4pt gaps; tab 27 high with 11pt horizontal padding; split handle 3×38
  thumb; status bar 28 high with 12pt padding; search overlay `p-2` (8) with 8pt row gaps/6pt preview gap,
  top/right 8/12pt, field 230pt wide at `control-sm` height; agent pane regular 380pt right split,
  compact 56px header, footer `p-2.5`, step rows `px-3 py-1.5`, inline card `p-2.5` with chip `min-h-28`
  (44 compact), radar `right-3.5 bottom-10 w-[340px]` (`left-3 right-3` compact) `px-3.5 py-2.5`, rows
  `py-[7px]`; block drawer `top-2 right-3 bottom-2` (and
  `left-3` when compact), `p-2`, 6pt list gaps, card header `px-2.5 py-1.5` gap 8, command `px-2.5 py-1.5`, action
  row `gap-1.5 px-2.5 pb-2`; paste/rerun confirm overlay `p-3`, card `p-3` gap 8, preview box `px-2.5 py-2`;
  approval overlay `pt-[110px] px-3`, card header `px-4 py-3`, body `px-4 pt-2.5`, command box `mx-4 my-2
  px-3 py-2.5`, impact box `mx-4 px-3 py-2.5`, action row `gap-2.5 px-4 py-3.5`, note `px-4 pb-3.5`; trust
  push header 44 high `px-4 gap-2.5`, body `px-4 pb-4`, guide/editor `mt-3.5`, card `p-3.5`, rule rows
  `px-3.5 py-2.5`; block detail body `px-4 pb-4`; toast `bottom-3 right-3 px-3 py-2`; terminal surface
  12pt x / 8pt y; gaps 8/12; tunnel overlay `pt-[110px] px-3` (compact `pt-[72px] pb-3`), card `p-[18px]`
  gap 14, rule cards `p-3` gap 2, banner `px-3 py-2`, rule table header `px-3 py-2`, form inputs `size="md"`
  (compact `lg` 44pt), segmented `touch` 44pt on compact; SFTP path bar 40 high `px-3.5 gap-2.5`, table
  header 34 high, rows 34 high `px-3.5`, dual local/remote rows 32 high `px-3` (remote pane header
  `px-3 py-2`), middle transfer column 130 wide `gap-1.5`, queue 162 high with `px-3.5 py-2` header and
  30px rows, conflict overlay `pt-[110px] px-3` (compact `pt-[72px] pb-3`), card `w-[440px]` with
  `px-4 py-3` header, mobile queue bar 42 high, mobile queue sheet `max-h-[220px]`; close confirm overlay
  `pt-[110px] px-3` (compact `pt-[72px] pb-3`), card header `px-4 py-3`, target `px-4 pb-2 pt-2.5`,
  command box `mx-4 mb-2 px-3 py-2.5`, warning `mx-4 px-3 py-2.5`, action row `gap-2.5 px-4 py-3.5`, note
  `px-4 pb-3`.
- Alignment: caption bar row centered; tab bar tabs + `+` + grow + blocks toggle + menu; status bar
  space-between; search overlay right-anchored in the pane's top-right (compact spans `left-3`–`right-3`);
  block drawer right-anchored over the pane (compact spans `left-3`–`right-3`), card header title grows
  between dot and meta, actions left-aligned; paste confirm card centered with right-aligned buttons;
  preview line under the field row; agent pane header title grows between icon and menu/close, steps
  left-aligned, inline card action chips left-aligned, footer input full width; radar header title grows
  between icon and meta, row name grows before status chip, tokens footer grows before Manage rules;
  approval card centered horizontally with header title growing beside
  the warning icon and three equal action columns; close confirm card centered horizontally, warning header
  title grows beside the icon, two equal action columns; trust push header Back + title + spacer + menu, body
  left-aligned, rule rows title grows between pattern and hit chip; block detail header Back + title +
  menu, body left-aligned; terminal fills the rest.
- Color: `bg-base`, caption/status `bg-elevated` with `sep` borders, selected tab `card` + `sep` border,
  focused pane 1.5px `brand` at 55%, mirror chip `brand-tint`/`brand`; search overlay `bg-elevated` +
  `sep-strong` border, field `fill-input`, count/icon `ink-3`, selected `Aa`/`.*` `primary`,
  `danger-text` invalid; block drawer `bg-elevated` + `sep-strong`, card `term-card` + `term-sep`, header
  `term-elev` + `term-sep-row`, dot `success`/`danger`/`warning`/`ink-3`, actions `term-ink` on transparent
  (`term-ghost`) and `term-brand` on `term-brand-tint` (`term-brand`), explain header `term-brand-tint` +
  `term-brand`, close `term-ghost`, errors `term-danger`; palette card `bg-elevated` + `sep`, selected row
  `bg-tint` with no brand border, errors `danger-text`; paste confirm scrim `term` at 0.45, card
  `bg-elevated` + `sep-strong`, preview box `bg-term` + `sep`; approval scrim `term` at 0.45, card
  `bg-elevated` + `sep`, header `bg-danger/10`, impact box `border-warning/40 bg-warning/10`, buttons
  `success` / `secondary` / `danger`; trust push view `bg-base`, header `border-sep`, Back `primary`,
  guide `border-brand/35 bg-brand-tint`, rule row `bg-card border-sep`, wide-match warning `warning-text`,
  errors `danger-text`; block detail boxes `bg-term` + `sep`, failure last output line `term-danger`, AI
  header `term-brand-tint` + `term-brand`, timeline dot `ink-3`; toast `bg-elevated` + `sep-strong`;
  terminal `bg-term`; agent pane `bg-card` + `border-sep` (regular) / `bg-base` cover (compact), steps
  `success-text`/`warning`, pending row `warning`, inline card `term-card` + `term-sep` + warning dot,
  Allow `bg-success/15 text-success-text`, Deny `border-term-sep`; status Agent waiting `warning-text`;
  radar `bg-elevated` + `border-brand/40`, dots/chips `primary`/`warning`/`success`/`danger`/`ink-3` and
  15% fills, tokens/manage rows `ink-3`/`ink-2`; tab badge `brand` (waiting) / `danger` (failed),
  progress bar `primary` (or `warning`/`danger`/`success` by OSC 9;4 state) on `sep` track; block
  progress on `term-sep`; theme-slot cursor (`ansi-2`/`ansi-3`/`ansi-6`) and brand title-bar tile with
  `on-success` glyph; no raw hex in TSX presentation code (`terminal/crt.ts` is a theme-data mirror of
  `tokens.json`, see Known follow-ups; approval/trust rule/terminal write/session close/block delete/close confirm/toast/radar/inline card/tunnel rule form/tunnel rule request/host key/credential/SFTP conflict box shadows use prototype rgba; no shadow token exists yet).
- States: running/exited/failed states; hover/active/focus/disabled on controls and menu items; focused
  vs unfocused pane; at-limit disabled split/mirror; selected/hover tab; search open/closed, selected
  `Aa`/`.*`, prev/next disabled with no matches, invalid regex, no-match row, preview row; block drawer
  open/closed, empty state, ok/err/running/idle dots, rerun disabled while busy or for unsafe/multi-line
  commands, explain panel open/closed/hint/loading/error/done, close `ai.close`, blocks toggle
  `selected` + label swap; palette AI pinned first, selection follows first concrete match, hover/selected
  states, snippet form validation, AI preview/error states; ghost strip visible with mono prefix/suffix;
  paste confirm open/closed,
  rerun confirm open/closed (sanitized command preview, max 4096 chars), single-line bypass, Terminal
  read-only while open; approval pending/closed, source/command/impact variants (irreversible notice),
  allow/allowlist/deny, Esc deny; trust rules empty/list/editor (new/edit), live validation errors,
  wide-match warning, hit chip never/today/yesterday/days/date, hit records expanded/collapsed, export
  toast, restore disabled when empty, Esc cancel-edit-then-close; block detail running/done/failed chips,
  origin/approval chips, output empty/full/running-limited, AI hint/loading/error/persisted/regenerated,
  star/unstar, copy/export/delete menu, compact layout; trust toast allowlist/exported/restored with
  Manage rules; tunnel panel connected/disconnected/empty/no-rules, rule rows active/paused/stopped/
  failed with inline error, traffic tick and per-rule stats, pause/resume, rule menu copy ssh/delete,
  events log, new-rule form validation (name/bind port/conflict) and Local/Remote/Dynamic + host/global
  scopes, disconnected note and close, session-type menu entries with service flags and tunnel hint,
  RDP honest placeholder (close returns to the previous tab), Host Connect as… menu entries and
  disabled hints, Android tunnel app bar/cards/menu and sessions drawer type entries; SFTP panel
  connected/disconnected/no-session guide, file table selection and double-press navigation, single vs
  dual pane toggle persisting `dual_pane`, local pane choose folder, upload/download with conflict
  replace/keep-both/skip and apply-to-all, queue rows queued/active/paused/done/error/cancelled with
  pause/resume/retry/reveal/remove, pause-all/resume-all/clear-finished, folder download expansion,
  inline errors, Android SFTP app bar/list/selection bar/queue bar/expanded queue sheet and FAB; close
  confirm open/closed, foreground/running/working variants, command box only with running block, Esc/back
  cancel, compact fit.
- Motion: every line of the inventory above checked in the running app (see changelog for evidence).

## Command blocks adapter (M2, data layer only)

`terminal/blocks.ts` + `terminal/pump.ts` capture OSC 133 blocks from the same decoded PTY stream that
feeds the Terminal. Feature 13 binds them to the per-pane command-block drawer (`BlocksPanel.tsx`,
`blockView.ts`); the activity rail's block history view (`HistoryView.tsx`) lists captured blocks across
live sessions, and block detail (`BlockDetail.tsx`) opens as a push view. The design authority's full
inline block stream and command input are still deferred (block stream replacement awaits NSH grid
capabilities). OSC 133
content is untrusted in-band text: `buildBlockContext` marks every entry `untrusted: true` and clips
command/output; any future approval/audit feature must not rely on block content as trusted evidence.

Follow-ups before AI surfaces consume blocks broadly: session-scoped unguessable marker/nonce (or similar
anti-forgery signal), redaction/sensitivity policy for output sent to AI, too-many sensitive-command
policies, and zsh/PowerShell integration. M3 wires Explain failure to the real BYOK backend
(`BlockAiExplain`). `Bash` integration writes its rc under `<dataDir>/shell-integration/bash.rc` via
native `ShellIntegration` (no TSX `fs.write` capability).

## Known design-authority follow-ups (not changed in app; tokens/spec are upstream)

- `light.term` (`#0C0C0E`) differs from `light.ansi-0` (`#0A0A0C`) in `tokens.json`/`design_spec`; the app
  uses `term` for the surface and `ansi-0` for palette entry 0 under Phosphor. Amber and Ice follow their
  token palettes where `ansi-0` equals the theme background (`#0F0D08` / `#080D11`).
- `on-accent` is `#FFFFFF`; white text on `primary`/`danger` is below 4.5:1 in light appearance. Fixing it
  requires a token/spec decision (e.g. a darker on-accent or darker light primary).
- `dark.ink-3` is 3.09:1 on `elevated`; M1 secondary text uses `ink-2` instead of `ink-3`.
- Search overlay anchor: the spec text (§4.1) says the overlay anchors to the stream area's top-right
  (`流区右上`), while `terminal-search.html` CSS anchors it bottom-right (`bottom:40px; right:14px`).
  The app follows the text authority (text > HTML prototype) with `top-2 right-3`.
- Search overlay chrome: the prototype `.sbar` uses a `brand` 40% border and `0 12px 40px` shadow, and
  `.sfield` uses an 8px radius / 12.5px text / 230px min-width; `tokens.json` has no 40% brand border,
  shadow token, 8px radius or 12.5px text step. The app uses a `sep-strong` border (same elevation
  language as `Menu`), no shadow, `r-seg` (10px) field radius, `text-caption` (12px) and `w-[230px]`.
- Search highlighting: NSH `TerminalRef` only exposes `text()` (scrollback + screen snapshot), with no
  in-grid highlight, current-match outline or scroll-to-match. The overlay shows the current match's line
  preview and the status bar mirrors the count; a spec-complete highlight/scroll needs an upstream NSH
  capability or the native escape hatch.
- Block stream surface: design spec §4 (`design_spec.md` 终端视图 C 方案) puts a command-block card stream
  in place of the terminal grid (`.termsurface`, `.block` cards); NSH `Terminal` is a single grid with no
  cell-level access, so feature 13 renders an overlay drawer (380pt, right-anchored; compact full width)
  using the prototype's `.block`/`.blk-*` anatomy and `--term-*` tokens instead. Block history
  (`HistoryView.tsx`) and block detail (`BlockDetail.tsx`) are implemented as app-level rail view / push
  view; the inline block stream itself still awaits NSH grid capabilities.
- Mobile container tokens (design spec §7.6): `appbar-h` 56, `tabbar-h` 64, `keybar-h` 34,
  `keycap-w`/`keycap-h` 33/26 and `fab-size` 52 come from the prototype CSS (`.appbar`/`.tabbar`/key
  bar/FAB); `tokens.json` `component` has no such entries (its `tabbar-capsule: "64px @ bottom 12"`
  describes a floating capsule, while the app follows the prototype's full-width bottom bar). The
  Tab Bar follows the prototype `.tabbar` `bg-elevated` rather than `bg-tabbar` (described as capsule
  78% + blur), uses `text-tab-label` 11px/600 and the prototype's 22px icon (`tokens.json`
  `icon.size-tab` is 24 and the prototype `.tbb` text is 10px/400), and `ink-3` for inactive items (no
  `ink-4`). On mobile `HistoryView` hides its in-view title (the app bar carries it), its filter chips
  and card actions use 44px targets, and `HostsView` hides its in-view header; the desktop layout is
  unchanged. The mobile command palette follows `palette-mobile.html` as a full-width bottom sheet
  (20px top radius literal; 44px input/close/rows; desktop keycap and arrow-key hint hidden); key
  set editing follows `keybar-editor-mobile.html` as a push view between the app bar and status/Tab
  bars: preset tabs (default / vi / custom, 44px), live 34px preview scroll, key rows with 44px
  remove buttons and drag reorder, a dashed add row that opens a symbol panel (19 allowed keys,
  12-slot cap; disabled at limit), and a fixed bottom save area writing only `[keybar]` via
  `saveKeybarConfig` with success/error status. Physical-keyboard auto-hide and §7.6 touch gestures
  (double-tap Tab pop, edge swipe back, pinch font step, long-press history selection) are
  implemented in TSX; swipe-up input-line draft and hardware keyboard detection are pending (the
  hide is driven by the recent input modality plus `keyboardFrame().height === 0`). Native trust rules/audit use the Rust `TrustStore`; on the web they persist through
  NSH `Storage` (`scanline.trust.*` keys, 5 MB cap, 512 KiB per file, plain site storage with a
  `trust-rules-web-note` banner; cross-tab changes applied; failed writes show
  `trust-rules-storage-warning`) — block history remains in-memory; iOS style layer is pending.
- Activity rail & destinations (design spec §3): inactive items use `ink-3` because the prototype's
  `ink-4` has no `theme.json` token. `HistoryView` searches command/output/session title rather than
  working directory (captured blocks carry no cwd field) and covers only blocks of sessions alive in the
  current app run (blocks are in-memory; no persistence yet). `SettingsView` follows the
  spec's two-column shell on desktop: a 200px left group nav (`settings-nav-*`, all nine groups:
  appearance / terminal / AI / plugins / shortcuts / sync / security / about / config) beside the
  selected group's content; the default group is appearance, and the mobile group list + push detail
  share the same `SettingsGroupDetail` body. Fields edit in place through `workspace.saveConfig`
  (`scanline.toml` write-back: theme family, color scheme, scanlines, terminal font/size/line-height/
  scrollback/cursor style/mouse/shell, AI provider/endpoint/model/key-env/toggles/timeout, `[keys]`
  shortcuts) with inline saving/saved/error feedback; key set writes keep the `[keybar]` path. The
  Appearance group also owns custom themes: `Create theme` seeds `ThemeEditor` from the active palette
  and `Import third-party palette` parses `.itermcolors` / Xresources / JSON files (`.theme`, `.txt`
  also accepted; 64 KiB byte cap, strict errors) and opens the same editor in import mode for a
  try-on preview before Save; only Save registers the theme through the public `themes` registry
  (`scanline.themes` owner, hidden from the Plugins group) and applies it to `scanline.toml`. Custom
  themes persist in a bounded local store (max 8 / 32 KiB UTF-8; NSH Storage on native/web, in-memory
  when unavailable); failed reads/writes keep live themes and show a warning banner, and a failed
  `scanline.toml` apply shows a separate warning (Deleting the active custom theme falls back to
  phosphor). Sync
  and security show their design structure with every control honestly disabled until those services
  exist; ligatures/follow-output/start-directory/session restore/update channel/export
  logs have no backing capability and are not rendered as fake controls (or shown disabled where the
  prototype expects the row); the Plugins group starts with a `Safe mode` `SettingRow` + `Switch`
  driven by `ExtensionControl.setSafeMode` (updates both host and NSH sources; failures show in
  the row hint), then a `Plugin package` `SettingRow` + `Install package…` button that opens the
  system file picker filtered to signed `.nshpkg` packages (max 64 MiB) and forwards the chosen
  bytes to `ExtensionControl.install` (a package with an existing id upgrades it, explained in the
  guide banner; safe mode disables the button with a hint); install outcomes appear below in a
  polite status or alert block (`Installed`/`Updated`/`Cancel` silent and keeps the previous
  result/`Could not install` with the sanitized loader detail/too large/unreadable); then one row per managed extension from `ExtensionControl.list()` sorted by id
  plus unmanaged owners from the kernel snapshot (`core`, built-in demo owners) as read-only rows
  with contribution counts (commands / UI / settings / diagnostics) and no actions; managed rows
  show the id, a state chip (Running / Active / Trial / Disabled / Blocked / Failed /
  Incompatible; host `activation-failed` maps to Failed), `source · version · trust` meta
  (Host module / NSH package, trusted / third-party), contributions, any activation error, and
  state hints (safe mode blocks untrusted host modules; NSH packages blocked by safe mode say to
  turn safe mode off and restart; NSH packages disabled or failed at activation need a restart;
  incompatible packages cannot be enabled); actions are `Enable` for non-active host modules
  (`Enable` renders disabled with the safe-mode hint while safe mode blocks an untrusted host
  module), `Disable` while active, and `Reload` for active host modules only (NSH packages
  activate only at startup, so no stale Enable/Reload is offered; trusted active host modules keep
  `Disable`/`Reload` under safe mode); NSH package rows also offer a danger `Uninstall`, which
  opens an inline `border-danger` confirmation prompt (`Cancel` / danger `Uninstall`, both with
  id-bearing accessible labels) while the action row stays mounted disabled so focus is not lost
  when the prompt opens; the prompt is a polite alert live region and its error appears inside it;
  confirming calls `ExtensionControl.remove` and on success replaces the removed row at its sorted
  position with a polite `Uninstalled` notice, while a backend failure keeps the row, shows the
  generic inline alert error, and leaves the prompt open for retry (cancelling clears the error);
  `ExtensionControl.remove` returns a boolean, so uninstall failures intentionally stay generic
  while install failures show the sanitized loader detail; action refusals and failures appear
  inline below the row in a polite alert live region; state chips use the neutral chip with a
  semantic status dot and announce state changes via a polite status live region; focus is not
  explicitly moved after a removed row unmounts (the in-place notice is announced through its live
  region); below the rows a host `Plugin settings` group
  renders contributed `toggle` / `select` / `text` / `secret` controls
  (`ExtensionApi.settings.register`); contributed values persist in `scanline.toml` under
  `[plugin_settings."<owner>"]` (values are written as TOML strings through `savePluginSetting`,
  hydrated into the kernel namespace on configure and when an owner loads later, external file
  edits followed while the session still holds the old value, and local divergence written back);
  `secret` settings are a masked, write-only input kept in memory for the session — never
  hydrated from or written to `scanline.toml` once declared secret (a late secret definition
  scrubs a previously hydrated text value when it still equals the hydrated value and clears the
  in-memory file mirror, without rewriting the file), the field clears after Apply and its hint
  says it is memory only; a failed save shows a warning block and leaves the session value live;
  the guide banner states safe-mode / enable / disable / reload behavior, that NSH packages need a
  restart, how installing/upgrading signed `.nshpkg` packages and uninstalling NSH packages work,
  and that text values are plain text while credentials should use secret settings;
  extension-supplied label/description/placeholder and
  option text accepts a plain string or a bounded locale map resolved by `localizedSettingText`
  for the active locale; contributions render in one host group rather than the spec's per-plugin
  `settings_sections` model, and management lives in this existing Plugins group rather than the
  §3.4 exploratory prototype; about uses
  `appInfo`, `checkForUpdate`, `openUrl` and `openPath`, and its Diagnostics group adds a
  `Copy composition report` `SettingButtonRow` (`settings-about-export-composition`, `export` icon)
  that calls `workspace.exportCompositionDiagnostics()` to copy the bounded profile/composition JSON
  report to the clipboard and confirms through the existing inline status line
  (`settings-about-action-status`); cursor-style overrides map onto NSH's native
  cursor box (`cursorStyleOverrides`). `HostsView` now implements feature 26 batch A: a local
  encrypted host/key vault (`vault/model.ts`, `vault/store.ts`, `vault/sshKey.ts`, native
  `ext/scanline-native/src/vault.rs`), `Hosts` / `Keys` segmented tabs with search, grouped
  host cards, key rows, a `＋` object menu, host edit push page, key generation push page and
  key detail page (copy public key, inline rename, reference-protected delete). Native storage is
  `<dataDir>/vault/{vault.json,vault.key}` (0700 dir, 0600 files, atomic writes); web falls back to
  NSH Storage (`scanline.vault.*`, same-origin plaintext labeled as web preview storage). Private
  keys are stored only as `v2.vault.*` (AES-GCM with the machine vault key) or
  `v2.passphrase.*` (PBKDF2-SHA256 210k + AES-GCM outer layer) blobs and are never shown; RSA-4096
  generation runs in Rust off the engine thread, ed25519/ECDSA P-256 use WebCrypto. Batch B adds
  the `~/.ssh` import preview push page (`HostImportPage.tsx`: source cards for `~/.ssh` with
  scanned host/key/known_hosts counts and honest "Not available in this build" rows for PuTTY,
  MobaXterm and SecureCRT; new/conflict chips; per-row include switches; per-conflict Keep both /
  Merge group segmented choice; key rows with fingerprint and import switch; encrypted/invalid
  key errors; known_hosts count; pending-conflict warning and disabled CTA until every conflict is
  resolved; Rescan) and the identity entry page (`IdentityPage.tsx`: name, username, port,
  authentication key/agent, key select, referencing hosts, reference-protected delete with inline
  confirm) plus the host edit identity select that fills credential/key/username/port. `~/.ssh`
  reading runs in Rust (`VaultStore.scanSsh` / `readSshKey`) with no-follow, same-owner, regular
  file and size checks; private key text is parsed in memory and reaches the vault only encrypted.
  Batch C adds real SSH transport/connect (`russh`), first-connect fingerprint approval and
  `known_hosts` verification/audit, and enables the host `Connect` action in the library row and
  edit menu. Batch D adds single-key-file import (`ImportKeyPage.tsx`: `Picker.pickFiles` for one
  unencrypted OpenSSH private key, algorithm/fingerprint/public-key preview, editable key name,
  encrypted vault storage, dedupe by fingerprint, push to key detail) and prunes `known_hosts`
  entries no remaining host references when a host is deleted. Batch D also adds the
  real SSH agent authentication bridge (`SshClient.authenticateAgent` via `russh` `AgentClient`,
  Unix `SSH_AUTH_SOCK` / Windows named pipe + Pageant; agent identities tried without prompting
  after host-key approval, localized errors) and ssh-agent key reference (`SshClient.listAgentKeys`
  lists public identities only; `AgentKeysPage.tsx` scans the local agent, registers selected
  labels/fingerprints in the vault and removes them; the agent-group card and the desktop/mobile
  `＋` menu open it; private keys never leave the agent). The host edit page also offers key-library
  jumps that keep the form draft: "Open key library" beside the key select and "Reference agent key"
  on the agent authentication row; the library shows a return banner and restores the draft on
  return (switching tabs or leaving the view clears the saved draft). Remaining in feature 26
  batch D: PuTTY/MobaXterm/SecureCRT detection (rows stay honestly unavailable), tunnel and SFTP
  sessions, RDP session, and quick connect.
- Block drawer chrome: no prototype token exists for a translucent drawer over the terminal or a scrim;
  the drawer uses `bg-elevated` + `sep-strong` (same elevation language as `Menu`/search), and the paste
  confirm scrim uses `token("term")` at 0.45 (the prototype's `.dim` is raw `#000` at 0.45) with no
  shadow (no shadow token).
- Output preview clamp: the prototype `.blk-out` uses CSS `-webkit-line-clamp: 2`; NSH has no equivalent,
  so the preview is clamped in TS to 2 lines / 240 chars with `…`.
- AI explain request audit: the audit `command` uses the same sanitized source as the preview (leading/trailing
  and all-whitespace commands kept, lookalike blanks normalized, controls/invisibles stripped), clipped to 512
  chars with an explicit `…` marker so it fits the audit budget; the preview and provider payload use the
  2000/4000-char prompt bounds instead. Trust rule patterns reject lookalike blanks so the preview and stored
  pattern cannot differ by a visually identical space.
- Tunnel rule request limits: the plugin only gets `pending`/`refused`; only approval saves a rule (always a
  new rule — no update/delete/pause through this API) and records an `approval` audit with the new `ruleId`;
  rules are never allowlisted and there is no `rule-hit`. Authorization is `transports.write` on `host:<id>`
  or `scope:global` (kernel validates `hostId` first and audits the deny even for malformed ids); the host
  refuses before prompting when the vault is not ready or failed to load, the host is missing/not ssh/without
  the tunnel service, the draft conflicts with an existing rule, or another transient overlay/approval is
  open. Approval re-checks the host and vault before writing; when no tunnel tab is open the rule is written
  to the vault only, and global-scope rules only update the runtime when a tunnel is already active. The
  audit `command` normalizes remote automatic ports (`0`/empty) to `auto` and the global label to
  `tunnel.scopeGlobal` through the shared `clipAuditCommand` sanitizer; task hints are clipped to 160 chars
  with an explicit `taskTruncated` flag. The preview localizes remote automatic ports as `transportRule.portAuto`
  and renders an empty listen host as `127.0.0.1` in every kind (matching the Rust forward engine), never
  treating the global-library label as a bind host; the audit `command` renders the same canonical
  `auto` / `127.0.0.1` form. Non-canonical all-interface spellings (`*`, `0`, `0.0`, `0x0`, expanded zero
  IPv6) are rejected so the wildcard warning and second confirm cannot be bypassed through another spelling
  (`kernel/tunnelHost.ts`); wildcard confirmations are bound to the request state (requestedAt + error +
  retryable).
- Terminal write request preview: the write limit is 256 code points (not an arbitrary display truncation) so
  the injective `terminalWritePreview` (worst case 2× expansion = 512) shows every byte the user can approve and
  matches the audit `command` cap; the preview scrolls inside a 140px box rather than clipping the tail.
- Paste protection boundary: the prototype shows a confirmation sheet for pastes; NSH `Terminal` has no
  `onPaste`, so only the app's `mod+v` and context-menu paths are guarded. Platform paste events
  (`app.paste()`, Edit → Paste, Shift+Insert, middle-click) still reach the terminal directly.
- Rerun semantics: rerun sends the command as keyboard input, so any partial text already at the prompt
  is kept before it; there is no "clear input then run" API in `TerminalRef`. It is also a confirmation
  overlay (not a direct send) because OSC 133 is untrusted in-band text: `canRerun` only reflects shell
  status plus the block state and cannot prove a foreground process is not waiting for stdin, so the user
  approves the sanitized command preview and multi-line/control/bidi/zero-width commands are rejected.
- Performance residuals: search regex mode caps lines at 2 KiB and checks a 50ms budget between
  lines, but a single `exec` on a pathological backtracking pattern still cannot be interrupted
  synchronously; while the block drawer is open a running block's full output is still materialized on
  each 80ms revision (bounded by the 256 KiB field cap); `LatencyFixture` does not yet cover drawer-open +
  streaming + 50 blocks, search snapshot scans, or large-paste encoding; `session.send` gives up
  retrying a permanently stalled input queue after ~4s (and stops immediately once the session exits).
- CRT palette source: `terminal/crt.ts` holds the Amber/Ice 16-color palettes and `term` background
  matching `scanline-uiux/src/tokens.json` `$amber`/`$ice` inside `CORE_CRT_THEME_DEFS`; the `core` owner
  registers them through the public `themes.register` API and `SettingsView`/`TerminalScreen`/`StatusBar`
  consume `workspace.themeList()`/`themeInfo()`. Extension themes may register their own palette (16 `#RRGGBB`
  entries, `ansi[0] === background`) but are limited to the terminal surface/ANSI 16 colors, `cursorSlot`
  0..15 (default 2), and fall back to phosphor when an extension is not loaded; `app/theme.json` still only
  carries light/dark appearances, so core values remain a theme-data layer manual mirror and must stay in sync
  with `tokens.json` until a token generator emits CRT palettes into the app theme data. `Crt.test.tsx` pins
  the key values and `term === ansi-0`/unique-slot invariants; `Kernel.test.tsx` pins theme registry validation,
  provider sanitization, replacement/dispose rollback and core registration.
- CRT chrome remap: design spec §7.3 requires a CRT theme family to remap three layers — chrome
  (`c-primary`/`c-brand`/scanline texture), `bg-term`, and ANSI 0–15. `tokens.json`/`tokens.css` v1.10
  only define amber/ice values for `bg-term` and ANSI 0–15; chrome has `$value`/`$light` only, so remapping
  chrome would require inventing colors (and light-theme contrast would need new values). The app keeps
  chrome constant; remapping it awaits token/spec values. Scanline texture is feature 23. Custom themes
  follow the same boundary: their palette covers the terminal surface/ANSI 16 and cursor slot, and the
  chosen `accent` is stored metadata used to tint the editor preview prompt (not a chrome remap).
  The editor preview's 256-color/truecolor sample values and overlay `boxShadow` literal
  `0 24px 64px rgba(0, 0, 0, 0.5)` are data/shadow literals matching other overlays; desktop overlay
  offset `pt-[72px]` matches the shared root-overlay shell.
- CRT cursor shape / animation: NSH `Terminal` exposes one cursor box (`cursorClass`/`cursorStyle` props)
  and `cursorBlink` (honoring reduced motion); it has no custom keyframe animation hook. The theme family
  supplies the identity-slot color plus native blink (`crtCursorSpec`); `[terminal] cursor_style`
  `block`/`bar`/`underline` maps onto the one-cell cursor box via `cursorStyleOverrides` (2px bar at the
  cell start, 2px underline at the cell bottom, full-cell block), and custom `Theme.cursor_anim` values
  remain deferred until NSH exposes an animation hook.
- Multi-language shell copy is `en` + `zh-CN` via `locales/app.yml`; adding a language adds its text there
  (`nsh check` verifies keys and `%{name}` placeholders). `nsh.json` does not list `locales` yet because
  `Intl` output only needs the translation languages and English.
