# Admin design system: the Raayti polish spec

This spec sets the visual language of the shop-owner admin (`apps/admin`). The platform console (`apps/platform`) uses it too wherever the two panels share `@raayti/panel-kit` primitives.

- **Scope.** It covers the look: tokens, type, density, action hierarchy and component rules.
- **Code architecture** stays in [`src/design-system/DESIGN_SYSTEM.md`](../src/design-system/DESIGN_SYSTEM.md): tiers, folders, `tv()` and data-slots. That file's §3.10 (Buttons) and §4 (token reference) are rewritten to point here as part of the foundation step (§8.0).
- **Versions.**
  - v1 (2026-12-01) set the sizes, type and action rules.
  - v2 (2026-12-02) replaced the colour system (§2) and the sidebar (§6.11) after the owner's review. §8.C was its rollout.
  - Calm Neutral (2026-12-02) replaces v2's colours in the admin with the owner-approved palette variant A (§2) and rebuilds the top bar to its prototype. The console keeps v2 (§2.9).
- **Source of the values.** Every number here is a decision, not a suggestion. They come from:
  - the owner's Raayti brand board;
  - a read of Linear's production stylesheet and bundles (2026-12-01);
  - a measured audit of the current admin, all 60+ routes in fa, light and dark;
  - for v2 (2026-12-02):
    - the owner's review of the light dashboard;
    - a BEFORE measurement of 10 routes in both themes;
    - a colour study of Radix, Linear, Geist, Primer and Polaris;
    - a nav study of Shopify, Stripe, Linear, WooCommerce and Salla.

    Every v2 ratio was computed, and the chart palettes were run through the dataviz palette validator.
- **Where values live.** Colour values exist once, in `apps/admin/src/styles/globals.css` (Calm Neutral). Platform has its own token blocks in `apps/platform/src/styles/globals.css` (v2). Everything else reads semantic tokens.

---

## 1. Principles

