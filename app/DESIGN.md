# Scanline app design standards

Source of truth: `scanline-uiux/src/design_spec.md` (v1.10), `scanline-uiux/src/tokens.json`,
`scanline-uiux/assets/components.js` (icon registry) and `scanline-uiux/assets/components.css`.
Every value in `app/theme.json` maps to those tokens; presentation code uses semantic tokens only.

## Targets

- Desktop primary (Windows delivery target; Linux headless dev verification), compact pointer density.
- Terminal surface is always dark (`bg-term`), in both appearances. The default Phosphor CRT palette comes from
  `theme.json`; Amber CRT and Ice CRT are selectable (`scanline.toml` `theme`, tests/previews) and remap only
  the terminal surface (`term`) and ANSI 0–15 exactly as `scanline-uiux/src/tokens.json` `$amber`/`$ice`
  specify. Chrome tokens and direct 256/24-bit program colors are untouched.
- No activity rail, tab strip, command input or block stream until their features exist: M1 renders only
  the caption bar, the terminal surface and the status strip.
- Responsive: layout follows `horizontalSizeClass()`. Regular (window width ≥ 600pt) shows the caption
  subtitle, status PID and theme label; compact hides the subtitle, PID and theme label while keeping
  session state, detail and PTY size. Long subtitles and error details clamp to one line with an ellipsis.
  Rows use logical flex direction so an RTL locale mirrors them. On the compact shell the terminal keeps
  full width and the PTY size still follows the layout.
- Language: every user-visible string comes from `locales/app.yml` through `nsh/i18n` `t()`; currently
  `en` and `zh-CN`, following the user's preferred languages (`setLocale` overrides). Brand names
  (`Scanline`, `Phosphor CRT` / `Amber CRT` / `Ice CRT`) and OS/PTY error text stay as returned.
- Configuration file: `<dataDir>/scanline.toml` (optional; polling reload) sets theme, font family/size,
  line height and scrollback. Unknown keys/tables are ignored; invalid edits keep the last valid config.
  Theme/font/size/line-height apply live to the current session; NSH `Terminal` reads its `scrollback`
  capacity once when creating the emulator, so a scrollback edit applies on the next mount without
  disturbing the session.

## Theme tokens (`app/theme.json`)

- Colors: `base`, `elevated`, `elevated-2`, `sep`, `sep-row`, `sep-strong`, `ink-title`, `ink-1..3`,
  `ink-dis`, `card`, `primary`, `primary-pressed`, `tint`, `brand`, `brand-tint`, `success`, `warning`,
  `danger`, `pin`, `on-accent` (`#FFFFFF`), `on-success` (`#05230F`), `fill-input`, `fill-search`, plus the
  constant terminal tokens `term`, `term-ink`, `term-ink-2`, `term-card`, `term-elev`, `term-sep`,
  `term-sep-row` and `ansi-0..15`. `on-success` is the closest deep-green token the design source has to
  an on-brand ink; it is used for the glyph on the `brand` title-bar tile (tokens have no `c-on-brand`).
- Radii: `r-card`, `r-btn`, `r-input`, `r-block`, `r-seg`, `r-chip`, `r-pill`, `r-capsule`, `r-glyph`.
  `r-glyph` (5px) comes from the caption bar glyph in `components.css`; `r-card` (16px) from `tokens.json`.
- Components: `captionbar-h` 36, `tabstrip-h` 38, `statusbar-h` 28, `rail-w` 48, `sidebar-w` 220,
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
  enter/leave motions and are not yet consumed.
- Icons: `ui/Icon` only, SVG files in `assets/icons/` (24-unit grid, stroke 2, round caps/joins, opaque
  `#000` shapes recolored by `tintColor` from a semantic tone). Icons are rendered at 14px or larger so the
  `<14px → 1.6 stroke` rule in `design_spec §7.4` does not apply. The `terminal` icon matches
  `components.js` `ICONS.terminal` (window frame + prompt chevron + underscore). No text glyphs or emoji
  as icons.

## Component layer (`app/ui`)

| Component | Purpose | Variants / sizes |
| --- | --- | --- |
| `Icon` | SVG icon tinted by semantic tone | tones `brand`, `on-accent`, `on-success`, `ink-1..3`, `term-ink`, `term-ink-2` |
| `Button` | Action control on `nsh/base` Button | `primary`, `secondary`, `ghost`, `outline`, `danger`; `sm`, `md`; `busy` also blocks presses via `disabled` |
| `IconButton` | Icon-only action on `nsh/base` Button | `ghost`, `secondary`; `sm`, `md`, `lg` |
| `Surface` | Themed background surface | `base`, `chrome`, `terminal`, `card` |
| `TitleBar` | Self-drawn caption bar for a hidden system title bar; `role="group"` with localized accessible name | title, temporary subtitle (`ink-2`, OSC title until the tab strip exists; hidden in compact, truncated in regular); reserves `titleBar().left/right` |
| `StatusBar` | Session status strip | localized `starting`, `running`, `exited`, `failed`; exit code / error detail, pid, cols/rows, theme label; compact hides pid and theme label; `status` live region covers only dot + label + detail |