1. **Calm.** Colour means something. The brand violet marks the one action you came to take, checked controls, the current selection, focus, links and the first chart series. Everything else comes from one cool grey scale. No rainbow icon chips, outlined or saturated status pills, or loud chart blocks. (The one tinted icon is a table's type indicator, rationed by §6.3.1: at most two toned types per domain, info or success only.)
2. **Dense, not cramped.** The admin is a tool the owner uses all day. Use 32px controls, 44px rows (56px when a table holds two-line cells), 13px UI text and a 4px spacing grid. Smaller chrome makes room for data. Persian text stays readable through generous line heights, never by tracking or weight tricks.
3. **Premium through restraint, not faintness.**
   - A near-white canvas and white cards; the frame (sidebar, top bar) is the canvas itself.
   - Hairline edges, capped and measured (§2.7).
   - No shadow on cards; shadows only on floating surfaces.
   - One radius family, and one icon size per context.
   - Exact alignment. Hover is instant, while fade-outs and overlays move at 150ms and 260ms.
4. **One loud thing per view.** Each view has exactly one filled primary button (§5). The top bar never has one.
5. **Raayti, not Linear.** Linear supplies the proportions. Raayti supplies the identity: a rationed violet on cool greys in light, a graphite ladder with translucent white lines in dark, and Persian-first typography.

---

## 2. Colour

**Calm Neutral (variant A, 2026-12-02)** replaces the v2 colour system. The owner rejected v2 as "aggressive, borders too strong, inputs and backgrounds look unconsidered" and approved variant A of the palette study (`raayti-palettes/variants/a`: tokens, generator, measured contrast and target screenshots). This section is that variant mapped onto the admin's token names. The console (`apps/platform`) is **not** part of it: it keeps its own v2 tokens and must render unchanged (§2.9).

Three ideas carry it:

1. **Near-white canvas, white paper, hairlines.** Cards are white on a G1 canvas (1.04:1) and separate by a hairline alone (1.25:1). Cards have no shadow; only floating layers do.
2. **Greys are grey.** The neutral ramp shares the brand hue (OKLCH h 286) at chroma 0.012 or less, so it reads as grey, not lavender.
3. **Violet is rationed.** It appears only on the single primary button, checked controls, selection, focus, links and chart series 1. The tab indicator, the active nav fill, avatars, count chips and tags are neutral; the active nav item's icon is the only violet in the sidebar.

Rules that still hold: **HSL triples only, no OKLCH** (`apps/admin/AGENTS.md`); colour literals live only in `globals.css`; components read semantic tokens only (`raayti/semantic-tokens`); panel-kit stays token-only. Every triple is the exact 8-bit round trip of the hex in the variant (`hslToRgb` in `@raayti/panel-kit/contrast` reproduces it), and every ratio below was measured on that hex with the WCAG 2 formula.

**Two layers.**

- **Palette.** Raw triples in `:root`, redefined under `@variant theme-dark`. Not in `@theme`, so they generate no utilities. Names: `--gray-1…12`, `--violet-*`, `--{green,amber,red,blue}-{bg,fg,solid,fill,fill-hover}`, `--series-1…8`, `--brand-purple`, `--on-solid`, `--on-solid-ink`. This document writes them as G3, V9.
- **Semantic.** The tokens in §2.4, which components, panel-kit and charts use.

### 2.1 Neutral scale (`--gray-*`, OKLCH hue 286)

| Step | Light | Job (light) | Dark | Job (dark) |
|---|---|---|---|---|
| G1 | `#FAFAFB` | canvas, sidebar, top bar, outline-button hover | `#0E0E10` | canvas, sidebar, field well |
| G2 | `#F7F7F9` | field fill, wells (`--inset`) | `#151518` | card |
| G3 | `#F3F3F6` | muted: count chips, tracks, tags, neutral pill, skeleton | `#1A1A1D` | wells (`--inset`) |
| G4 | `#F0F0F3` | `--border-subtle`, row rules, chart grid, shell line, table header hover | `#1E1E22` | popover, dialog |
| G5 | `#EBEBEE` | nav guide, secondary hover | `#242428` | muted, neutral pill, skeleton |
| G6 | `#E6E6E9` | `--border`: card edge, outline button | `#2B2B2F` | secondary hover, map land |
| G7 | `#DFDFE3` | `--border-strong`, `--input` (field edge at rest), scrollbar | `#353539` | scrollbar |
| G8 | `#BDBDC2` | disabled text, comparison series | `#4C4C52` | disabled text, comparison series |
| G9 | `#8D8D92` | the only 3:1 grey: `--control`, `--input-hover`, chart 6 | `#6A6A70` | same |
| G10 | `#6C6D72` | low text (`--faint`), placeholders | `#97989E` | low text |
| G11 | `#4C4C53` | medium text, nav labels | `#C0C0C5` | medium text |
| G12 | `#26262C` | high text (15:1 on white, not 18:1) | `#E9E9EC` | high text |

Dark borders are translucent white: 5.5% subtle and row rules, 7% table rule, 8.5% card edge, 11% strong, 12% field edge.

### 2.2 Violet (`--violet-*`, OKLCH hue 289)

| Step | Light | Dark | Job |
|---|---|---|---|
| V1 | — | `#17161F` | dark selected row |
| V2 | `#F6F6FF` | `#1C1A2B` | light selected row and accent pill (C 0.012, a hint); dark selected hover |
| V3 | `#EFEEFF` | `#24203A` | light selected hover and pill edge; dark accent pill |
| V4 | — | `#2D274D` | dark selected / pill edge |
| V5–V8 | `#DFDCFF` · `#C2B8FF` · `#A999FF` | `#372E63` … `#866EEA` | the map ramp; dark V8 is the focus colour |
| **V9** | **`#7654E2`** | same | primary fill, checked controls, light focus, active nav icon (light) |
| V10 | `#6948CD` | `#6F4DD7` | primary hover |
| V11 | `#5E40B8` | `#BBB3FB` | links, accent text, active nav icon (dark) |
| V12 | `#432E86` | `#DCD9FE` | map ramp end |

V9 is the same in both themes, so the primary button looks identical in light and dark. It is a little darker and calmer than the brand (C 0.205 against 0.230): white text on it is 5.08:1, where white on Raayti Purple `#7A5CFF` is 4.37:1. The logo tile keeps the exact brand purple (`--brand-purple`).

### 2.3 Status scales

Each tone has a pale fill (`bg`), a dark same-hue text (`fg`) and a mid `solid` that carries the hue (status dot, donut slice, error edge). Pills and callouts have **no stroke**. A filled tone button or solid count badge needs white text at 4.5:1, which the mid solids do not reach, so it sits on `fill` (the light fg, in both themes) with `fill-hover` 0.05 L darker; amber keeps its own fill with ink text.

| Tone | bg (light / dark) | fg | solid (dot) | fill · hover |
|---|---|---|---|---|
| success h158 | `#E5FBED` / `#13281C` | `#006D42` / `#7BDCA6` | `#1EA662` / `#3BB974` | `#006D42` · `#005D36` |
| warning h60–85 | `#FFF4D7` / `#2E2210` | `#915313` / `#F4C677` | `#E69825` / `#EBA941` | `#E69825` · `#DA8A11` (ink text) |
| danger h22–25 | `#FFEFEE` / `#361C1C` | `#B12C2E` / `#FDA19E` | `#DE3B3D` / `#F3625D` | `#B12C2E` · `#9D1F23` |
| info h245–250 | `#E9F6FF` / `#142533` | `#1C62A0` / `#8FC8F8` | `#3587D3` / `#4FA6E9` | `#1C62A0` · `#0F538D` |
| neutral | G3 / G5 | G11 | G9 | — |

The fills sit at L 0.966–0.97 (light) and 0.255–0.262 (dark), so all four pills are one band and no status shouts.

### 2.4 Semantic layer

The shadcn names keep their jobs (over a thousand call sites), Calm Neutral gives them new values, and a few tokens are new (*new*). Each has a `--color-*` entry in the `@theme inline` map unless noted.

#### 2.4.1 Surfaces

| Token | Light | Dark | Job |
|---|---|---|---|
| `--background` | G1 | G1 | **Canvas** behind cards; also the top bar. |
| `--sidebar` | white | G2 | The frame (sidebar + top bar) is a card-white surface, closed by the `--sidebar-border` line, so it reads as a solid frame around the slightly darker canvas (owner review 2026-12-02). |
| `--card` | white | G2 | Cards, table cards, inspectors. |
| `--popover`, `--dialog` | white | G4 | Menus, selects, popovers, toasts; dialogs, sheets, the palette. |
| `--field` | G2 | G1 | **Filled** inputs, select and date triggers, textareas, the top-bar search. In dark the field is a darker well. |
| `--inset` | G2 | G3 | Wells inside a card: card footers, code, drop zones, addons, the stat-tile icon chip, and the table header band (through `--table-header`). |
| `--muted` | G3 | G5 | Count chips, tracks, tags, segmented track, avatar fallback. |
| `--overlay` | ink 32% | black 60% | Scrim. |

#### 2.4.2 States

| Token | Light | Dark | Job |
|---|---|---|---|
| `--accent` | ink 3.5% | white 3.5% | Hover on any plane (rows, menu items, ghost buttons, nav rows). |
| `--pressed` | ink 6% | white 6.5% | Pressed. |
| `--secondary` / `-hover` | G3 / G5 | G5 / G6 | The neutral pill and the quiet secondary button. |
| `--selected` / `-hover` | V2 / V3 | V1 / V2 | Selected row, checked item, `aria-pressed` toggle: a violet hint, never a ring or a stripe. |
| `--selected-border` | V3 | V4 | The whisper edge of a brand-washed chip. |
| `--accent-subtle` / `-foreground` *(new)* | V2 / V11 | V3 / V11 | The accent pill and the active filter chip. |
| `--primary` / `-hover` / `-foreground` | V9 / V10 / white | V9 / V10 / white | Fills only. Accent text is `--link`. |

#### 2.4.3 Borders, fields and focus

| Token | Light | Dark | Job |
|---|---|---|---|
| `--border-subtle` | G4 (1.14:1) | white 5.5% | Row rules, dividers inside a card, the tab rule. |
| `--border` | G6 (1.25:1) | white 8.5% | Card edges, popovers, menus, dialogs; outline buttons (via `--button-border`). |
| `--border-strong` | G7 (1.33:1) | white 11% | Rare emphasis: dashed chips, drop zones, the chart cursor. |
| `--table-rule` *(new)* | G6 (1.25:1) | white 8.5% | The rule under a table header. |
| `--table-separator` *(new)* | G7 (1.33:1) | white 11% | The inset tick between table header cells (the column separators). |
| `--input` | G7 (1.33:1) | white 12% | Field edge **at rest**. Soft on purpose: the fill, the label above and a 4.5:1 placeholder identify the field (WCAG 1.4.11 Understanding: a control needs no 3:1 boundary when identifiable otherwise). |
| `--input-hover` | G9 (3.30:1) | G9 (3.39:1) | Field edge on hover. |
| `--control` *(new)* | G9 | G9 | Checkbox, radio and switch-off edge (3:1): these have no label inside them. |
| `--control-fill` *(new, no utility)* | white | G1 | The unchecked box. |
| `--ring` | V9 (5.08:1) | V8 (4.71:1) | Focus outline and focused-field edge. |
| `--focus-halo` *(new)* | V9 at 16% | `#967CF0` at 26% | The 3px halo around a focused field (`ring-[3px] ring-focus-halo`). |

If the owner or an auditor asks for the strict reading of 1.4.11, set `--input: var(--gray-9)` and `--input-hover: var(--gray-10)` in both theme blocks; nothing else changes.

#### 2.4.4 Text

| Token | Light | Dark | Job |
|---|---|---|---|
| `--foreground`, `--foreground-heading` | G12 | G12 | High: values, titles, active labels. |
| `--muted-foreground` | G11 | G11 | Medium: body labels, nav labels, descriptions. |
| `--faint` | G10 | G10 | Low (AA): help, meta, placeholders, axis text, idle icons. |
| `--disabled` | G8 | G8 | Disabled labels (exempt). |
| `--link` | V11 | V11 | Links and accent text. Never `text-primary`. |

#### 2.4.5 Status tokens

| Token | Utility | Value | Job |
|---|---|---|---|
| `--{tone}` | `text-{tone}`, `border-{tone}` | fg | Tone text, tone icon, invalid edge. |
| `--{tone}-subtle` | `bg-{tone}-subtle` | bg | Pill, callout, banner, toned hover. |
| `--{tone}-border` | `border-{tone}-border` | bg (same as the fill) | Kept so callouts and toned outlines need no change: they render borderless. |
| `--{tone}-dot` *(new)* | `bg-{tone}-dot` | solid | Status dot, donut slice. |
| `--{tone}-solid` / `-hover` | `bg-{tone}-solid` | fill / fill-hover | Destructive confirm, toned primary, solid count badge. |
| `--{tone}-foreground` | `text-{tone}-foreground` | white (warning: ink G12) | Text on the solid. |

`--{tone}-emphasis` is gone (nothing used it).

#### 2.4.6 Sidebar and top bar

| Token | Light | Dark | Job |
|---|---|---|---|
| `--sidebar-foreground` | G11 | G11 | Inactive nav labels. |
| `--sidebar-accent` | ink 6% | white 7% | Active nav item: a neutral wash (with `shadow-xs`). |
| `--sidebar-accent-foreground` | G12 | G12 | Active nav label. |
| `--sidebar-accent-icon` *(new)* | V9 | V11 | The active item's icon: the only violet in the sidebar. |
| `--sidebar-chip` | G3 | G5 | Count chip (a full pill, G11 digits). |
| `--sidebar-primary` | `#7A5CFF` | same | The logo tile. |
| `--sidebar-border` | G7 | white 11% | Sidebar edge, brand-cell rule, footer rule, top-bar bottom rule. One step firmer than card edges so the frame (sidebar + top bar) reads clearly against the canvas (owner review 2026-12-02). |
| `--sidebar-guide` *(new)* | G5 | white 8% | The vertical guide beside a group's children. |

The top bar is 52px (the sidebar's brand cell matches): the filled 280×34 search field with `Ctrl` `K` keycaps at the inline start; at the inline end the quiet storefront actions (icon + label), an 18px divider, the theme toggle, the bell (an ink unread dot) and the 28px neutral initials avatar. Everything is a 28px ghost.

#### 2.4.7 Elevation

| Token | Light | Dark |
|---|---|---|
| `--shadow-xs` | `0 1px 1px` ink 4% (buttons, fields, the active segment and nav item) | none |
| `--card-shadow` *(hook, no utility)* | none | none |
| `--shadow-popover` | `0 2px 4px -2px` 6% + `0 10px 24px -6px` 12% | `0 2px 6px` 30% + `0 16px 36px -8px` 55% black |
| `--shadow-modal` | `0 4px 8px -4px` 6% + `0 20px 44px -10px` 16% | `0 4px 10px` 30% + `0 24px 48px -12px` 60% black |

One separation cue per surface: cards use the hairline only. The skeleton is G3 → G1 (dark G5 → G6), the scrollbar thumb G7 (G8 on hover).

#### 2.4.8 Panel-kit hooks

The primitives are shared with the console, which must not change, so the Calm Neutral treatments that differ in structure read **optional hooks with a fallback to the console's token**. The admin defines them; the console does not, and computes exactly what it did before.

| Hook | Read by | Admin value | Console fallback |
|---|---|---|---|
| `--card-shadow` | `Card` root | `none` | `--shadow-xs-value` |
| `--control`, `--control-fill` | `Checkbox`, `RadioGroup`, `Switch` off track | G9, white / G1 | `--input`, `--field` |
| `--table-header`, `--table-header-hover`, `--table-rule`, `--table-separator`, `--table-header-foreground` | panel-kit `TableHead` (every table header) | `--inset` (G2 / dark G3), G4 / dark G5, G6, G7, `--muted-foreground` | `--inset`, `--muted`, `--border-strong`, `--border`, `--muted-foreground` |
| `--button-border`, `--button-hover` | `outline` button | `--border`, G1 (dark G5) | `--border-strong`, `--secondary` |
| `--tabs-rule` | `Tabs` list rule | `--border-subtle` | `--border` |
| `--{tone}-dot` | `Badge dot tinted` | the tone solid | `--{tone}` |

`Badge` also gained the opt-in `tinted` flag: with `dot`, a borderless pill tinted by its tone (the admin's status pill). Every admin table (`data-grid`, the simple `DataTable`, the hand-rolled lists) renders its header cells through `TableHead`, so they read the same hooks. The console's `.console-table` keeps its own band colour and height but inherits the rule, the separators and the shared trigger.

### 2.5 Focus

| Element | Treatment |
|---|---|
| Buttons, tabs, links, nav rows, checkboxes | 2px `outline-ring`, offset 2 (nav and list rows inset). |
| Fields, selects, the top-bar search | edge `border-ring` plus the halo (`ring-focus-halo`, or the panel-kit `ring-ring/20`). |
| Inside menus and lists | No ring; the highlighted row (`bg-accent`) is the focus. |

The outline is V9 in light (5.08:1 on white, 4.87 on the canvas) and V8 in dark (4.71 on the card, 4.99 on the canvas).

### 2.6 Charts

All series share one band (L 0.56–0.64, C 0.11–0.17 light; L 0.70–0.76 dark), so none shouts. Slot 1 is a violet calmer than the primary.

| Slot | Light | vs white | Dark | vs card |
|---|---|---|---|---|
| `--chart-1` violet | `#745DD0` | 4.98 | `#9D8CF5` | 6.51 |
| `--chart-2` teal | `#009583` | 3.73 | `#43BBA7` | 7.73 |
| `--chart-3` blue | `#2D86C8` | 3.92 | `#58A5E4` | 6.87 |
| `--chart-4` amber | `#C77618` | 3.48 | `#E4A249` | 8.30 |
| `--chart-5` rose | `#C0558D` | 4.26 | `#DE77AB` | 6.36 |
| `--chart-6` grey | `#8D8D92` | 3.30 | `#74747A` | 3.92 |
| `--chart-7` olive *(extension)* | `#668F33` | 3.79 | `#8CB460` | 7.65 |
| `--chart-8` brick *(extension)* | `#BB584A` | 4.56 | `#E68677` | 6.98 |

Slots 7 and 8 extend the variant's six in the same band for the few reports with more series.

| Token | Light | Dark | Job |
|---|---|---|---|
| `--chart-comparison` | G8 | G8 | Previous period, always dashed (decorative; the legend names it). |
| `--chart-other` | G10 | G10 | The donut's folded «سایر» slice and drafts. |
| `--chart-grid` | G4 | white 5.5% | Gridlines, solid. |
| `--chart-area` | V9 at 8% | `#A088F5` at 16% | Area fill under series 1, fading to 0. |
| `--chart-seq-1…5` | V5 · V7 · V8 · V9 · V12 | V5 · V6 · V7 · V8 · V11 | The orders map and heatmaps, light → dark (dark → light in dark). |
| `--map-zero`, `--map-stroke` *(no utility)* | G5, G7 | G6, G7 | The map's empty land and coastline: opaque, because the map resolves tokens to hex. |

**Order-status donut** (the colour follows the status, as in the prototype): completed `--chart-1`, processing `--chart-2`, pending `--chart-3`, on-hold `--chart-4`, cancelled `--chart-5`, failed `--danger-dot`, refunded `--chart-6`, draft and «سایر» `--chart-other`. Device, audience and visitor palettes map to slots 1–3; Web Vitals good / needs improvement / poor to `--chart-2`, `--chart-4`, `--danger-dot`.

The tooltip cursor is a dashed `--border-strong` line; axis text is `--faint`.

### 2.7 Contrast

Measured on the exact hex, translucent tokens composited over the surface they sit on. `apps/admin/src/styles/contrast.test.ts` checks every row below in both themes (§7.5), floors **and ceilings**: the hairlines are capped so a token edit cannot bring the loud borders back.

| Group | Pair | Light | Dark | Target |
|---|---|---|---|---|
| Text | high on card · canvas | 15.04 · 14.42 | 15.04 · 15.92 | ≥ 4.5 |
| Text | medium on card · inset | 8.52 · 7.96 | 10.06 · 9.58 | ≥ 4.5 |
| Text | low on card · canvas · inset · muted | 5.16 · 4.95 · 4.82 · 4.66 | 6.34 · 6.70 · 6.04 · 5.38 | ≥ 4.5 |
| Text | placeholder on field | 4.82 | 6.70 | ≥ 4.5 |
| Text | nav label on sidebar · active label on active item | 8.16 · 12.89 | 10.64 · 13.60 | ≥ 4.5 |
| Text | link on card | 7.24 | 9.51 | ≥ 4.5 |
| Text | white on primary · primary hover | 5.08 · 6.16 | 5.08 · 5.65 | ≥ 4.5 |
| Text | accent pill · high text on selected row | 6.74 · 14.00 | 8.16 · 14.80 | ≥ 4.5 |
| Status | success · warning · danger · info pill | 5.93 · 5.56 · 5.76 · 5.78 | 9.37 · 9.75 · 8.04 · 8.78 | ≥ 4.5 |
| Status | white on success · danger · info fill; ink on warning fill | 6.43 · 6.42 · 6.36; 6.36 | same | ≥ 4.5 |
| Controls | field edge on hover (card · fill) | 3.30 · 3.09 | 3.39 · 3.59 | ≥ 3 |
| Controls | checkbox / radio / switch-off edge | 3.30 | 3.39 | ≥ 3 |
| Controls | focus outline on card · canvas | 5.08 · 4.87 | 4.71 · 4.99 | ≥ 3 |
| Controls | checked fill on card | 5.08 | 3.59 | ≥ 3 |
| Decorative | row rule · table rule · card edge · strong edge | 1.14 · 1.19 · 1.25 · 1.33 | 1.15 · 1.20 · 1.26 · 1.36 | ≤ 1.2 · 1.25 · 1.3 · 1.4 |
| Decorative | field edge at rest | 1.33 | 1.41 | ≤ 1.45 |
| Decorative | card vs canvas · row hover · selected row | 1.04 · 1.04 · 1.07 | 1.06 · 1.06 · 1.02 | ≤ 1.12 · 1.1 · 1.12 |

### 2.8 Alpha

Alpha lives in tokens, not classes (`raayti/no-token-alpha`, §7.4): hover, pressed, the active nav wash, the dark borders, the scrim, the focus halo and the chart area are translucent **tokens**. The class allowlist is unchanged: `ring-ring/*` and `ring-danger/*` focus halos, blur chrome (`bg-card/{80,90,95}`, `bg-background/*`, `bg-popover/95`, `bg-dialog/95`) and overlays on images or the inverse surface.

### 2.9 The console

`apps/platform` keeps the v2 palette (neutral hue 226, violet 262) in its own `globals.css`, and the owner wants it unchanged. Every panel-kit change made for Calm Neutral is a hook with a console fallback (§2.4.8) or an opt-in prop, and the console was verified pixel-identical before and after (overview, tenants, plans, settings, light and dark). One deliberate exception (2026-12-03): the shared table header. Every panel's tables now carry the column separators and the header rule from `TableHead`, in the console's own tokens (`--border`, `--border-strong`); `.console-table` keeps its inset band and its height, and its sortable headers use the shared trigger.

### 2.10 Token meaning: every role, what it means, where it must not go

A colour token is a meaning, never a hue (owner, 2026-12-03: "raw colors are bad; tokens require meaning to be used in the code"). `raayti/semantic-tokens` keeps palette steps out of the code; this table keeps each semantic token on its own job. When a screen needs a colour for something no row names, add a token for that meaning (in both panels' `globals.css`, light and dark, with a `--color-*` entry) instead of borrowing the nearest hue. Two tokens may share a value today (`--required` and `--danger` were both red, `--star` and `--warning-dot` are both amber); a re-theme of one must never drag the other along.

**Status and brand roles**

| Token | Means | Never for |
|---|---|---|
| `success*` | Something worked or is in a good state: paid, completed, in stock, connected, verified. | A change for the better (`positive`), a decorative accent, a discount amount. |
| `warning*` | Needs attention soon: low stock, a soft check that fails (missing alt text), a deadline within 7 days, an unhealthy-but-working state. | A highlight, an active filter, a "new" badge, a featured or starred item (`star`), an unsaved change (`changed`). |
| `danger*` | Failed, blocked, destructive or invalid: errors, delete, out of stock, cancelled. | The required `*` (`required`), a change for the worse (`negative`), a sale price (`sale`), the notification dot (`notification-dot`). |
| `info*` | A neutral, informational status or callout: processing, an update in an import, a tip box. | An unsaved or new marker (`changed`), decoration. |
| `{tone}-foreground` | Text on the `{tone}-solid` fill only. | Text on the pale `{tone}-subtle` fill (that is the bare `text-{tone}`). |
| `{tone}-border` | An edge. | Text (`raayti/borrowed-colour` checks it). |
| `primary*` | The one primary action, checked controls (checkbox, radio, switch on, the chosen day), progress fills, the current step. | Decoration, a logo tile (`sidebar-primary`), an unread dot (`unread-dot`), drag and drop (`drag-indicator`), data bars and sparklines (`chart-*`), an avatar. |
| `link` | Links. | A check mark, an active tab, a count on a selected chip (`selected-foreground`), decorative accent text and icons (`accent-subtle-foreground`). |
| `ring` | Keyboard focus. | Selection (`selected-edge`), drag and drop (`drag-indicator`). |
| `selected*` | A selected row, a checked item, an `aria-pressed` toggle. `-edge` is the strong edge around a selected tile or option card where a tint cannot read; `-foreground` the check, active tab or count that marks the selection. | A drop zone (`drop-target`), an unread row (`unread`), a brand-washed card (`accent-subtle`). |
| `accent` | The hover / highlight wash (shadcn's name). | Anything that is not hover or the keyboard-highlighted row. |
| `accent-subtle*` | Brand decoration: the accent pill, the active filter chip, a washed hint card, a decorative icon chip, accent text (a "suggested" mapping). | Selection or state. |
| `overlay` | The modal scrim behind dialogs, sheets and the palette. | A shade at a scrolled edge (`scroll-shadow`), a veil over a photo (`scrim`). |
| `chart-*` | Data: series, data bars, sparklines, the map ramp; `chart-status-*` / `chart-vital-*` follow the status they count. | UI state (selected, active, warning). |
| `star` | A rating, a favourite, a default or pinned item. | Anything else amber. `raayti/star-colour` keeps status tones off stars. |
| `sidebar-primary` | The logo tile. | Buttons, decoration. |

**Meaning tokens** *(new, 2026-12-03)*

| Token | Light / dark (admin) | Means | Replaces |
|---|---|---|---|
| `positive` / `negative` | green fg, red fg | A change or sentiment for the better / worse: KPI deltas, review pros and cons, a recommendation, a figure below zero. | `text-success` / `text-danger` on deltas, pros, cons, negative figures; the sparkline's tone strokes. |
| `required` | G11 (the medium text) | The required-field `*`. | `text-danger` in `Label required`, `text-muted-foreground` in record fields and the image dialog. |
| `changed` | amber solid | An edit not saved or not live yet: a coupon added in the order editor, a page's unpublished design. | `text-info`, `bg-warning`. |
| `unread`, `unread-dot` | V2 / V1, V9 | An unread notification row and its dot. | `bg-selected`, `bg-primary`. |
| `notification-dot` | red solid | The top-bar bell's "new notifications" dot. | `bg-danger-dot`. |
| `sale`, `sale-subtle` | red fg, red bg | A price cut as the shopper sees it (a deal's discount badge). | `danger`. |
| `drop-target` | V2 / V1 | A zone, row or folder that will take the drop. | `bg-selected`. |
| `drag-indicator`, `-foreground` | V9, white | The line, edge or chip that marks the lifted item and where it lands (column drop line, image insertion bar, tiptap drop cursor, the dragged chip's ring). | `bg-primary`, `ring-ring`, `border-ring`, `border-primary`, `text-link`. |
| `selected-edge` | V9 / V8 | The strong edge around a selected media tile, gallery image, option card, active template, editor node. | `ring-ring`, `border-ring`, `border-primary`. |
| `selected-foreground` | V11 | The mark of a selected / current item. | `text-link`. |
| `accent-subtle-border` | V3 / V4 | The edge of the accent pill or a washed card. | `border-selected-border`. |
| `inverse-danger` | red bg / red fg | Destructive text on the inverted bulk bar. | `text-danger-border dark:text-danger`. |
| `on-swatch` | white | Text on a colour the shop picked (its brand-colour swatch). | `text-primary-foreground`. |
| `control-thumb` | white | The switch thumb. | `bg-white`. |
| `scroll-shadow` | G6 / black 60% | The shade at a scrolled edge (pinned table columns, the console's sticky end column). | `from-border`, `dark:from-overlay`. |
| `scrim`, `scrim-strong` | black 45%, 70% (both themes) | The veil over a photo: outside the avatar crop window, behind a caption on a tile. | `rgb(0 0 0/0.45)`, `from-black/45`, `from-black/70`. |
| `on-scrim`, `on-scrim-edge` | white, white 80% | Text on that veil; the edge of a control or crop window on a photo. | `text-white`, `ring-white/80`, `border-white/80`. |
| `media-stage` | black | The stage behind a full-size image or video. | `bg-black`. |

The console defines the same names in its own scales (`--required` stays its danger red, `--selected-edge` its ring violet) so panel-kit renders the same, plus three console-only roles: `avatar` / `avatar-foreground` (the operator's initials tile), `hero-accent` (the accent stat tile's glow and sparkline) and `sparkline` (the default sparkline stroke, formerly `accent-cyan`). Its `--sidebar-primary` holds the console violet, which is what its logo tile has always worn.

**Lint.** `raayti/no-literal-colour` bans `black` / `white` utilities and colour literals in class strings (`shadow-[…rgb(…)]`, `bg-[#…]`); printed documents (invoice, packing slip) are drawn by the API as PDFs, not here. `raayti/borrowed-colour` flags primary / selection / focus / link classes applied under a drag or drop condition, borrowed roles under an `unread` condition, gradients from `overlay` or a border token, a border token used as text, `text-{tone}-foreground` on `bg-{tone}-subtle`, and a coloured `*` that is not `text-required`. `raayti/star-colour` covers stars.

---

## 3. Typography

**Fonts.** The fonts are unchanged:

- `html[lang=fa]`: Vazirmatn first, then Inter for Latin runs.
- en: Inter first.

Both come from `next/font` and are variable.

**Type tokens.** Add these tokens in a plain `@theme` block, not `@theme inline`, so they stay live custom properties. Then override the fa line heights under `html[lang="fa"]`, next to the existing `--font-sans` override. Panel-kit primitives use these names, so platform defines them too.

| Token | Size | Line height: en / fa | Weight | Use |
|---|---|---|---|---|
| `text-micro` | 11px | 16 / 18 | 500 | digits and kbd only: tab counts, shortcut hints, badge counts. **Never Persian words.** |
| `text-meta` | 12px | 16 / 20 | 400 (500 in headers and badges) | secondary lines, table headers, badges, helper and error text, sidebar group labels, timestamps |
| `text-ui` | **13px** | 20 / 22 | 400; **500 on controls** | the default: rows, cells, menus, inputs, buttons, tabs, nav items |
| `text-body` | 14px | 20 / 24 | 400 | reading copy (descriptions, dialog body, empty-state line); **card and section titles at 600** |
| `text-heading` | 16px | 24 / 26 | 600 | dialog titles, inspector titles on detail pages, settings section headings |
| `text-page` | 18px | 26 / 28 | 600 | page `h1` (one per page) |
| `text-kpi` | 22px | 28 / 30 | 600, `tabular-nums` | stat tile values |

**Rules**

- **Base sizes.** `body` is set to `text-ui`. `text-sm` (14) and `text-base` (16) are no longer the default for UI, and the sweep replaces `text-sm` in panel-kit primitives with `text-ui`.
  - **The fa base is 13px, not 14px.** The extra Persian line height (22px) carries readability, and a 13px base is what makes the panel "a little smaller".
  - The size is one token. If the first section's screenshots read too small, move `--text-ui` to 14px for fa only, under `html[lang="fa"]`. That is a single-line change.
- **Weights.** Use 400, 500 and 600 only. 700 is for the PDFs the API draws only.
- **No tracking on Persian.** Remove `tracking-tight` from headings. If en needs tracking, scope it with `en:` or `lang` selectors; Inter can take `-0.01em` at 18px and up.
- **No `uppercase`.** It does nothing in fa and shouts in en.
- **Numerals.**
  - Every user-facing number goes through `#/lib/format`, so fa shows Persian digits. That includes phone numbers, which today show a mix of Latin and Persian digits.
  - Tables, KPIs, money and counts use `tabular-nums`.
  - Machine strings that people copy into other systems (SKU, coupon code, IBAN, API ids, emails) render as Latin in `<bdi dir="ltr">`.
- **Monospace.** Use `font-mono` only for Latin machine strings: coupon codes, SKUs, API keys. **Never for Persian or for slugs.** A Persian slug in mono breaks the letter joins; use the UI font with `<bdi dir="ltr">`.

---

## 4. Density and sizing

### 4.1 Spacing and radius

**Spacing** is a 4px grid with 2px half-steps: `0.5 1 1.5 2 3 4 5 6 8 12`, which is 2, 4, 6, 8, 12, 16, 20, 24, 32 and 48px. Avoid odd steps such as `2.5` or `3.5` except inside control paddings.

**Radius.** `--radius: 0.5rem` (8px). Today it is 10px.

| Token | Value | Use |
|---|---|---|
| `rounded-sm` | 4px | checkbox, kbd, count chip, color swatch |
| `rounded-md` | 6px | buttons, inputs, selects, menu items, nav items, filter chips |
| `rounded-lg` | 8px | cards, table cards, popovers, menus, toasts, inspector |
| `rounded-xl` | 12px | dialogs, sheets (inner edge), command palette |
| `rounded-full` | | status and label pills, avatars, switch, segmented "pill" tabs |

`rounded-2xl` and anything larger is banned in admin. It shows up in 9 files today; the sweep removes them.

### 4.2 Shadows

The values are in §2.4.7. In dark, a shadow never separates anything: the lightness ladder and the edges do.

| Surface | Shadow |
|---|---|
| Cards, table cards, inspectors, stat tiles | none: the hairline alone (`--card-shadow: none`) |
| The sidebar's active item, the active segment of a SegmentedControl, buttons, the top-bar search | `shadow-xs`: a 4% 1px drop in light, none in dark |
| Badges, pills, chips | none |
| Popovers, menus, selects, tooltips, toasts, the sticky action bar | `shadow-popover` |
| Dialogs, sheets, the command palette | `shadow-modal` |

### 4.3 Controls (panel-kit `size` scale, re-based)

| Size | Height | Font | Padding inline (text / icon side) | Gap | Icon | Use |
|---|---|---|---|---|---|---|
| `xs` | 24 (`h-6`) | `text-meta` 500 | `px-2` / `px-1.5` | 4 | 14 | filter chips, inline row actions, pill toggles |
| `sm` | 28 (`h-7`) | `text-ui` 500 | `px-2.5` / `px-2` | 6 | 16 | **top bar, page-header actions, toolbars, card headers** |
| `md` (default) | 32 (`h-8`) | `text-ui` 500 | `px-3` / `px-2.5` | 6 | 16 | forms, dialog and sheet footers |
| `lg` | 36 (`h-9`) | `text-body` 500 | `px-4` / `px-3` | 8 | 16 | signed-out pages and the onboarding wizard only |
| `icon-xs`, `icon-sm`, `icon` | 24, 28 and 32 squares | | | | 14, 16, 16 | |

- **Inputs, select triggers, comboboxes, number fields and date triggers** match `md`: `h-8`, `px-2.5`, `text-ui`, `rounded-md`, `border-input`, `bg-field`.
  - In toolbars they use `sm` (`h-7`).
  - Textarea: `min-h-16 px-2.5 py-1.5 text-ui`.
  - Switch: `h-4 w-7`. Checkbox: `size-4`.
- **Touch.** Under `pointer-coarse:`, every control moves up one step (md becomes 36, sm becomes 32), rows become 48 and nav items 36. Linear does the same. This is implemented once, in the panel-kit size classes.
- **Motion.**
  - Colour transitions: `transition-colors duration-150 hover:duration-0`. Hover comes in instantly and fades out over 150ms.
  - Popovers and menus: 150ms with `ease-out`. Sheets and dialogs: `--duration-overlay` (260ms) with `ease-overlay`.
  - Keep `motion-reduce:transition-none`.

### 4.4 Shell

| Element | Spec |
|---|---|
| Sidebar | `w-60` (240px) on `bg-sidebar` (N4 light, N1 dark), closed by an inline-end `border-sidebar-border` shell line. The tree, anatomy, collapse rules and footer are in §6.11. |
| Top bar | `h-11` (44px), `bg-background` (the canvas), `px-4`, every control `sm` (28px). Its `border-b border-sidebar-border` continues the brand cell's rule, so the sidebar and top bar read as one frame. Inline-start: mobile menu and search trigger. Inline-end: View shop, Customize shop, separator, bell, avatar. |
| Search trigger | `h-7 w-64 rounded-md border border-border bg-field hover:border-border-strong`: a raised white field on the canvas. Text `text-ui text-faint` (6.24:1, AA in v2). A `text-micro` kbd hint (Ctrl K) on `bg-muted text-faint`. |
| View shop / Customize shop | **ghost `sm`** with a 16px icon and label; icon-only below `lg`. **Never primary.** |
| Bell | ghost `icon-sm` with a 6px `bg-primary` unread dot. The number goes in the popover header, not as a "+۹۰" badge. |
| Avatar | `size-6` |
| Main | `px-6 py-5` (md and up), `px-4 py-4` (mobile), on `bg-background`. From `md` the inline padding comes from the content column (panel-kit `content-width`), not a `md:px-*` class: it grows past the 24px gutter on a very wide screen to centre the page. |
| Content column | Pages are centred in a column of at most `--content-max` (96rem / 1536px) for documents and 112rem / 1792px for list pages (`FillPage`); the canvas fills the rest, and nothing changes below the cap. A page opts out with `contentWidthProps("document" \| "list" \| "full")`. Page-tabs rules and sticky bands span the whole of `<main>` (`bleed-rule`, `bleed-band`) while their content stays in the column. See `apps/admin/AGENTS.md` → "Pages sit in a content column". |
| Page width | Lists and workbenches fill the content column. Settings and form pages are capped at `max-w-[72rem]` and start-aligned, not centred. The one exception is the profile page, which joins the settings layout. Detail (record) pages follow [`detail-pages.md`](detail-pages.md) §1.2 instead: split pages are `max-w-[80rem]`, single-column pages are `max-w-[48rem]`, and both are centred. |

### 4.5 Page header (one component: `PageHeader`)

```
[back?] Title (text-page)  [≤2 badges]                    [outline/ghost sm …] [primary sm]
        subtitle (text-ui text-muted-foreground, optional)
```

- **Layout.** A single row that is at least 32px tall, aligned to the centre when there's no subtitle. Below it comes `gap-3`, then tabs (if any), `gap-3`, the toolbar, `gap-2`, then content.
- **Back link.** A ghost `icon-sm` arrow that points inline-start (direction-aware icon) and sits *before* the title on the same row. It never goes on its own line above the title.
- **Badges.** At most two status badges after the title, in the §6.7 style. A SKU or ID goes in the subtitle, not in a badge.
- **Actions.**
  - All actions are `sm`, in this order inline-end: overflow `…` (ghost `icon-sm`), then outline actions, then the single primary last.
  - The primary always sits at the far inline-end edge (the left in RTL).
- **No icons or avatars in the h1.** The one exception is a provider logo, which may sit before the title on the payment-gateway detail page (§AGENTS provider-logo rule).
- **One component for everything.** Analytics pages, the import and export wizards, histories, workbenches and customer detail all render through `PageHeader`. The ~15 hand-rolled `text-2xl` and `text-xl` headers are removed. Analytics' "refreshed at" note becomes `text-meta text-muted-foreground` in the subtitle, and the one refresh control is a ghost `icon-sm` in the toolbar.

### 4.6 Lists, tables and data-grid

| Part | Spec |
|---|---|
| Row densities | One-line tables: `comfortable` 52 (`h-13`), **`cozy` 44 (`h-11`, the default)**, `compact` 36 (`h-9`). A table with any two-line cell adds 12px at every density: 64 (`h-16`) / **56 (`h-14`)** / 48 (`h-12`). Every row of a table has the same height; the line count comes from the column definitions (`meta: { lines: 2 }` on a data-grid column, `lines: 2` on a simple `DataTable` column), never a per-page class. (v2.1, 2026-12-02: the owner found 44px rows cramped two-line cells against the row edges.) |
| Cell clamp | One-line: 36px content box at cozy and comfortable, 28px at compact. Two-line: 40px at every density. |
| Second line in a cell | The cell type scope runs `text-ui` at line-height 18 and `text-meta` at line-height 16 in both locales, so a stack is 34px. The second line is `text-meta text-muted-foreground` (an SKU, the old price struck through, an end date); never `text-faint`. Prefer a separate column, or drop low-value repeats such as "فروشگاه آنلاین" under the order number, or "دیروز" under a status. |
| Vertical alignment | One rule for every cell kind: centred on the row's middle. A two-line stack centres as a unit; pills, switches, thumbnails, numbers and action buttons sit on the same centre line (inline controls are `vertical-align: middle`, not baseline). |
| Header row | One anatomy, panel-kit `TableHead` (label classes in `TABLE_HEAD_CLASS`, paint in `table-head.css` on `data-slot="table-head"`), all painted on each `<th>` so it survives a sticky header and pinned cells: the tinted band (`--table-header`, the inset G2 / dark G3), a 1px `--table-rule` at the foot, a 1px `--table-separator` tick on each cell's inline-end edge inset to half the band's height (none after the last cell, mirrored under RTL, exactly where the resize handle grabs), `text-meta` 500 labels in `--table-header-foreground` (`--muted-foreground`). Height follows the density: 44 / **40** / 32. The column grip sits at the cell's end. (2026-12-03: the owner found the card-white header with no ticks "barebone"; this replaces the no-band, no-ticks header.) |
| Pinned and hover-revealed cells | Use the row's surface in every state: the row paints its opaque fill plus the hover / focus tint as a background image, and pinned cells inherit both. Their scroll fade inherits the cell's paint through a mask, never a fixed `--card` gradient. |
| Cell padding | `px-3`. The first cell in reading order gets `ps-4`, the last `pe-4`. |
| Separators | `border-b border-border-subtle` between rows, none after the last row, no zebra striping. Column separators live in the header only: the ticks mark the columns, and vertical rules through every row would turn a hairline list into graph paper and fight the pinned-edge shadows. While a column resizes, its edge draws full height in the header. |
| Hover / selected | Hover: `bg-accent`. Selected: `bg-selected`, and `bg-selected-hover` under the pointer. **No ring or border on a selected row.** |
| Thumbnails | 28px (`size-7 rounded-md`) in one-line tables, 32px (`size-8`) in two-line tables, 40px only in detail-page item tables; always on a `bg-inset ring-1 ring-border-subtle` tile with `object-contain` (photos `object-cover`). Avatars 24px one-line, 28px two-line, one initial (§6.3.1). |
| Sort affordance | Label and glyph are one control (`TABLE_HEAD_TRIGGER_CLASS`, `data-table-head-trigger`) whose hit area is the whole cell: the band steps to `--table-header-hover` under the pointer, keyboard focus rings the cell (inset `--ring`), `title` states the sort, the cell carries `aria-sort`. The sorted column's arrow always shows beside a high-text label; an unsorted sortable column's double arrow (and a menu-only column's chevron) shows on hover or focus, always on touch. In an end-aligned (numeric) column the glyph sits before the label. In the data grid the control opens the column menu. |
| Resize handle | 8px on the header cell's inline-end edge. Header hover: the edge full-height in `--border-strong`; handle hover: 2px `--control` with a `col-resize` cursor; keyboard focus or a live drag: 2px `--ring`. Never a filled violet slab. Select and actions columns don't resize. |
| Row actions | Hidden until row hover or focus-within (`opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100`): ghost `icon-xs` buttons plus one `…` menu. Keyboard and touch still reach them (focus-within and `pointer-coarse:opacity-100`). |
| Count cells | Plain `tabular-nums` text, **not pills** |
| Links in cells | The primary column is `text-foreground` 500 with hover underline. **Not violet in every row.** `text-link` is only for inline links in prose. |
| Pagination bar | `h-10 px-4 text-meta`, buttons `icon-xs` ghost |
| Table card | `rounded-lg border border-border bg-card shadow-xs`. Inside a `FillPage` it fills the height, as today. |

The density change touches the AGENTS.md "All rows in a table share one height" paragraph, `data-grid/types.ts`, `table-layout.ts`, `stable-height.test.tsx` and `table-layout.test.ts`. Update all of them in the same commit.

---

## 5. Action hierarchy

### 5.1 The rule

1. **Exactly one primary per view, at most.** A view is what is on screen with no overlay open. The primary is the page's main action, and it sits at the far inline-end of the `PageHeader`.
2. **The top bar never holds a primary.** Customize shop, View shop, the bell and the avatar are all ghost.
3. **Empty states are never primary when the header already has one.** A first-use empty state repeats the create action as a `secondary` button (owner, 2026-12-03: empty states are actionable), so the violet header button stays the one primary. An empty state may carry a primary only when nothing else on screen is primary, and the export-history empty state is the only current case.
4. **Workbenches swap their primary, never stack it.** On the taxonomy pages (tags, brands, categories, attributes, terms), the header "Add …" is primary while the inspector is idle.
   - While the inspector is in create or edit mode, the inspector's commit ("Create tag" / "Save") is the primary, and the header action renders `outline`.
   - The view owns the mode, so it is one prop: `variant={mode === "idle" ? "primary" : "outline"}`.
5. **Card-level actions are never primary.** "Save stock", "Add note", "Run", "Add" on a card, and "Refresh" are `secondary` or `outline` `sm`. Detail pages have **one save**, the header primary, which covers the whole form. A card's own save is merged into it, or becomes `secondary` when it really is an independent commit, such as adding a note.
6. **Dialogs and sheets have one primary each:** the confirm, at the inline-end of the footer, next to a ghost Cancel. While an overlay is open, the page's primary behind it doesn't count.
   - A destructive confirm uses `destructive`.
   - A destructive *trigger* on a page (delete or trash buttons, "Move to trash" in an actions card) is `outline` or `ghost` with `tone="danger"`.
   - A destructive action in a table row is a ghost icon or a menu item, never a filled danger button.
7. **Selected or "on" states are never primary.** Segment selections, weekday chips, the "discount type" choice, stepper current step and "New" badges use `SegmentedControl`, `Toggle` (`aria-pressed`: `bg-selected border-ring text-foreground`; off: `bg-card border-border-strong`) or a neutral badge.
8. **Inline and table actions are ghost icons** (`icon-xs`, with a tooltip).
9. **No disabled primary slabs.** A primary that is disabled because the form is pristine renders with the **outline** look: `disabled:border disabled:border-border-strong disabled:bg-card disabled:text-disabled disabled:opacity-100`. The v1 secondary look vanishes on the v2 canvas (an N4 fill on N3 is 1.05:1). It turns violet when there is something to commit, so the colour itself signals "you have changes". Being off is never a riddle: any button that is unavailable for a reason the person could act on or wonder about takes `disabledReason`, which shows the reason on hover, focus and tap (`raayti/disabled-says-why`). Plain `disabled` is for a request in flight and self-evident ends (previous on the first page, a zoom limit).
10. **Popovers are their own small scope.** A filter popover's "Apply" may be `primary` `xs`, because it is covered by the popover rule: it doesn't count toward the page.

### 5.2 Button variants (panel-kit `buttonVariants`)

| Variant | Classes (beyond the base) | Use |
|---|---|---|
| `primary` | `bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover disabled:border disabled:border-border-strong disabled:bg-card disabled:text-disabled disabled:opacity-100` | the one main action per view, and the dialog confirm |
| `secondary` (**default**) | `bg-secondary text-secondary-foreground hover:bg-secondary-hover data-[popup-open]:bg-secondary-hover` (subtle fill, no border, no shadow) | commits in embedded surfaces, empty-state actions, card-level actions. It lives inside cards; on the canvas, use `outline` |
| `outline` | `border border-border-strong bg-card text-foreground hover:bg-secondary data-[popup-open]:bg-secondary` (filled white so it stays crisp on the tinted canvas; no shadow) | standalone header and toolbar commands (Export, Import, Filters), demoted workbench create |
| `ghost` | `text-foreground hover:bg-accent active:bg-pressed data-[popup-open]:bg-accent`. Icon-only ghost buttons use `text-muted-foreground hover:text-foreground`. | top bar, row actions, icon buttons, Cancel, view options, overflow `…` |
| `destructive` | `bg-danger-solid text-danger-foreground hover:bg-danger-solid-hover` | the confirm in a destructive dialog **only** |
| `link` | `text-link underline-offset-4 hover:underline h-auto px-0` | inline actions in prose and helper text |

- **Tones** (`tone="danger" | "warning" | "success"`):

  | Variant | Toned classes |
  |---|---|
  | `primary` | `bg-{tone}-solid text-{tone}-foreground hover:bg-{tone}-solid-hover` |
  | `secondary`, `link` | `text-{tone}` |
  | `outline` | `border-{tone}-border text-{tone} hover:bg-{tone}-subtle` |
  | `ghost` | `text-{tone} hover:bg-{tone}-subtle` |

  `variant="primary" tone="danger"` stays an alias of `destructive`, and `ConfirmDialog` uses it.
- **Base classes:**
  - `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium text-ui outline-none transition-colors duration-150 hover:duration-0`;
  - the §2.5 focus classes;
  - `disabled:pointer-events-none disabled:opacity-60`, with the same look on `aria-disabled` (a button with a `disabledReason`, which stays focusable and hoverable so its tooltip can open);
  - `aria-invalid:border-danger aria-invalid:ring-danger/20`.

  Icons are 16px by default.
- **Renames and defaults:**
  - `variant: "default"` is renamed `primary`. `default` stays as a deprecated alias for one release, and the lint rule (§7) reports it.
  - **`defaultVariants.variant` becomes `secondary`.** A filled violet button now has to be written `variant="primary"` on purpose, which makes primaries greppable and lintable.
  - **`defaultVariants.size` stays `md`, which is now 32px.**
- **Data attributes.** `Button` emits `data-variant={variant}` next to `data-slot="button"`. The runtime audit (§7.2) and Playwright use it.
- **Badges.** `badgeVariants` gets the same opt-in treatment. The default becomes the neutral `secondary`, and the filled `default` badge is renamed `primary` and kept only for the notification-dot count.

---

## 6. Component rules

### 6.1 Page header
See §4.5.

### 6.2 Tabs, filters and toolbars

- **Page-level views use underline tabs, one style everywhere.** That covers products, orders, returns, coupons, the taxonomy "All / Used / Unused", tax and shipping sub-pages, settings sub-tabs, and the analytics reports (§6.11.5).
  - Built with `CountTabs` or panel-kit `Tabs variant="line"`. The analytics reports are links styled the same way.
  - Triggers are `h-9 text-ui` at weight 500. Inactive triggers are `text-muted-foreground`; the active one is `text-foreground`, with a 2px `bg-foreground` underline (not violet). The list sits on a `border-b border-border` rule.
  - The count is `text-micro text-faint tabular-nums` with no parentheses. `text-faint` is AA in v2: 5.50:1 on the canvas.
  - Tabs scroll horizontally when they overflow, with an edge fade. Orders' 11 tabs are grouped: the main statuses are tabs, and the rest go into a "More" menu tab.
  - The filter-chip segments on the taxonomy pages become these tabs.
- **In-toolbar mode switches** (compare period, granularity, chart or table, metric) use `SegmentedControl size="sm"`.
  - The track is `h-7` on `bg-muted`, with a `border-border-subtle` edge so it still reads on the canvas.
  - The active segment is `bg-card` (`dark:bg-secondary-hover`), `text-foreground`, with a 1px `border-border` and `shadow-xs`.
  - The `variant="primary"` segment style is removed.
  - Audience's "chart / table" toggle uses this control too.
- **The toolbar is one row** under the tabs, `min-h-11`:
  - search at inline-start (`sm`, `w-60`, `bg-field border-input`);
  - then filter chips (`xs` outline "+ Filter", and active filters as `h-6 rounded-md border border-border-strong bg-card text-meta` with a × button);
  - then, at inline-end, view options and refresh (ghost `icon-sm`).
- **Active filter chips** (2026-12-03) sit in a row under the toolbar, not inside it: one `h-6 rounded-md border border-border-strong bg-card text-meta` chip per active filter (search text, each facet value, each toggle) with its own ×, and «پاک کردن همه» at the row's end once two or more are on. The row is the same list the empty state names, so the two never disagree. A status tab is not a chip in this row (the tab already shows it).
- **Scope bar** (`ListScopeBar`, 2026-12-03). A list narrowed to one record (one product's reviews, one customer's orders…) shows it between the header and the tabs: a `min-h-10 rounded-lg bg-accent-subtle` band (the active-selection wash; no stripe, no ring) reading «kind · [24px thumbnail] record name · scoped total», the name linking back to the record, and a ghost «نمایش همه…» with × at inline-end. The `PageHeader` title names the scope («دیدگاه‌های محصول») and its back arrow returns to the record; the tab counts are the scope's. The scope is never a chip or a filter-panel facet, and «پاک کردن همه» keeps it. An empty scoped list is first use in the record's words («این محصول هنوز دیدگاهی ندارد») with the way out («نمایش همهٔ …») or the next step («ثبت سفارش برای این مشتری»).
- **Bulk bar.** It docks in the table card as it does today. The count chip is neutral (`bg-secondary`), not `bg-primary`.
- **Steppers.** Import and export share one `Stepper`: a 16px dot (`bg-primary` when done or current, `border-input` when upcoming), a `text-ui` label, and a 1px `bg-border` connector (`bg-primary` once done). The current step is shown by its text weight, not by a filled pill.

### 6.3 Tables and the data-grid
See §4.6. In short: 44px rows (56px for two-line tables), hairlines, actions on hover, no pills for numbers, no violet links in every row.

#### 6.3.1 Cell vocabulary (2026-12-02)

The owner found the v1 grids "soul-less": every cell had the same weight, every category was a grey chip, and the only colour was a green status repeated on every row. Every table column now renders exactly one of twelve cell kinds. The kinds, their exact classes, the fixed type maps and the plan for each grid live in [`data-grid/CELLS.md`](../src/components/ui/data-grid/CELLS.md#cell-vocabulary-grid-soul-2026-12-02). The kinds are:

- identifier (600, optional copy on hover)
- mono code chip (Latin only)
- entity: a thumbnail or one-initial avatar, then a name at 500 over a muted secondary line
- **type indicator**: a 20–24px circle with a per-type glyph, neutral by default, `bg-{info|success}-subtle text-{tone}` only when the type changes how the row reads (coupon «درصدی» is info, free shipping is success)
- status pill (§6.7)
- amount: digits at 500, the unit muted, danger digits only for negatives in a mixed-sign column
- count, or count with a 4px Base UI `Meter` when a cap exists: neutral `bg-control` fill, warning from 80%, danger at 100%, never violet
- date: relative within 7 days, absolute otherwise, the full date and time on hover; warning or danger tone for deadlines only
- boolean or switch: the check is `text-foreground`, not green
- list (tags, categories, codes): the whole chips that fit, then «+N»; every value in a hover card
- rating: five 12px stars
- `—`

**Restraint**, which applies to every row:

- At most **two coloured accents** per row. If a row would show a third, the lowest-ranked one goes neutral; the ranking, from highest, is attention signals, then status, then rating, then the type indicator.
- One dot-pill column per table. Other states are dotless attention pills, at most one per row.
- One anchor cell per row (500 or 600). Everything else in the row is 400.
- Icons only where they name a category or an action.
- No decorative colour.
- Secondary lines are always `text-meta text-muted-foreground`.
- Blank, not `—`, where empty is a column's norm.

### 6.4 Inspector side panels (taxonomy workbench)

- **Size and surface.** Width `w-90` (360px), `rounded-lg border border-border bg-card shadow-xs`. It sits beside the table with `gap-3`.
- **Header.** `h-11 px-4 border-b`, with the title in `text-body` 600, an optional `text-meta` breadcrumb on the second line, and a close ghost `icon-sm` at inline-end. The filled "New" (تازه) badge goes; use the title "New tag" instead.
- **Body.** `p-4`, `gap-4`.
  - Helper text only where the field is not obvious. Today every field has one.
  - The icon picker is a `size-8` trigger, not a large box.
- **Footer.** `border-t px-4 py-3`, with a ghost Cancel and the commit button. The commit follows the swap rule in §5.1 (4).
- **Idle state.** No dashed box, no CTA and no tutorial. It is one centred line, "Select a tag to edit, or add one from the header", in `text-ui text-muted-foreground` with a 20px muted icon. The help copy moves to a `HelperTooltip` beside the page title.

### 6.5 Cards and stat tiles

- **Card.**
  - `rounded-lg border border-border bg-card shadow-xs`. There is no drag handle and no collapse chevron by default; collapsing is opt-in for long optional sections only.
  - Header: `px-4 pt-3.5 pb-0`, title `text-body` 600, optional `text-meta text-muted-foreground` description, actions as ghost or outline `sm` at inline-end.
  - Body: `p-4`, `gap-3`.
- **No card inside a card.** Group content inside a card with a `divide-y divide-border-subtle` list, or a `rounded-md bg-inset p-3` well with no border. The well is 1.13:1 against the card in light, so tiles inside a card (the dashboard's customer summary) no longer look empty.
- **Stat tile.**
  - `p-4`, with a `text-meta font-medium text-muted-foreground` label (no uppercase) and the value in `text-kpi text-foreground-heading tabular-nums`.
  - **The third line is always present.** It is the delta in `text-meta` (`text-success` or `text-danger`, with a 12px arrow), or, when there is no comparison, a `text-meta text-faint` context such as «امروز» or «۳۰ روز اخیر». Every tile in a row then has the same three lines.
  - **The icon sits in a chip:** a 28px `rounded-md bg-inset` square holding a 16px `text-muted-foreground` glyph, at inline-end. Neutral only: no tone or brand chips.
  - Tiles in a row have equal widths: `grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]`, never a 3+2 split.
- **Charts.**
  - Colours, gridlines, axis text and fills follow §2.6. There is one brand series (`--chart-1`), and the comparison series is `--chart-comparison`, dashed.
  - Meaning palettes (order status, device, Web Vitals) are drawn as thin bars, small donuts with at most 5 slices (the rest folds into «سایر»), or legend dots. Never as 48px solid blocks.

### 6.6 Empty states (`#/components/empty-state`, 2026-12-03)

One component, `EmptyState`, for every empty surface in the admin: lists, cards, widgets, popovers. The console keeps panel-kit's quieter primitive; the admin's `#/components/ui/empty-state` path re-exports the admin one.

- **Three intents** (`intent`). Pick it with `pickEmptyIntent({ filtered, allClear })`: filters win, then good news, then first use.
  - `first-use`: nothing was ever created. A one-line title, one sentence on the value, then the create action (`secondary`, it repeats the header primary on purpose, §5.1 (3)) and an optional quieter second (import, a related page). The drawing carries its violet tint.
  - `no-results`: a search, filter or tab hides everything. Say so, name each filter as a removable chip, and lead with the way out: "Clear filters" / «پاک کردن فیلترها», "Show all" / «نمایش همه», "Clear search". The drawing goes neutral and gets a magnifier badge.
  - `all-clear`: nothing needs the owner (no returns waiting, no spam, nothing failed). Calm reassurance, no action, a success-tinted check badge.
  - A failed load is **not** empty: it keeps its error state with a retry. Never use a reload icon for "empty".
- **Three sizes** (`size`).
  - `page`: a list page or a card that fills a frame. 160px drawing, `text-heading` title, `text-body` line (`max-w-sm`), actions `mt-5`. Bounded at `min-h-80` and optically centred (more padding below than above).
  - `card` (default): a section of a detail page or a dashboard widget. 112px drawing, `text-body` title, `text-ui` line.
  - `inline`: pickers, menus and popovers. No drawing; an optional 20px icon and one line.
- **Spot illustrations** (`illustrations.tsx`). One original line drawing per domain on a 160×120 canvas: `orders`, `returns`, `products`, `customers`, `coupons`, `media`, `search`, `notifications`, `analytics`, `shipping`, `location`, `pages`, `reviews`, `messages`, `payments`, `receipt`, `activity`, `categories`, `files`, `generic`. Same grammar for all: a backdrop disc, the object on paper, one grey shade, a 1.75px muted line, at most one violet tint. Colours come only from the `--illo-*` tokens in `globals.css` (light and dark), never literals; no text inside; `aria-hidden`; drawings with a direction (`returns`, `shipping`) mirror under RTL. Add a domain by adding its name to `EMPTY_ILLUSTRATION_NAMES` and a drawing; `empty-state.test.tsx` fails until both exist.
- **Lists get it for free.** The data-grid `DataTable` resolves the state itself (`resolveGridEmpty`): `hasActiveFilters` → no results with `activeFilterChips` and "Clear filters"; `emptyAllClear` → all clear; otherwise first use with `emptyAction` / `emptySecondaryAction` (`{ label, href }` or `{ label, onClick }`). Pass `emptyIllustration` for the domain. A status tab counts as a filter: add it as a chip whose remove switches back to «همه». The simple `DataTable` takes an `<EmptyState size="page">` as `emptyState` and `isLoading` so it never shows empty mid-flight.
- **Placement.** A list that settles with zero rows keeps its full-height card with the empty state centred in it; the "0 of 0" pager goes and the grid never scrolls sideways. It is never a dashed box unless it is a drop zone.
- **Copy (fa first).** Short and specific: say what is missing and why it matters, in the shop's words («کاتالوگ شما هنوز خالی است», «همه‌چیز رسیدگی شده»). No "No data", no blame, no exclamation marks.
- **Drop zones** (media, import, product images) keep a dashed `border-input` border on `bg-inset`, `rounded-lg`, and a height of at most 160px (`min-h-40`) when empty. Today it is about 290px. While a file is dragged over, the zone turns `border-ring bg-selected`.

### 6.7 Badges and pills

- **Status pill (the default).**
  - `h-5 rounded-full px-2 gap-1.5 text-meta font-medium bg-{tone}-subtle text-{tone}`: a **borderless tinted pill**.
  - It has a leading 6px dot in the tone's mid solid (`bg-{tone}-dot`), which carries the hue; neutral is `bg-secondary text-muted-foreground` with a `bg-control` dot.
  - This is what `StatusBadge` renders, and what panel-kit `<Badge dot tinted tone=…>` renders.
- **Attention pill** (for states that need action: out of stock, payment failed, awaiting review):
  - `h-5 rounded-full px-2 text-meta font-medium bg-{tone}-subtle text-{tone}`.
  - The classes are the same in both themes, with no `dark:` duplicate. Step 11 on step 3 measures at least 5.66:1 in light and 5.99:1 in dark.
  - Use at most one per row.
- **Neutral label / chip** (guest, type, variants): `h-5 rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground` (6.99:1 light, 7.62:1 dark).
- **Count chip:** `h-4.5 min-w-5 rounded-full bg-muted px-1.5 text-micro font-semibold tabular-nums text-muted-foreground`.
- **Tag** (product tags, chips in a field): `rounded-md bg-muted px-2 text-meta text-muted-foreground`, no edge.
- **Callout / banner:** `calloutClass(tone)` (`components/record/next-step.tsx`): `rounded-lg border px-3 py-2.5` on a pale wash of the tone with a hairline of the same hue. Title and icon `text-{tone}`, body `text-foreground`. A `secondary` or `outline` button on it turns white with the tone's text and edge by itself (`.callout` in `globals.css`); never put a grey fill on a coloured surface.
- **Consistency.** One status maps to one tone everywhere. Active is success on customers, payments and deals alike. The map lives in one `status-tone.ts` per domain.
- **Banned:**
  - filled tone badges (a solid is only for a count badge);
  - outlined pills of any colour;
  - alpha tints (`bg-success/10`, `dark:bg-success/14`);
  - mono chips for Persian;
  - more than two badges next to a title.

### 6.8 Forms

- **Labels.** `text-ui` 500 `text-foreground`, with `gap-1.5` to the control. Required is marked with `*` in `text-muted-foreground`, not red.
- **Helper text.** `text-meta text-muted-foreground`, only when it adds something the label doesn't say. Validation errors use `text-meta text-danger` and replace the helper. The control gets `aria-invalid`, which paints `border-danger` and, on focus, a `ring-danger/20` halo.
- **Layout.**
  - Fields stack with `gap-4` and sections with `gap-6`.
  - Short fields pair up in `lg:grid-cols-2`.
  - Each section is a card with a `text-body` 600 title.
- **Saving.**
  - Detail and settings pages save from the **page header primary**, which renders disabled with the outline look until the form is dirty (§5.1 (9)) and says why. Ctrl/⌘ S also saves.
  - There is one placement only. The sticky bottom save bar and the side "Actions" card save go away; Settings' and Profile's footer saves move up to the header.
  - Switch-only settings keep settle-then-persist and have no Save at all.
- **Prefix and suffix groups** (slug, price) use `md` (32px) and sit inside the input border. The addon is `text-meta text-muted-foreground`.

### 6.9 Dialogs and sheets

- **Dialog sizes:** `sm` 400, `md` 480 (default), `lg` 640, `xl` 800.
  - Forms and the command palette open 12vh from the top; confirms are centred.
  - Padding `p-5`. Title `text-heading`, description `text-body text-muted-foreground`, footer `pt-4 gap-2` at inline-end with ghost Cancel then the primary.
- **Sheet widths:** 400, 480 (default), 560, 640.
  - Header `h-12 px-4 border-b`, with the title in `text-body` 600 and a close `icon-sm`.
  - Body `p-4`.
  - Footer `border-t px-4 py-3`, sticky.
- **Media detail.** This is a sheet with the preview at most 360px tall. There is no dead space under the image.
- **Sheets are URL sheets and they stack.** A record or sub-task sheet lives in `?sheets=` (Back closes it, a reload restores it; see `apps/admin/AGENTS.md` → Sheets). A buried layer sits one 1.5rem step out from the layer above it, under that layer's scrim; the top layer's header starts with a ghost Back arrow (`icon-sm`) to the layer below; Esc closes only the top. A missing record says so inside the sheet (`SheetNotFound`), never an empty panel.
- **Scrim:** the `--overlay` token. Focus moves into the first field with the §2.5 input focus (no 3px glow).

### 6.10 Menus and the command palette

- **Menu popup:** `p-1 rounded-lg border bg-popover shadow-popover`, never narrower than its trigger: `min-width: max(--anchor-width, --menu-min-width)` with an 11rem default. Set a different floor with `[--menu-min-width:14rem]`, never a `min-w-*` class (it would drop the trigger match). Select popups grow with their longest option from the trigger width up to 24rem.
  - Item: `h-8 px-2 gap-2 rounded-md text-ui` (`h-10` on touch), with a 16px `text-muted-foreground` icon at inline-start, the label, and a shortcut in `text-micro text-faint` at inline-end.
  - Highlighted item (pointer or keyboard): `bg-accent`, no ring. Destructive item: `text-danger`, highlighted `bg-danger-subtle`. Separator: `my-1 bg-border`, bleeding to the popup edges. Section label: `h-7 px-2 text-meta font-medium text-muted-foreground`.
  - Motion: options lists share `MENU_MOTION_CLASS` (fade, scale from 0.95 and a 4px glide out of the trigger, 150ms in and 100ms out; reduced motion keeps only the fade).
- **Selected option: a check at the END, never a dot (owner's call, 2026-12-03).** One rule for every single-choice list: menu radio items, `Select`, single `Combobox`, single filter options, the grid's density, pickers.
  - The chosen row shows a 16px `Check` in `text-foreground` at the inline END and its label turns `font-medium text-foreground`. There is no leading indicator: no dot, no circle, no leading check.
  - The end slot is always rendered (empty when unselected), so labels never shift as the choice moves. It mirrors under RTL through `ms-auto`.
  - A selected row is not filled; fill is only the highlight (`bg-accent`).
  - **Many choices keep a checkbox at the START** (menu checkbox items, `MultiCombobox`, multi filter options, column visibility): an empty box says "you can tick several", which an absent check cannot. Never mix the two in one list.
  - Build it from the primitives: `DropdownMenuRadioGroup` + `DropdownMenuRadioItem` (closes on pick), `DropdownMenuCheckboxItem` (stays open), `SelectItem`. A hand-rolled list (a Base UI `Combobox`, a filter pane, a popover list) uses `MENU_ITEM_CLASS`, `MENU_ITEM_SELECTED_CLASS`, `<MenuItemCheck selected>` or `<MenuCheckbox checked>` from `#/components/ui/menu-item` (panel-kit `menu-item`), never its own `Check` or dot. `menu-item.test.tsx` guards it.
- **Trigger:** a menu, select or combobox trigger ends in `MenuTriggerChevron` (a `ChevronDown` that turns over while the popup is open, still under reduced motion), and shows its open state (`data-popup-open`): select triggers take the focus edge and halo.
- **Icon alignment.** Icons and labels align on one inline-start column in both directions; the user menu's icons sit at the wrong edge today.
- **Command palette.** Keep the current palette, which is already close to Linear. Input `h-11 text-body`, rows `h-9`, group labels `text-meta text-muted-foreground`, selected row `bg-accent`.
- **Notifications popover.** `w-90`. Items are two lines: the title in `text-ui` and the time in `text-meta`. The unread dot is 6px `bg-primary`.

### 6.11 Sidebar nav

**v2 (2026-12-02).** The owner called the v1 sidebar inconsistent and random, and asked for better categorization and one consistent way for groups to collapse. The BEFORE read (fa, 1440×900) showed:

- **Eight groups.** Three held a single item (نمای کلی, فروشگاه آنلاین, مشتری‌ها), and مشتری‌ها repeated its item's name. Customers was parked under Analytics, and Settings sat alone in the footer.
- **One disclosure.** Only Analytics collapsed, through a 12px chevron after a 12px label.
- **Repeated icons.** 24 icons in total, four of them used twice.
- **Too tall.** 984px on any analytics route, against 811px available.
- **A missing state.** No item was active on `/products/import` and `/products/export`.

v2 replaces the sidebar with the contract below. It is spec-only for the platform console, which adopts it in phase 2 (§6.11.6).

#### 6.11.1 Structure rules

1. **Two levels, no more.** Level-1 rows and sub-items.
2. **Icons belong to level 1 only.** Every level-1 row has one, and no sub-item does. The whole nav shows 9 icons, none repeated.
3. **A level-1 row is a link or a group.** Links: داشبورد, تحلیل و گزارش, تنظیمات. Groups: فروش, کاتالوگ, بازاریابی, نوشته‌ها, فروشگاه آنلاین.
4. **A group never navigates.** It only opens and closes. It has at least 2 children, and every child is a page.
5. **Groups are the only thing that collapses, and all five behave identically** (§6.11.3).
6. **No section labels.** The level-1 rows are the categories.
7. **Counts sit only on sub-items that need action** (§6.11.2).
8. **Exactly one link is active per route.** It is decided by the longest prefix over every link's `href` plus its `match` list. That replaces v1's hand-written `isActive` special cases and fixes the products import, export and history routes.
9. **Settings is pinned in the footer.** Everything else scrolls.
10. **The nav fits without scrolling.** With every group open it is about 650px tall at 1440×900, against 811px available.

#### 6.11.2 The tree

| Row | Label (fa) | `Nav` key | Route and `match` | Icon (`#/icons`) | Count |
|---|---|---|---|---|---|
| link | داشبورد | `dashboard` | `/dashboard` | `LayoutDashboard` | — |
| link | تحلیل و گزارش | `analytics` | `/analytics` (every `/analytics/*`) | `BarChart3` | — |
| **group** `sales` | فروش | `sales` | — | `ShoppingBag` | — |
| ↳ | سفارش‌ها | `orders` | `/orders` (new, `[id]`, invoice, packing slip) | — | processing |
| ↳ | مرجوعی‌ها | `returns` | `/returns` | — | requested |
| ↳ | مشتری‌ها | `customers` | `/customers` | — | — |
| **group** `catalog` | کاتالوگ | `catalog` | — | `Package` | — |
| ↳ | محصولات | `products` | `/products` (new, `[id]`, import, export and their histories) | — | — |
| ↳ | دسته‌بندی‌ها | `categories` | `/products/categories` | — | — |
| ↳ | برچسب‌ها | `tags` | `/products/tags` | — | — |
| ↳ | برندها | `brands` | `/products/brands` | — | — |
| ↳ | ویژگی‌ها | `attributes` | `/products/attributes` | — | — |
| ↳ | دیدگاه‌ها | `reviews` | `/products/reviews` | — | pending |
| ↳ | رسانه‌ها | `media` | `/media` | — | — |
| **group** `marketing` | بازاریابی | `marketing` | — | `BadgePercent` | — |
| ↳ | کدهای تخفیف | `coupons` | `/coupons` | — | — |
| ↳ | پیشنهادهای شگفت‌انگیز | `deals` | `/marketing/deals` | — | — |
| ↳ | مجموعه‌ها | `collections` | `/marketing/collections` | — | — |
| **group** `blog` | نوشته‌ها | `blog` | — | `Newspaper` | — |
| ↳ | همهٔ نوشته‌ها | `posts` | `/posts` (new, `[id]`) | — | — |
| ↳ | دسته‌ها | `postCategories` | `/posts/categories` | — | — |
| ↳ | برچسب‌ها | `postTags` | `/posts/tags` | — | — |
| **group** `onlineStore` | فروشگاه آنلاین | `onlineStore` | — | `Store` | — |
| ↳ | طراحی فروشگاه | `design` *(new)* | `/design` | — | — |
| ↳ | صفحه‌ها | `pages` | `/pages` | — | — |
| ↳ | قالب فروشگاه | `templates` | `/templates` | — | — |
| footer link | تنظیمات | `settings` | `/settings/general` (`/settings`, `/tax`, `/shipping`, `/payments`, `/messages`) | `Settings` | — |

What moved, and why:

- **مشتری‌ها joins فروش** beside orders and returns, as in every commerce admin the nav study compared (Shopify, WooCommerce, Salla).
- **کدهای تخفیف moves to بازاریابی.** Discounts are promotion; Salla and WooCommerce file them there too.
- **طراحی فروشگاه leaves the settings rail and joins فروشگاه آنلاین.** The `/design` folder moves from `(store-config)` to `(authenticated)`, and its `TABS` entry is removed from `SettingsNav`. The page is about how the shop looks, not a setting.
- **تحلیل و گزارش becomes one link.** Its reports move into the page (§6.11.5). That is what lets every group start open and the nav still fit.

**Counts.** One `useNavCounts()` hook reuses the list pages' query keys, so the sidebar and the tabs share one cache. It uses `staleTime` 60s and `refetchOnWindowFocus`; the 15s polling stays on the orders list only.

| Item | Count shown | Source |
|---|---|---|
| سفارش‌ها | `processing`: paid and waiting for the shop | `useOrderCounts()` → `GET orders/counts` |
| مرجوعی‌ها | `requested` | `useReturnCounts()` → `GET returns/counts` |
| دیدگاه‌ها | `pending` | `reviews?limit=1&filter[]=status:pending`, read from `meta.total` |

- **Format.** Persian digits through `formatNumber`, capped at «۹۹+», and hidden at 0.
- **Accessible name.** The link gets visually hidden text: «{count} سفارش در حال پردازش», «{count} درخواست مرجوعی», «{count} نظر در انتظار بررسی».

#### 6.11.3 Collapse (one behaviour for every group)

- **Mechanism.** One Base UI `Collapsible.Root` per group. The whole level-1 row is the `Collapsible.Trigger`: a `button` holding the icon, the label and the chevron. Base UI sets `aria-expanded` and `aria-controls`. Several groups may be open at once.
  - *Rejected:* `Accordion`, whose single-open mode fights persistence.
  - *Rejected:* a separate chevron button. A group has no page of its own, so the whole row toggles.
- **Default.** Every group is open.
- **Auto-open.** Entering a route inside a closed group opens it, whether by a link, the palette or the back button. Auto-open is not saved, and leaving a group never closes it.
- **Persistence.** Only the user's explicit toggles are saved.
  - Store `localStorage["raayti-admin-nav.v1:<userId>"] = { "closed": GroupId[] }`. `userId` is `session.userId`, already passed to `CommandMenuProvider`.
  - Mirror it to a `raayti-admin-nav` cookie: `{ "u": userId, "closed": [...] }`, `path=/`, `SameSite=Lax`, one year.
  - The authenticated layout reads the cookie, ignores it when `u` does not match the session, and passes the closed set to `Sidebar`. The server's first paint therefore matches, and nothing jumps after hydration. This follows the `use-theme-preference.ts` pattern.
  - Every storage read and write is wrapped in try/catch.
- **What a group shows.** Apply the first rule that fits:
  1. The user toggled it during this visit: their choice.
  2. The current route is inside it: open.
  3. A saved state exists: that state.
  4. Otherwise: open.
- **A closed group that holds the active page** takes the full active style (§6.11.4), so the user always sees where they are.
- **A closed group whose children carry a non-zero count** shows a 6px `bg-primary` dot just before its chevron. The trigger gets visually hidden text «موارد در انتظار رسیدگی».
- **Panel.** `Collapsible.Panel hiddenUntilFound`, so the browser's find-in-page opens it. The height animates through `--collapsible-panel-height`, 150ms `ease-out`, with `motion-reduce:transition-none`. The children of a closed group are hidden, so they are out of the tab order.

#### 6.11.4 Anatomy and colour

| Part | Spec |
|---|---|
| Aside | `w-60` (240px), `bg-sidebar`, `border-e border-sidebar-border`, `text-sidebar-foreground`. A flex column: the brand cell, then the scrolling nav, then the footer. |
| Brand cell | `h-11 px-3 border-b border-sidebar-border`. The mark tile is `size-6 rounded-md bg-sidebar-primary` with a 14px `text-sidebar-primary-foreground` glyph. The shop name is `text-ui font-semibold text-foreground truncate`. |
| Nav | `ScrollArea` with `min-h-0 flex-1`. Inside, `nav px-2 py-3 flex flex-col`. The two top links are separated by `gap-px`. Each group block (row plus panel) starts `mt-1.5` after the previous block. |
| Level-1 row | `h-7 px-2 gap-2 rounded-md text-ui font-medium` (`pointer-coarse:h-9`), with weight 500 in every state so nothing shifts. |
| Level-1 icon | `size-4 stroke-[1.75] shrink-0`, `text-faint` at rest |
| Label | `truncate text-sidebar-foreground` |
| Group chevron | `ChevronDown size-3.5 text-faint ms-auto`. Closed, it points to the inline end (`-rotate-90`, and `rtl:rotate-90`); open, it points down. `transition-transform duration-150 motion-reduce:transition-none`. It is part of the trigger and is always visible. |
| Sub-item row | `h-7 ms-6 ps-2 pe-2 rounded-md text-ui font-medium` (`pointer-coarse:h-9`), with no icon. The label starts 32px in, under the level-1 labels (8 + 16 + 8). The pill is inset by 24px, so it never covers the guide. |
| Tree guide | On the panel: `before:absolute before:inset-y-1 before:start-[15px] before:w-px before:bg-sidebar-border`. It is a 1px line under the centre of the group icon. |
| Count chip | `ms-auto h-4.5 min-w-4.5 rounded-sm px-1 text-micro font-medium tabular-nums bg-sidebar-chip text-sidebar-accent-foreground` (13.26:1 light, 11.04 dark) |
| Closed-group dot | `size-1.5 rounded-full bg-primary`, placed just before the chevron |
| Footer | `shrink-0 border-t border-sidebar-border px-2 py-2`. It holds the Settings link in level-1 anatomy, and the phase-2 rail toggle. |

**States** (the same at both levels):

| State | Row | Label | Icon |
|---|---|---|---|
| Rest | — | `text-sidebar-foreground` (6.99:1 light, 10.16 dark) | `text-faint` (5.22, 7.18) |
| Hover | `bg-accent`: instant in, 150ms out | `text-foreground` | `text-muted-foreground` |
| Pressed | `active:bg-pressed` | — | — |
| Active (one link) | `bg-sidebar-accent shadow-xs`: a white pill in light (1.20:1 on the sidebar), N4 in dark (1.21) | `text-sidebar-accent-foreground` (18.33, 13.58) | `text-link`: violet (7.93, 7.33) |
| Active sub-item | the same pill, plus a 2px `bg-link` segment over the tree guide beside the row (`inset-y-1`, centred on the guide) | same | — |
| Open group that holds the active page | — | `text-foreground` | `text-muted-foreground` |
| Closed group that holds the active page | the active style above | | |
| Pending (clicked, the route not yet committed) | Keep `PendingHighlight` (`useLinkStatus`) on every link: a `bg-sidebar-accent` layer that appears on click | | |
| Focus | `focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2` | | |

Violet appears in exactly two places: the active icon and the active guide segment. That follows §1: violet marks the action, the selection, focus and where you are.

#### 6.11.5 Analytics reports move into the page

`تحلیل و گزارش` is one sidebar link. Every `/analytics/*` page renders the ten reports as line tabs (§6.2), placed under its `PageHeader` and above the sticky toolbar. They are rendered once, from the analytics chrome.

- **Order and labels:** بررسی اجمالی, درآمد, سفارش‌ها, محصولات, دسته‌بندی‌ها, کدهای تخفیف, مالیات, موجودی انبار, مخاطبان, نقشهٔ سفارش‌ها.
- **New `Nav` keys:** `reportOrders`, `reportProducts`, `reportCategories`, `reportCoupons`, `reportTaxes`, `reportStock` and `reportMap`, holding the short labels (`analyticsMap` is the map's palette label). The existing `analyticsOverview`, `analyticsRevenue` and `analyticsAudience` keep theirs.
- **Markup.** The tabs are links, not a tablist: `nav[aria-label=«گزارش‌ها»]`, with `aria-current="page"` on the current report. They scroll horizontally with the §6.2 edge fade.
- **Ctrl K.** The palette keeps the long labels (`analyticsOrders` «گزارش سفارش‌ها» and so on) with the subtitle «تحلیل و گزارش».

#### 6.11.6 Collapsed icon rail: yes, in phase 2

- **Timing.** The rail ships after this pass's colour and tree work is accepted. It does not block it.
- **Below `md`.** The mobile drawer (§6.11.7).
- **`md` to under `lg` (768–1023px).** A forced rail, `w-13` (52px). Today a 240px sidebar leaves only 528px of content there.
- **`lg` and up.** The user's choice, expanded by default. It is saved in the same store and cookie as `rail: "expanded" | "icons"`, so the server renders the right width.
- **Toggle.** A ghost `icon-sm` at the footer's inline end, using `PanelStart` / `PanelEnd` (`aria-label` «جمع کردن منو» / «باز کردن منو»). The `[` key also toggles it when focus is not in an editable field.
- **In the rail:**
  - Level-1 rows become centred 32px squares.
  - A Base UI `Tooltip` (inline-end side, 300ms delay) gives the label, plus the count when there is one.
  - A group opens a Base UI `Menu` flyout listing its children, keyboard-operable.
  - Counts become the 6px `bg-primary` dot at the icon's inline-end top corner.
  - The brand cell shows only the mark tile.
  - The width animates over 150ms with `motion-reduce` none, and no `motion` library.
- **Shared parts.** The row, group, guide and rail are built token-only, with no app imports and `Link` passed in. They can then move to `@raayti/panel-kit/sidebar-nav`, and platform drops its sliding-pill nav for the same anatomy.

#### 6.11.7 Mobile drawer

- **Same as desktop.** The `SidebarNav` tree, collapse store, anatomy and counts are shared, in a `Sheet side="start"` (the right edge in RTL) on `bg-sidebar`.
- **Rows.** 36px under `pointer-coarse`.
- **Footer.** Pinned to the bottom of the sheet, not after the scroll.
- **Closing.** A link closes the sheet. A group toggle does not.
- **On open.** The active item is scrolled into view.

#### 6.11.8 Keyboard and accessibility

- **Structure.**
  - `nav[aria-label=«ناوبری اصلی»]` wraps the tree.
  - Level 1 is a `ul`.
  - A group's `li` holds the trigger `button` and the `Collapsible.Panel`, which contains a nested `ul`.
  - The active link has `aria-current="page"`.
- **Tab order** follows the DOM: links and group triggers, and a group's children only when it is open. There is no roving tabindex; plain Tab plus Ctrl K is enough for a nav of links.
- **Toggling.** Enter or Space toggles a group, and focus stays on the trigger.
- **Contrast.** Every label, count and chip passes 4.5:1, and every icon, chevron, dot and the focus outline passes 3:1, in both themes (§2.7).
- **Persian copy.** No `uppercase`, no tracking, and digits go through `#/lib/format`.

#### 6.11.9 Data model, palette and tests

```ts
type NavCountKey = "ordersProcessing" | "returnsRequested" | "reviewsPending";
type NavGroupId = "sales" | "catalog" | "marketing" | "onlineStore";
interface NavLink { id: string; href: string; labelKey: NavLabelKey; paletteLabelKey?: NavLabelKey; match?: string[]; count?: NavCountKey }
interface NavTopLink extends NavLink { icon: Icon }
interface NavGroup { id: NavGroupId; labelKey: NavLabelKey; icon: Icon; children: NavLink[] }
export const NAV_TOP: NavTopLink[];           // dashboard, analytics
export const NAV_GROUPS: NavGroup[];          // sales, catalog, marketing, onlineStore
export const NAV_FOOTER: NavTopLink[];        // settings
export function activeNavId(pathname: string): string | undefined; // longest prefix over href + match
```

- **Settings' `match`** comes from the `SettingsNav` tabs, which no longer include `/design`.
- **Ctrl K.** `pageCommands()` lists every link and every analytics report. The subtitle is the group label (or «تحلیل و گزارش»), and the title is `paletteLabelKey ?? labelKey`. «طراحی فروشگاه» is new.
- **Guard test** (Vitest, beside the component). It checks:
  - every group has at least 2 children;
  - no child has an icon;
  - no group has a `href`;
  - every `page.tsx` under `(authenticated)` resolves to exactly one active link, except an allow-list: `/profile`, and the `/banners` and `/branding` redirects.
- **New fa strings.**
  - `Nav.design` «طراحی فروشگاه»
  - the six report keys (§6.11.5)
  - `Nav.pendingInGroup` «موارد در انتظار رسیدگی»
  - `Nav.counts.ordersProcessing`, `.returnsRequested`, `.reviewsPending`
  - `Nav.reports` «گزارش‌ها»
  - `Nav.collapseRail` «جمع کردن منو» and `Nav.expandRail` «باز کردن منو» (phase 2)

  Delete `overview`, `customersSection` and `configuration` once nothing reads them. Keep en compiling with matching keys.

#### 6.11.10 Settings rail

The in-page settings rail keeps its 12 tabs (without `/design`) and its v1 sizes. Its active tab uses the sidebar's active anatomy (`bg-sidebar-accent shadow-xs`, label `text-sidebar-accent-foreground`, icon `text-link`), so every vertical nav in the admin marks "you are here" the same way.

### 6.12 Top bar
See §4.4. It is all ghost and 44px tall, on the canvas, closed by the `border-sidebar-border` shell line, with no primary.

### 6.13 Signed-out pages

- **Card.** A centred `w-full max-w-sm` card on the canvas. The brand mark tile is tinted `bg-sidebar-primary`.
- **Controls.** The submit is `primary` `lg`, full width; it is the page's only primary. Inputs are `md`.
- **Removed:** the marketing feature chips under the form.
- **Pre-filled email.** Pre-fill it only when `NODE_ENV !== "production"`, and check that this is already true.

### 6.14 Detail pages

Every single-record page (`[id]` and `/new` routes) and the sheets and dialogs that stand in for one follow [`detail-pages.md`](detail-pages.md). It is more specific than this file in five places, and in those places it wins:

- **Layout archetypes** (§1.2):
  - A is the split layout: main plus a 320px aside that is sticky from `xl`, `max-w-[80rem]` and centred.
  - B is a single column, `max-w-[48rem]` and centred.
  - Below `xl`, a fixed stacking order applies.
- **`RecordHeader`** (§1.3): `PageHeader` made sticky. It carries at most one status pill and one secondary pill, and a `·` meta line. While the form is dirty it doubles as the unsaved-changes bar: «N تغییر ذخیره‌نشده», ghost «انصراف», and the one primary «ذخیره».
  - That bar is the only save placement. §6.8 still holds: there is no bottom bar and no card saves.
- **The save model** (§1.4): everything a page edits is form state, saved by the header primary or ⌘S, with a leave guard on links, browser back and tab close. Independent commits (notes, ship, refund, settle-then-persist switches) stay outside the form.
- **`RecordCard`** (§1.5): no drag grip, no collapse chevron and no per-user order. `Disclosure` rows replace collapsible cards.
- **Shared rows** (§1.6): `SettingRow` puts the switch at the inline-start beside its label; `KeyValueList` uses a fixed label column.

It also holds the product, order and per-page plans, the shared `components/record/*` set, and the test plan. `components/sections/DETAIL_PAGE.md` is superseded by it.

---

### 6.16 Star ratings

Every star row is `RatingStars` (`#/components/rating-stars`): filled stars in `star` (its own token, §2.10), empty ones in `muted`, solid shapes, `sm` (12px) in grids and filters, `md` (14px) in cards and sheets, with a spoken label («۴ از ۵»). Never colour stars by hand (the old `text-warning` rows read brown).

### 6.15 Keyboard shortcuts

Every shortcut on screen is drawn by `Kbd` (`#/components/ui/kbd`, from panel-kit), written once in a small grammar: `+` for keys pressed together, a space for keys pressed in turn (`keys="Mod+Shift+P"`, `keys="G D"`). `Mod` is ⌘ on Apple and Ctrl on Windows and Linux; Shift / Alt / Enter are glyphs (⇧ ⌥ ↵) on Apple and the words the keyboard prints elsewhere. Never show both platforms side by side, and never hand-write `⌘` or `Ctrl+` in a label. Lists of shortcuts use `KbdAlternatives` (`["J", "Down"]`), menu items `DropdownMenuShortcut keys="Mod+P"`, triggers set `aria-keyshortcuts={ariaKeyShortcuts(keys, apple)}`. Caps are drawn in the border and card tokens, so they work in both themes.

## 7. Enforcement

There are two layers, because the rule spans files: a page and its inspector or empty state usually live in different modules.

### 7.1 Lint: `raayti/single-primary-action` and `raayti/no-primary-in-chrome` (toolings/lint)

This is a static check, per module. Flipping the default variant to `secondary` is what makes it possible: every primary in the code is then an explicit literal.

**`raayti/single-primary-action`** (`error` in `apps/{admin,platform}/src`)

- **What counts as a primary:**
  - a JSX element named `Button` (or `*Button` exported from panel-kit, configured as a list in the rule) with `variant="primary"` or `variant="default"` and no `tone` (or `tone="default"`);
  - a `buttonVariants({ variant: "primary" })` call;
  - a conditional `variant={cond ? "primary" : …}` counts as one.
- **What is exempt:** a primary is skipped when it has a JSX ancestor whose name matches `/Dialog|Sheet|Drawer|Popover|Popup|Menu|AlertDialog|Confirm/`, or when it sits inside the `render` prop of such an element. Overlays have their own single primary.
- **Reports:**
  - the second and later primaries in a module (`messageId: "multiple"`);
  - any `variant="default"` (`messageId: "deprecatedDefault"`, with an autofix to `"primary"`).
- **Escape hatch:** a mutually exclusive pair in one module, such as two branches of an `if`, takes `// oxlint-disable-next-line raayti/single-primary-action -- <why they never render together>`.

**`raayti/no-primary-in-chrome`** (`error`, scoped in `.oxlintrc.json` overrides)

- **Scope:** `apps/admin/src/components/{Topbar,Sidebar,MobileNav,AccountMenu}.tsx`, `apps/admin/src/components/composer/**`, the platform shell files, and `packages/panel-kit/src/empty-state/**`.
- **Rule:** zero primaries.
- **Why a separate rule:** none of the existing `@raayti/lint` rules take options, so a second rule id keeps every scope visible in `.oxlintrc.json` without relying on oxlint `jsPlugins` option support.

**Tests.** Each rule gets `tests/<rule>.test.js` with `valid` and `invalid` cases. Cover the near-misses as well as the hits:

- a primary inside `<DialogFooter>`;
- `tone="danger"`;
- a conditional variant;
- two modules each with one primary.

### 7.2 Runtime: dev-only `PrimaryActionAudit` (panel-kit, mounted in both panels' authenticated layouts)

- **Where it lives.** It ships as `@raayti/panel-kit/primary-action-audit` and renders `null`. When `process.env.NODE_ENV === "production"` it returns before doing any work.
- **When it runs.** A `MutationObserver` plus the pathname trigger a recount every 400ms (debounced). Each recount checks one scope:
  - the topmost open `[role=dialog]` or `[role=alertdialog]`, if there is one;
  - otherwise the `document`, excluding `[data-slot$="-popup"]`, `[data-slot="popover-content"]`, `[inert]` and `[hidden]` subtrees.
- **What it counts.** `[data-slot="button"][data-variant="primary"]:not(:disabled, [aria-disabled="true"])` elements that are visible (`checkVisibility()`).
- **On more than one match:**
  - `console.warn("[primary-action] N primaries on <path>", elements)`, once per path and count;
  - `document.documentElement.dataset.primaryConflict = N`.
- **Playwright smoke.** `tests/e2e/primary-actions.spec.ts` visits every route in the §8 checklist, read-only, in fa light, and asserts that `primaryConflict` is unset. It runs against a spin, alongside the existing e2e suite.

### 7.3 Type scale (follow-up, `warn`)
Extend `raayti/semantic-tokens` with a `typeScale` check, or add a sibling rule, that warns on `text-sm`, `text-base`, `text-lg`, `text-xl` and `text-2xl` and on arbitrary `text-[…px]` in `apps/admin/src`. The semantic `text-*` tokens are the vocabulary. It stays at `warn` until the sweep lands, then flips to `error`.

### 7.4 Lint: `raayti/no-token-alpha` (toolings/lint)

Every tint is a token (§2.8), and this rule keeps it that way.

- **Severity.** `warn` in `apps/{admin,platform}/src` and `packages/panel-kit/src` until the §8.C sweep lands, then `error`.
- **What it reports.** An opacity modifier (`/NN` or `/[…]`) on a colour utility whose colour is a semantic token. The colour utilities are `bg-`, `text-`, `border-`, `divide-`, `ring-`, `outline-`, `fill-`, `stroke-`, `from-`, `via-`, `to-`, `placeholder-` and `decoration-`. `messageId: "alpha"`, "Use a v2 step token (spec §2.8)".
- **Allowed** (the §2.8 list):
  - `ring-ring/*` and `ring-danger/*` (focus halos);
  - `bg-overlay`;
  - `bg-card/{80,90,95}`, `bg-background/{80,85,90,95}`, `bg-popover/95` and `bg-dialog/95` (blur chrome);
  - `bg-foreground/*`, `bg-background/*` and `text-background/*` (image overlays and the inverse surface).
- **Implementation.** Built on `lib/match.js` `stringScanner`, like `semantic-tokens`.
- **Tests.**
  - Invalid: `bg-muted/40`, `hover:bg-accent/60`, `border-border/60`, `text-muted-foreground/70`, `bg-success/10`, `dark:bg-danger/14`, `border-primary/30`.
  - Valid: the allowed list, arbitrary values such as `bg-[url(...)]`, and non-colour slashes such as `w-1/2`.

### 7.5 Test: contrast floors

`apps/admin/src/styles/contrast.test.ts` (Calm Neutral). The console keeps its own v2 test in `apps/platform`, on panel-kit's `contrastFailures`.

- **What it does.**
  1. Reads `globals.css` and resolves the light `:root` block and the dark `@variant theme-dark` block into two maps.
  2. Resolves every semantic token through `var()` to an HSL triple, compositing translucent tokens over the surface they sit on.
  3. Rounds to 8-bit sRGB, as this spec does.
  4. Asserts every §2.7 floor (text at 4.5:1, controls, focus, checked fills and chart series at 3:1) and every **ceiling** (row rule ≤ 1.2, table rule ≤ 1.25, card edge ≤ 1.3, strong edge ≤ 1.4, field edge at rest ≤ 1.45, planes and row states ≤ 1.12).
  5. Pins the anchors of the approved palette (high text 15.04, low text 5.16 / 6.34, white on primary 5.08, card edge 1.25, control edge 3.30, dark focus 4.71), so a drift from variant A fails.
- **Why.** A token edit that drops a pairing under AA, or brings back loud borders, fails CI instead of shipping.

---

## 8. Rollout checklist

§8.0 to §8.B shipped v1 (2026-12-01): three branches, foundation first, then the two section sweeps. Each section branch includes before/after fa screenshots (light and dark, 1440×900) of every route it touches, and leaves the §7 audit silent on each of them. §8.C ships v2.

### 8.0 Foundation (must land first)

**Tokens**
- [ ] Retune `globals.css` with the §2 values: the brand ramp, the neutral ramp, the semantic layer, and the new `--selected`, `--faint` and `--link`.
- [ ] Set `--radius` to 0.5rem, set the overlay and shadows, and add the §3 type tokens (`text-micro` … `text-kpi`) with the fa line-height overrides.
- [ ] Platform: add the three new tokens and the type tokens, and keep hue 262.

**Panel-kit**
- [ ] Button: the §5.2 variants (rename `default` to `primary` with an alias), `defaultVariants.variant = "secondary"`, the re-based sizes, `data-variant`, the outline focus, no shadows, and the disabled-primary look.
- [ ] Badge: neutral default, sizes, and status / attention / label / count styles.
- [ ] Input, Select, Textarea, Combobox, NumberField and the date trigger: `h-8`, `text-ui`, no shadow, input focus.
- [ ] Tabs: `line` style per §6.2. SegmentedControl: drop the `primary` look and use `sm` at `h-7`.
- [ ] Card: `rounded-lg`, no shadow, §6.5 paddings. Table: §4.6.
- [ ] DropdownMenu and Select popups per §6.10. Dialog and Sheet sizes and padding per §6.9.
- [ ] EmptyState per §6.6. Switch `h-4 w-7`. `pointer-coarse` bumps.

**Explicit primaries**
- [ ] Mark every true primary explicitly, guided by the inventory classes:
  - **P:** the page action;
  - **D:** dialog and sheet confirms;
  - signed-out submits.
- [ ] Applies to the ~128 admin call sites and the 37 platform call sites. Everything else falls to `secondary`.

**Chrome**
- [ ] Top bar: 44px tall, Customize and View shop as ghost `sm`, bell dot, search trigger.
- [ ] Sidebar: 240px wide, 28px items, Analytics collapsed, Settings in the footer, mark tinted.
- [ ] `<main>` padding. `PageHeader` per §4.5.
- [ ] `DetailPageShell` grid: `minmax(0,1fr)`. This fixes the product-detail column that overflows off-screen.

**Data-grid**
- [ ] Densities 52 / 44 / 36 with `cozy` as default, the header, hover-only row actions, and the sort icon only when sorted.
- [ ] `clearAction` becomes ghost.
- [ ] Update the AGENTS.md fixed-height paragraph and the `stable-height` and `table-layout` tests.

**Enforcement**
- [ ] Lint: add `single-primary-action` and `no-primary-in-chrome`, with tests, README rows and `.oxlintrc.json` scopes.
- [ ] Runtime: mount `PrimaryActionAudit` in both panels. Add the Playwright smoke.

**Docs and tests**
- [ ] Point `DESIGN_SYSTEM.md` §3.10 and §4 here, and refresh the `/dev/ds` token and button pages.
- [ ] Update `topbar.test.tsx`, `composer-entry.test.tsx` and `CountTabs.test.tsx`.
- [ ] Sweep `text-primary` (text uses) to `text-link`.

**Verify**
- [ ] Platform renders correctly in light and dark: console dashboard, shops list and one dialog, with screenshots.

### 8.A Overview, Catalog and Sales

**Overview**
- [ ] **Dashboard.**
  - Drop the duplicate "ویرایش ظاهر فروشگاه" from the Store-appearance card; make it a `link`, or remove it.
  - KPI tiles per §6.5. Refresh becomes a ghost icon in the header.
  - The donut gets at most 5 slices, with an even legend. The sales line uses `--chart-1`.

**Catalog**
- [ ] **Products list.**
  - Header: Add product as the primary, and "More" as an outline `sm`.
  - CountTabs without parentheses. Rows at 44 with 28px thumbnails.
  - The stock state is one attention pill only when it is low or out. Drop "دیروز" from the status cell.
  - Sort icons only on the sorted column.
- [ ] **Product detail.**
  - The `minmax` overflow fix.
  - The header Save is the one primary (disabled-as-secondary when pristine). The stock card's save merges into it.
  - At most two title badges; the SKU moves to the subtitle.
  - Section cards lose their drag handle and collapse chevron.
- [ ] **Product new.** Create is the one primary. The image drop zone is 160px or less.
- [ ] **Categories, tags, brands, attributes and attribute terms** (the owner's example):
  - Header Add is primary, and swaps per §5.1 (4).
  - The inspector idle state is one line, with no CTA and no dashed box.
  - Count cells are plain numbers. Slugs use the UI font with `bdi`. Row actions appear on hover. Filter chips become CountTabs.
  - The selected row uses `bg-selected` with no ring. Inspector per §6.4.
  - Categories' tree empty state goes through EmptyState.
- [ ] **Reviews.**
  - Fix the horizontal overflow; the last column header is truncated today.
  - Statuses become status pills. Stars become one `★ ۴٫۵` text cell, or 12px stars in `text-muted-foreground` with only the filled ones in `text-warning`.
- [ ] **Import, import history, export and export history.**
  - Use the shared `Stepper` and `PageHeader`, with the back arrow inline.
  - The success badge becomes a status pill.
  - Rollback in history rows becomes a ghost danger icon.
  - The wizard step buttons drop from `lg` to `md`.
  - The export scope cards use `bg-selected` and a 1px `border-ring` for selection, not a ring glow.
  - Export history's empty state may keep its single primary.
- [ ] **Media and the media detail sheet.**
  - A toolbar with one height (`sm`). Lighter tile overlays.
  - Sheet per §6.9. Metadata in `text-meta`, with values in the UI font (mono only for Latin ids).

**Sales**
- [ ] **Orders list.**
  - Group the tabs (the main statuses plus a More tab).
  - Rows at 44, dropping the channel line.
  - Phone numbers in Persian digits via the formatter. Status pills per §6.7.
  - Drop or label the unclear keyboard icon button.
- [ ] **Order detail.**
  - The header has: the status select at `sm`, then "Mark paid" as outline, then `…`.
  - The actions card's "Run" becomes `secondary`, and "Move to trash" an outline danger. Item-card adders become ghost "+ Add fee" and "+ Add shipping" rows below the items.
  - Unify the digits.
- [ ] **Order new.** "ثبت سفارش" is the one primary, moved into the header.
- [ ] **Invoice and packing slip.**
  - Fix the item-row collision ("تومان۱") between quantity and unit price.
  - Persian digits. The h1 at weight 600. Print is the one primary.
- [ ] **Returns.**
  - Default to the tab that has data, or "همه".
  - EmptyState per §6.6. Search goes in the toolbar row under the tabs.
- [ ] **Coupons list, detail and new.**
  - Type badges become neutral labels. Codes in mono at weight 500 (they are Latin).
  - The discount type becomes a `SegmentedControl`. Save moves from the side card to the header.
  - Quick-date chips at `xs`. "Refresh" becomes a ghost icon.

### 8.B Marketing, Online store, Analytics, Settings, Account and signed-out pages

**Marketing**
- [ ] **Deals.**
  - The auto-show banner becomes a compact settings row.
  - Row actions on hover. Progress bars at 4px in `bg-primary` on `bg-muted`.
  - The discount chip becomes an attention pill at most.
  - Rows at 44.
- [ ] **Collections and collection detail.**
  - The header primary at `sm`. One switch column per row.
  - The URL in the UI font with `bdi`.
  - The detail page uses `PageHeader` with back and status. The image card's overlay buttons become ghost.

**Online store**
- [ ] **Pages list, detail and new.**
  - The Composer action is distinct from the top bar: "ویرایش در Composer" is the page primary only when the form is pristine, and it swaps with Save (the existing pattern, keep it).
  - The top-bar Customize is ghost, so the two no longer look alike.
  - The SEO preview link colour uses `text-link`.
  - Badges per §6.7.
- [ ] **Design** (also reached from `/branding` and `/banners`). Remove the in-page duplicate Customize, or make it a `link`. Shorten the "چه چیزی کجاست" paragraph into a short list.

**Analytics**
- [ ] **All analytics pages** (overview, revenue, orders, products, categories, coupons, taxes, audience, stock):
  - `PageHeader` at `text-page`; drop the separate "refreshed" pill.
  - The toolbar uses `SegmentedControl sm`.
  - KPI tiles per §6.5, at equal widths, with no colour chips.
  - Charts per §6.5: one brand series. The audience device bar becomes a thin bar with direct labels. Stock: drop the duplicate "انبار" card title, and show product names in `text-foreground`.

**Settings**
- [ ] **All settings pages** (general, datetime, media, products, checkout, notifications, returns, advanced):
  - The settings rail becomes an in-page nav (`w-52`, 28px items, neutral active state). The main sidebar keeps a single Settings entry in its footer.
  - Save goes in the header.
  - The two card saves on notifications become one header save, or `secondary` for an independent commit.
  - **Settings › Returns:** investigate the load error separately; see the Owner TODOs.
- [ ] **Messages.** The reference density (keep 44). Recipients in Persian digits via the formatter. Status pills.
- [ ] **Tax classes, tax rates and tax options.** Tabs go under the header via the standard pattern. The header CTA at `sm`.
- [ ] **Shipping zones and methods.** Weekday chips become `Toggle` (`aria-pressed`, `bg-selected`), not primary. That brings shipping methods down from 8 primaries to at most 1.
- [ ] **Payments and payment detail.**
  - The back arrow is consistent (the direction-aware arrow, not a chevron).
  - The status card is aligned in the side column.
  - The order rows stay drag-and-drop.

**Account and signed-out pages**
- [ ] **Profile.**
  - Joins the settings layout (start-aligned, not centred).
  - One header Save. "Change password" is `secondary` in its own card.
  - The avatar upload is not a dashed box.
- [ ] **User menu.** Fix the icon and label alignment per §6.10.
- [ ] **Notifications.** The bell dot. The popover per §6.10.
- [ ] **Command palette.** Check it against the new tokens only.
- [ ] **Signed-out pages** (login, forgot password, reset password, unknown shop): per §6.13.

### Per-route acceptance (applies to every box above)

- At most one enabled primary on screen, and the §7.2 audit is silent.
- No filled status badges and no mono Persian.
- Controls at 28 or 32px, rows at 44px, and the h1 at `text-page`.
- No `rounded-2xl` and no `text-2xl`. Cards carry `shadow-xs` and nothing heavier (v2, §4.2).
- Light and dark both checked in fa.
- `pnpm lint`, `pnpm typecheck` and the admin unit tests are green.

### 8.C Colour v2 and sidebar v2 (`feat/admin-color-v2`)

These steps run in order, one gate at a time, with at most one dev server running.

**1. Tokens**
- [ ] Admin `globals.css`: the §2.1 to §2.3 scales and `--brand-purple`, the §2.4 semantic layer, the §2.4.8 theme map, the §2.4.7 shadows, skeleton and scrollbar, and the overlay. Delete the v1 palette and its aliases (§2.8 step 1).
- [ ] Platform `globals.css`: the same names on hue 226 and 262 (§2.4, Platform).
- [ ] The contrast test (§7.5) is green for both panels.

**2. Panel-kit**
- [ ] Every primitive per the §2.8 step 4 table, and Button per §5.2.

**3. Sweep**
- [ ] The §2.8 step 3 class migrations in admin and platform.
- [ ] Add `raayti/no-token-alpha` at `warn`. Sweep until it reports zero, then flip it to `error`.

**4. Components and charts**
- [ ] Tables (§4.6), tabs and SegmentedControl (§6.2), cards and stat tiles (§6.5), badges and callouts (§6.7), drop zones (§6.6), the top bar and search trigger (§4.4).
- [ ] Charts per §2.6 and §2.8 step 5: the donut order, comparison and other tokens, triples wrapped in `hsl()`, and no labels inside fills.

**5. Sidebar** (§6.11)
- [ ] The nav model, `activeNavId` and the guard test.
- [ ] The `Sidebar` rewrite with the anatomy and states, and `useNavCounts`.
- [ ] The collapse store, its cookie mirror, and the layout reading it.
- [ ] `MobileNav` parity.
- [ ] Move `/design` out of `(store-config)` and remove it from `SettingsNav`. Give the settings rail's active tab the sidebar pill.
- [ ] The analytics report tabs (§6.11.5) and the `pageCommands()` update.
- [ ] fa and en keys.
- [ ] Extend the `no-primary-in-chrome` scope in `.oxlintrc.json` to any new sidebar files.

**6. Verify**
- [ ] AFTER screenshots (fa, light and dark, 1440×900) of the 10 BEFORE routes: dashboard, products, orders, one order, one product, customers, settings › general, pages, analytics and tags.
- [ ] Measure the AFTER pages the way the BEFORE read did: computed styles, with alpha blended onto the surface behind. The planes, edges and text pairs must match §2.7 within 0.02.
- [ ] `pnpm lint`, `pnpm typecheck`, and the admin, panel-kit and lint tests are green. Platform renders its dashboard, shops list and one dialog in both themes.

**7. Phase 2, after acceptance**
- [ ] The icon rail and `[` (§6.11.6).
- [ ] Move the sidebar parts to panel-kit, and move platform to the same nav.

**Acceptance**
- **Light reads as three planes.** Canvas against card is 1.13:1, cards have an N6 edge and `shadow-xs`, and the sidebar is N4 with an N7 shell line. Dark reads as the N1 to N4 ladder.
- **Contrast.** Every text pairing is at least 4.5:1, and every control boundary, focus ring, icon and dot at least 3:1, in both themes. The §7.5 test is green.
- **No stray alpha.** Opacity modifiers appear only from the §7.4 allowlist.
- **Sidebar.**
  - There are 7 icons and none repeat.
  - The four groups open, close, auto-open and persist identically, with no flash on reload.
  - Every route lights exactly one link.
  - With every group open, the nav needs no scroll at 1440×900.
  - The mobile drawer behaves the same.
  - Ctrl K lists every link and every report.

---

## 9. Decisions and owner TODOs

**Defaults chosen** (each can be reversed by changing one token or one line):

- **fa UI base is 13px**, carried by 22px line heights. The fallback is 14px for fa only (`--text-ui` under `html[lang=fa]`).
- **The primary fill is V9 `#6E50F5`**, not Raayti Purple `#7A5CFF`, for AA contrast. Purple stays for the logo mark.
- **Bare `<Button>` is now `secondary`.** Primaries are opt-in.
- **Default row density is 44px.** 36px stays available as `compact`.
- **Workbench primary swap** (§5.1 (4)), not a permanently demoted header button.
- **No Linear-style inset content panel.** v2 separates the frame by tint instead: sidebar N4, canvas N3, white cards.
- **Light is three planes** (v2): the canvas is N3 `#F1F0F6` and the sidebar N4 `#EBEAF1`, with white cards on an N6 edge and `shadow-xs`. To reverse, remap `--background` and `--sidebar`.
- **Secondary text is one tier darker** (v2): `--muted-foreground` is N11 (8.35:1). `--faint` is now AA (6.24:1).
- **Form controls carry a 3:1 border** (v2, N8). Outline buttons and chips use N7, and outline buttons are filled white on the canvas.
- **Hover is a translucent overlay** (ink 5% in light, white 6% in dark), so one token works on every plane.
- **The sidebar is 2 links, 4 collapsible groups and Settings,** with no section labels and every group open by default (§6.11).
- **Analytics reports are in-page tabs,** not sidebar children.
- **Counts:** orders show `processing` only, returns `requested`, reviews `pending`.
- **The active nav item shows a violet icon** (`--link`) on a neutral pill.
- **The icon rail is phase 2.**
- **Platform keeps its hues** (neutral 226°, violet 262°) on the same architecture and semantic names. It adopts the sizes, type, action rules and, in phase 2, the nav.

**Owner TODOs**

- **Quiet normal status** (§6.3.1, CELLS.md kind 5): render a grid's dominant normal state («فعال», «منتشرشده», «تأییدشده») as a tone dot plus muted text, with no pill, so the filled pills stand out for states that need action. It keeps one tone per status but changes the pill's weight. It waits for the owner's yes; until then the full pill renders.

- **The Raayti logo** is done: `RaaytiLogo` (light and dark), the tab icon and the support avatar read `src/brand/`, written by `apps/marketing/scripts/render-brand.mjs`. Never edit those copies by hand.
- **Settings › Returns** fails to load in the local spin. This needs an investigation that is separate from the polish work.
- **The dashboard's «در انتظار ارسال» tile** counts pending and processing orders among only the last 100 orders (`useAdminOrdersQuery(100)`). It should read `GET orders/counts`. This is a separate fix, outside v2.