Rules: components take variants, sizes, states, slots and events — never colors or radii. Controls wrap
their `nsh/base` counterpart. Features compose `ui` components and never import `nsh/base` controls or raw
hex colors. `TitleBar` uses `desktop={{ windowDrag: true }}`; `Terminal` is the one `nsh/base` element
composed by the terminal screen because it has no styled wrapper needed yet.

## Motion inventory — M1 terminal shell

| Change | Motion | Tokens / reduced motion |
| --- | --- | --- |
| Button / IconButton hover | Background transition for washes; opacity 90% for `primary`/`danger` fills | `transition-[background-color,border-color,opacity,transform]`, `duration-[120ms]`, NSH default `ease-between`; `motion-reduce:transition-none` |
| Button / IconButton press | Scale to 0.95; `primary`/`danger` dim to 80%; `secondary` switches to `fill-search`; `outline`/`ghost` use hover wash | same narrow transition list + scale; `motion-reduce:transition-none motion-reduce:active:scale-100` |
| Button / IconButton focus | 2px `primary` focus-visible ring with 2px `base` offset; appears at once because box-shadow is outside the transition list | instant; no transition |
| Button / IconButton disabled | Opacity 40%, presses blocked (`disabled` set when `busy` too) | static state |
| Status dot state change (`starting` → `running` → `exited`/`failed`) | Color crossfade on the dot; label changes in place and is announced by the polite live region (dot + label + detail only) | `duration-[120ms]`; `motion-reduce:transition-none` |
| Status detail / PID / size / theme text | Instant update (reported values, updates on resize/exit); outside the live region so they do not re-announce | no motion |
| Compact ↔ regular layout | Subtitle, PID and theme label appear/disappear with the resize; no transition (layout reflow only) | instant; `horizontalSizeClass` binding |
| Language change (`setLocale`) | Status label, exit code, PID and accessible names swap in place; the live region re-announces the label | no motion; `t()` is reactive |
| Long subtitle / error detail | Single-line ellipsis (`truncate`), width constrained by `flex: 1; minWidth: 0` | static |
| Terminal cursor | Brand-colored block cursor (`cursorClass="bg-brand"`), native blink while focused | `cursorBlink`; Terminal disables blink under reduced motion |
| Terminal surface | `px-3 py-2` inset inside `bg-term`; fills remaining height | static layout |
| CRT theme change (phosphor/amber/ice) | Whole-app palette swap (`setTheme` with full `theme.json` merge); status label updates in place | no motion; instant recolor |
| Config reload (font/size/line-height/theme) | Terminal reflows and PTY resizes on the next layout; scrollback capacity stays until next mount | instant; no session restart |
| Selection copy / context-menu paste | Clipboard write on release; bracketed paste text enters at the cursor | no motion; terminal owns selection and cursor |
| Window resize | Terminal reflows to its layout size and `onResize` resizes the PTY; no animation | — |
| Title bar | Static; window dragging handled by the platform | — |

Verification: inspect the running shell in light and dark (plus amber/ice screenshots), hover/press/focus
controls, resize the window (regular and compact), switch locale (`zh-CN`), run a command, select and paste
text, and exit the shell (`exit 3`) to see the status transition. Reduced-motion preference is reported by the
Terminal cursor-blink behavior; verify via a `reducedMotion: true` test open when possible. Current
screenshots live in `docs/screenshots/`.

## Finishing checklist

- Radius: title-bar glyph `r-glyph` (5), status dots capsule, future controls use `r-btn`/`r-seg`.
- Typography: caption-bar name 12/600 `ink-2`; temporary subtitle 12 `ink-2`; status text 12 `ink-2`;
  terminal mono 13/18.
- Spacing: caption bar 36 high with 12pt left + native inset, 4pt right + native inset; status bar 28 high
  with 12pt padding; terminal surface 12pt x / 8pt y; gaps 8/12.
- Alignment: caption bar row centered; status bar space-between; terminal fills the rest.
- Color: `bg-base`, caption/status `bg-elevated` with `sep` borders; terminal `bg-term`; brand cursor and
  brand title-bar tile with `on-success` glyph; no raw hex in TSX.
- States: running/exited/failed states; hover/active/focus/disabled on controls; terminal focus ring
  owned by `nsh/base` Terminal.
- Motion: every line of the inventory above checked in the running app (see changelog for evidence).

## Known design-authority follow-ups (not changed in app; tokens/spec are upstream)

- `light.term` (`#0C0C0E`) differs from `light.ansi-0` (`#0A0A0C`) in `tokens.json`/`design_spec`; the app
  uses `term` for the surface and `ansi-0` for palette entry 0 under Phosphor. Amber and Ice follow their
  token palettes where `ansi-0` equals the theme background (`#0F0D08` / `#080D11`).
- `on-accent` is `#FFFFFF`; white text on `primary`/`danger` is below 4.5:1 in light appearance. Fixing it
  requires a token/spec decision (e.g. a darker on-accent or darker light primary).
- `dark.ink-3` is 3.09:1 on `elevated`; M1 secondary text uses `ink-2` instead of `ink-3`.
- Multi-language shell copy is `en` + `zh-CN` via `locales/app.yml`; adding a language adds its text there
  (`nsh check` verifies keys and `%{name}` placeholders). `nsh.json` does not list `locales` yet because
  `Intl` output only needs the translation languages and English.
