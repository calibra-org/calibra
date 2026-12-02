# Admin design system: the Raayti polish spec

This spec sets the visual language of the shop-owner admin (`apps/admin`). The platform console (`apps/platform`) uses it too wherever the two panels share `@raayti/panel-kit` primitives.

- **Scope.** It covers the look: tokens, type, density, action hierarchy and component rules.
- **Code architecture** stays in [`src/design-system/DESIGN_SYSTEM.md`](../src/design-system/DESIGN_SYSTEM.md): tiers, folders, `tv()` and data-slots. That file's §3.10 (Buttons) and §4 (token reference) are rewritten to point here as part of the foundation step (§8.0).
- **Versions.**
  - v1 (2026-12-01) set the sizes, type and action rules.
  - v2 (2026-12-02) replaces the colour system (§2) and the sidebar (§6.11) after the owner's review. It also updates the colour references in §1, §4, §5 and §6. §8.C is its rollout.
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
- **Where values live.** Colour values exist once, in `apps/admin/src/styles/globals.css`. Platform has its own token blocks in `apps/platform/src/styles/globals.css`. Everything else reads semantic tokens.

---

## 1. Principles

1. **Calm.** Colour means something. The brand violet marks the one action you came to take, the current selection, focus and where you are in the nav. Everything else comes from one brand-tinted neutral scale. No rainbow icon chips, filled status pills or saturated chart blocks.
2. **Dense, not cramped.** The admin is a tool the owner uses all day. Use 32px controls, 44px rows (56px when a table holds two-line cells), 13px UI text and a 4px spacing grid. Smaller chrome makes room for data. Persian text stays readable through generous line heights, never by tracking or weight tricks.
3. **Premium through restraint, not faintness.**
   - Three readable planes: frame, canvas and card.
   - Visible but quiet edges.
   - One soft shadow on cards, and stronger ones only on floating surfaces.
   - One radius family, and one icon size per context.
   - Exact alignment. Hover is instant, while fade-outs and overlays move at 150ms and 260ms.
4. **One loud thing per view.** Each view has exactly one filled primary button (§5). The top bar never has one.
5. **Raayti, not Linear.** Linear supplies the proportions. Raayti supplies the identity: violet light on deep ink in dark, violet on a lavender-tinted canvas in light, and Persian-first typography.

---

## 2. Colour

**v2 (2026-12-02)** replaces v1's colour sections. The owner reviewed the light dashboard and said it was "too faint": the surfaces and borders did not separate, and the palette needed more shades used properly. The BEFORE measurement (fa, light, 1440×900) confirmed it:

- The canvas, sidebar, cards and top bar differed by 1.00 to 1.09:1, so everything read as one near-white plane.
- Hairlines measured 1.19 to 1.30:1, row dividers 1.12 to 1.20:1, and no form control reached the 3:1 boundary that WCAG 1.4.11 asks for (inputs 1.29 to 1.41, checkboxes 2.0).
- Secondary text had a single tone, and `text-faint` (2.6 to 2.9:1) was used for real text.
- Fills were alpha tints (`bg-muted/40`, `border-border/60`, `bg-success/10`), which turn muddy on a tinted canvas.

v2 answers each cause with a decision:

1. **More shades, each with one job.** Four scales: a brand-tinted neutral (12 steps), the violet (12 steps), and four status scales (6 steps each). Every step's job is written down in §2.1 to §2.3.
2. **Three planes in light.** Frame (sidebar, N4), canvas (N3), then white cards with a visible N6 edge and a soft `shadow-xs`. Dark builds the same order from lightness: frame N1, canvas N2, card N3, popover N4.
3. **Four border strengths:** subtle (inside cards), default (card edges), strong (outline buttons, shell lines), control (form fields, 3:1).
4. **Three text tiers, all AA,** plus a disabled tier that WCAG exempts.
5. **Alpha lives in tokens, not classes.** Only hover, pressed, the scrim, shadows and the listed exceptions are translucent (§2.8, enforced by §7.4).

Rules that still hold: **HSL triples only, no OKLCH** (`apps/admin/AGENTS.md`); colour literals exist only in each panel's `globals.css`; components read semantic tokens only (`raayti/semantic-tokens`); panel-kit stays token-only. Hex values below are the 8-bit rounding of each triple, and every ratio was computed on that hex with the WCAG 2 formula.

**Two layers.**

- **Palette.** Raw triples, defined in `:root` and redefined in the `@variant theme-dark` block. They are not in `@theme`, so they generate no utilities. Names: `--neutral-1…12`, `--violet-1…12`, `--{success,warning,danger,info}-{3,6,9,10,11,12}` and `--brand-purple`. This document writes them as N3, V9, "success 11".
- **Semantic.** The tokens in §2.4, mapped onto palette steps per theme. Components, panel-kit and charts use only these.

### 2.1 Brand scale (`--violet-*`, hue 251–252)

Light and dark are separate scales. Steps 9 and 10 carry white text, so the fill and its hover are the same in both themes; everything else is tuned per theme.

**Light** (contrast against the white card):

| Step | HSL | Hex | vs white | White text on it | Job |
|---|---|---|---|---|---|
| 1 | `252 100% 99.4%` | `#FDFCFF` | 1.02 | — | Not mapped. |
| 2 | `252 100% 98.3%` | `#F8F6FF` | 1.07 | — | Not mapped. |
| 3 | `252 100% 96.5%` | `#F1EDFF` | 1.15 | — | **Selected** (`--selected`): selected row, checked item, pressed toggle, brand wash. |
| 4 | `252 100% 94.2%` | `#E7E1FF` | 1.26 | — | Selected + hover (`--selected-hover`). |
| 5 | `252 100% 91.6%` | `#DDD4FF` | 1.41 | — | Not mapped. |
| 6 | `252 95% 88%` | `#CFC3FD` | 1.63 | — | Brand border (`--selected-border`): brand-tinted chips and cards. |
| 7 | `252 88% 82.5%` | `#BBABFA` | 2.04 | — | Sequential ramp step 1. |
| 8 | `252 82% 74%` | `#9C86F3` | 2.95 | 2.95 | Sequential ramp step 2. |
| 9 | `251 89% 63.7%` | `#6E50F5` | 5.09 | 5.09 | **Primary fill** (`--primary`), **focus ring** (`--ring`), switch and checkbox on, chart series 1, sequential step 3. |
| 10 | `251 76% 57%` | `#5D3EE5` | 6.39 | 6.39 | **Primary hover and pressed** (`--primary-hover`). |
| 11 | `252 58% 49%` | `#5134C5` | 7.93 | 7.93 | **Link and accent text** (`--link`), active nav icon, sequential step 4. |
| 12 | `252 55% 23%` | `#271A5B` | 15.16 | 15.16 | Sequential step 5. |

**Dark** (contrast against the card, N3):

| Step | HSL | Hex | vs card | White text on it | Job |
|---|---|---|---|---|---|
| 1 | `252 28% 9%` | `#13111D` | 1.08 | — | Not mapped. |
| 2 | `252 34% 13%` | `#1A162C` | 1.02 | — | Not mapped. |
| 3 | `252 42% 20%` | `#261E48` | 1.12 | — | **Selected** (`--selected`). |
| 4 | `252 44% 24%` | `#2D2258` | 1.22 | — | Selected + hover (`--selected-hover`). |
| 5 | `252 46% 28.5%` | `#35276A` | 1.36 | — | Not mapped. |
| 6 | `252 48% 34%` | `#3E2D80` | 1.56 | — | Brand border (`--selected-border`). |
| 7 | `252 50% 45%` | `#5039AC` | 2.07 | — | Sequential ramp step 1. |
| 8 | `251 76% 57%` | `#5D3EE5` | 2.70 | 6.39 | **Primary hover and pressed** (`--primary-hover`): fills darken in dark too, so white text stays above 4.5:1. |
| 9 | `251 89% 63.7%` | `#6E50F5` | 3.39 | 5.09 | **Primary fill** (`--primary`), switch and checkbox on, sequential step 2. |
| 10 | `252 95% 70.5%` | `#896CFB` | 4.61 | 3.75 | **Focus ring** (`--ring`), chart series 1, sequential step 3. |
| 11 | `252 100% 82%` | `#B6A3FF` | 7.95 | 2.17 | **Link and accent text** (`--link`), active nav icon, sequential step 4. |
| 12 | `252 100% 94%` | `#E7E0FF` | 13.57 | 1.27 | Sequential step 5. |

- **Raayti Purple** `#7A5CFF` (`--brand-purple: 251 100% 68%`) stays the colour of the logo mark only. White text on it is 4.37:1, under AA for 13px labels, so it is never a button fill. The primary fill stays v1's `251 89% 63.7%` (V9).
- **Hover darkens in both themes.** Light uses V10 and dark uses V8, the same `#5D3EE5`, so white text keeps 6.39:1. Dark V10 is the brighter violet for the focus ring and chart series 1.
- **Unmapped steps** (light 1, 2, 5; dark 1, 2, 5) are part of the scale and stay unused until a job needs them.

### 2.2 Neutral scale (`--neutral-*`, hue 250)

The scale is tinted toward the brand hue at hue 250 (Ink, Slate and Cloud sit at 245–250). Saturation falls as the steps darken, so the greys stay calm.

**Light** (contrast against the white card and the N3 canvas):

| Step | HSL | Hex | vs white | vs canvas N3 | Job |
|---|---|---|---|---|---|
| 1 | `250 40% 99.2%` | `#FCFCFE` | 1.02 | 1.11 | Not mapped (reserved for a lifted panel on the canvas). |
| 2 | `250 30% 97.6%` | `#F8F7FB` | 1.07 | 1.06 | Skeleton shimmer highlight. |
| 3 | `250 24% 95.4%` | `#F1F0F6` | 1.13 | 1.00 | **Canvas** (`--background`, the top bar) and **inset wells** (`--inset`). |
| 4 | `250 20% 93%` | `#EBEAF1` | 1.20 | 1.05 | **Sidebar plane**, muted fills (`--muted`), secondary button (`--secondary`), skeleton base. |
| 5 | `250 18% 90.6%` | `#E4E3EB` | 1.27 | 1.12 | **Subtle border** (dividers inside cards), secondary-button hover. |
| 6 | `250 16% 87.6%` | `#DCDAE4` | 1.38 | 1.22 | **Default border** (cards, tables, popovers, dialogs), sidebar count chip. |
| 7 | `250 13% 81%` | `#CAC8D5` | 1.65 | 1.46 | **Strong border** (outline buttons, chips, hovered cards), **shell lines** (sidebar edge, top bar, tree guide), scrollbar thumb. |
| 8 | `250 8% 56%` | `#898698` | 3.54 | 3.13 | **Control border** (inputs, checkbox, radio, switch-off track; 3:1), disabled text, chart comparison and «سایر». |
| 9 | `250 8% 50%` | `#79758A` | 4.44 | 3.92 | Control border on hover, neutral marks, scrollbar thumb on hover. |
| 10 | `250 10% 41%` | `#625E73` | 6.24 | 5.50 | **Low text** (`--faint`): timestamps, placeholders, kbd, axis labels, inactive nav icons, chevrons; chart «لغوشده». |
| 11 | `250 13% 34%` | `#4F4B62` | 8.35 | 7.37 | **Medium text** (`--muted-foreground`): labels, descriptions, table headers, inactive tabs and nav labels. |
| 12 | `250 24% 10%` | `#151320` | 18.33 | 16.18 | **High text** (`--foreground`): body, values, headings; inverse surfaces (tooltip, bulk bar). |

White (`0 0% 100%`) is the light card, popover, dialog and field surface. It is not a scale step.

**Dark** (contrast against the card N3 and the popover N4):

| Step | HSL | Hex | vs card N3 | vs popover N4 | Job |
|---|---|---|---|---|---|
| 1 | `250 16% 6.3%` | `#0E0D13` | 1.12 | 1.21 | **Sidebar plane** (the frame, close to Ink). |
| 2 | `250 14% 8.6%` | `#141319` | 1.07 | 1.16 | **Canvas** (`--background`, the top bar) and **inset wells** (`--inset`). |
| 3 | `250 13% 11.6%` | `#1B1A21` | 1.00 | 1.08 | **Card** and **field**. |
| 4 | `250 12% 14.6%` | `#22212A` | 1.08 | 1.00 | **Popover, menu, dialog, sheet**, sidebar active pill. |
| 5 | `250 11% 17.6%` | `#2A2832` | 1.19 | 1.10 | Muted fills, secondary button, **subtle border**, **shell lines**, skeleton base. |
| 6 | `250 10% 21%` | `#32303B` | 1.33 | 1.23 | **Default border**, secondary-button hover, sidebar count chip, skeleton highlight. |
| 7 | `250 9% 26.5%` | `#403D4A` | 1.63 | 1.50 | **Strong border**, scrollbar thumb. |
| 8 | `250 8% 45%` | `#6D6A7C` | 3.29 | 3.03 | **Control border** (3:1 on card and popover), disabled text, chart comparison and «سایر». |
| 9 | `250 7% 52%` | `#7F7C8D` | 4.25 | 3.92 | Control border on hover, neutral marks, scrollbar thumb on hover. |
| 10 | `250 8% 64%` | `#9E9CAB` | 6.41 | 5.91 | **Low text** (`--faint`), inactive nav icons, chevrons; chart «لغوشده». |
| 11 | `250 12% 76%` | `#BDBAC9` | 9.07 | 8.36 | **Medium text** (`--muted-foreground`). |
| 12 | `250 25% 94%` | `#EDECF4` | 14.72 | 13.58 | **High text** (`--foreground`); inverse surfaces. |

- **Text never uses pure white.** N12 dark is a soft off-white, and N12 light is near Ink.
- **N8 is the 3:1 step.** The jump from N7 to N8 is deliberate: N7 is the last decorative border, and N8 is the first boundary WCAG counts.

### 2.3 Status scales (`--{tone}-{3,6,9,10,11,12}`)

Each tone has six steps. Steps 3 and 6 are tuned per hue to the same contrast (light 1.14 and 1.55 against white; dark about 1.16 and 1.70 against the card), so no tone looks fainter than another.

| Step | Job |
|---|---|
| 3 | Subtle background: attention pill, callout and banner, toned ghost and outline hover |
| 6 | Border: callout and banner edge, toned outline button |
| 9 | Solid fill: destructive confirm, toned primary, a solid count badge |
| 10 | Solid fill on hover and press |
| 11 | Text, the 6px dot, icons, an invalid field's border, progress in a tone |
| 12 | Emphasis text on the subtle background (a callout title) |

**Light:**

| Tone | 3 subtle | 6 border | 9 solid | 10 solid hover | 11 text | 12 emphasis |
|---|---|---|---|---|---|---|
| success | `152 58% 91.3%` `#DCF6EA` | `152 48% 74.2%` `#9EDDBF` | `152 72% 29%` `#157F4D` | `152 72% 25%` `#126E43` | `152 70% 25%` `#136C43` | `152 50% 16%` `#143D2A` |
| warning | `40 92% 90.7%` `#FDEFD1` | `40 85% 70.8%` `#F4CA75` | `40 96% 50%` `#FAA805` | `38 96% 46%` `#E69305` | `30 85% 30%` `#8E4C0B` | `30 70% 16%` `#45290C` |
| danger | `358 85% 96%` `#FDECED` | `358 75% 86.6%` `#F6C3C5` | `358 74% 46%` `#CC1E24` | `358 74% 41%` `#B61B20` | `358 72% 40%` `#AF1D21` | `358 70% 18%` `#4E0E10` |
| info | `212 88% 94.9%` `#E7F1FD` | `212 78% 83.5%` `#B4D3F6` | `212 88% 42%` `#0D65C9` | `212 88% 37%` `#0B59B1` | `212 88% 34%` `#0A52A3` | `212 80% 18%` `#092B53` |

| Tone | 3 vs card | 6 vs card | 11 on card | 11 on canvas | 11 on its 3 | 12 on its 3 | Text on 9 | Text on 10 |
|---|---|---|---|---|---|---|---|---|
| success | 1.14 | 1.55 | 6.45 | 5.70 | 5.66 | 10.64 | white 5.03 | white 6.29 |
| warning | 1.14 | 1.55 | 6.59 | 5.81 | 5.78 | 11.71 | ink 9.31 | ink 7.45 |
| danger | 1.14 | 1.55 | 6.95 | 6.14 | 6.09 | 13.20 | white 5.56 | white 6.63 |
| info | 1.14 | 1.55 | 7.64 | 6.74 | 6.69 | 12.41 | white 5.64 | white 6.82 |

**Dark:**

| Tone | 3 subtle | 6 border | 9 solid | 10 solid hover | 11 text | 12 emphasis |
|---|---|---|---|---|---|---|
| success | `152 32% 12.9%` `#162B22` | `152 36% 21%` `#224937` | `152 62% 30%` `#1D7C50` | `152 62% 26%` `#196B45` | `152 58% 58%` `#56D298` | `152 60% 88%` `#CEF3E2` |
| warning | `38 42% 13.3%` `#302614` | `38 46% 21.7%` `#513E1E` | `40 92% 52%` `#F5AA14` | `40 92% 58%` `#F6B531` | `40 90% 62%` `#F5BB47` | `38 70% 88%` `#F6E6CB` |
| danger | `358 42% 18.4%` `#431B1D` | `358 46% 30.3%` `#712A2C` | `358 68% 50%` `#D6292F` | `358 68% 45%` `#C1252A` | `358 90% 74%` `#F88185` | `358 70% 88%` `#F6CBCC` |
| info | `212 42% 16.2%` `#18283B` | `212 46% 27%` `#254365` | `212 85% 44%` `#116AD0` | `212 85% 39%` `#0F5EB8` | `212 90% 70%` `#6EAEF7` | `212 70% 88%` `#CBDFF6` |

| Tone | 3 vs card | 6 vs card | 11 on card | 11 on canvas | 11 on its 3 | 12 on its 3 | Text on 9 | Text on 10 |
|---|---|---|---|---|---|---|---|---|
| success | 1.15 | 1.71 | 9.10 | 9.73 | 7.89 | 12.51 | white 5.18 | white 6.50 |
| warning | 1.16 | 1.69 | 9.93 | 10.63 | 8.55 | 12.10 | ink 9.29 | ink 10.10 |
| danger | 1.16 | 1.70 | 6.96 | 7.45 | 5.99 | 10.14 | white 4.98 | white 5.89 |
| info | 1.16 | 1.70 | 7.45 | 7.97 | 6.45 | 10.97 | white 5.25 | white 6.34 |

- **Text on solids.** Success, danger and info solids carry white text in both themes. Warning solids carry ink (`250 24% 10%`) in both themes.
- **Hover direction.** A white-text solid darkens on hover in both themes. The ink-on-amber warning solid darkens in light and lightens in dark, which raises its contrast either way.
- **Light warning 9 is 1.97:1 against white.** It is therefore never a standalone mark: dots, icons and progress use step 11, and the amber fill always carries ink text.

### 2.4 Semantic layer

The shadcn names stay, so the existing call sites keep working (over a thousand `text-muted-foreground` and `border-border` in admin alone). Their values change, and the new tokens are marked *(new)*. Each new token gets a `--color-*` entry in the `@theme inline` map (§2.4.8).

#### 2.4.1 Surfaces and planes

| Token | Utility | Light | Dark | Job |
|---|---|---|---|---|
| `--background` | `bg-background` | N3 `#F1F0F6` | N2 `#141319` | **Canvas**: the page behind cards, and the top bar. |
| `--sidebar` | `bg-sidebar` | N4 `#EBEAF1` | N1 `#0E0D13` | **Frame**: sidebar and the mobile nav sheet. One step below the canvas in both themes. |
| `--card` | `bg-card` | white `#FFFFFF` | N3 `#1B1A21` | Cards, table cards, inspectors, the outline-button fill. |
| `--popover` | `bg-popover` | white `#FFFFFF` | N4 `#22212A` | **Raised**: menus, selects, popovers, combobox lists, hover cards, toasts. |
| `--dialog` | `bg-dialog` | white `#FFFFFF` | N4 `#22212A` | **Overlay**: dialogs, sheets, the command palette. |
| `--field` | `bg-field` | white `#FFFFFF` | N3 `#1B1A21` | Inputs, select triggers, textareas, date triggers, the top-bar search. |
| `--inset` *(new)* | `bg-inset` | N3 `#F1F0F6` | N2 `#141319` | **Inset**: wells inside a card, the table header row, sticky card footers, code, drop zones, the stat-tile icon chip. |
| `--muted` | `bg-muted` | N4 `#EBEAF1` | N5 `#2A2832` | Small quiet fills: progress and slider track, segmented track, kbd, count chip, avatar fallback, skeleton base. |
| `--overlay` | `bg-overlay` | ink at 25% (`250 24% 10% / 0.25`) | `250 16% 3% / 0.55` | Scrim behind dialogs and sheets. |

**The separation recipe** (what fixes "everything is near-white"):

- **Light, three planes.** The sidebar (N4) sits one step below the canvas (N3) and has an N7 shell line. Cards are white on the canvas (1.13:1) with an N6 edge and `shadow-xs`. Inside a card, dividers use N5 and wells use `bg-inset`. The top bar shares the canvas and is closed by the same N7 shell line as the brand cell, so the sidebar and top bar read as one frame.
- **Dark, a lightness ladder.** Frame N1, then canvas N2, card N3, and popover, menu and dialog N4. Edges carry the separation: N6 on cards, and N6 plus a stronger shadow on floating surfaces. A shadow never separates anything in dark.
- **Controls on the canvas are raised.** A field, search box or outline button sitting directly on the canvas is white (`bg-field`, `bg-card`) with its border, never transparent. That is what keeps toolbars and page headers crisp on the tint.
- **Inverse surface.** The tooltip, the bulk bar and the active granularity tab use the inverse pair `bg-foreground text-background` (16.18:1 light, 15.75:1 dark). In dark the tooltip and the bulk bar switch to `bg-popover` instead.

#### 2.4.2 Interactive states

| Token | Utility | Light | Dark | Job |
|---|---|---|---|---|
| `--accent` | `bg-accent` | ink 5% (`250 24% 10% / 0.05`, `#F3F3F4` on white) | white 6% (`0 0% 100% / 0.06`, `#29282E` on card) | **Hover** on any surface (rows, menu items, ghost buttons, nav rows) and an open trigger. Translucent, so one token works on white, canvas, sidebar and popover. |
| `--pressed` *(new)* | `bg-pressed` | ink 9% (`250 24% 10% / 0.09`, `#EAEAEB` on white) | white 10% (`0 0% 100% / 0.1`, `#323137` on card) | **Pressed** (`active:`) for ghost buttons and nav rows. |
| `--secondary` | `bg-secondary` | N4 `#EBEAF1` | N5 `#2A2832` | Secondary button fill, and the outline button's hover. |
| `--secondary-hover` | `bg-secondary-hover` | N5 `#E4E3EB` | N6 `#32303B` | Secondary button hover and press; the dark active segment of a SegmentedControl. |
| `--selected` | `bg-selected` | V3 `#F1EDFF` | V3 `#261E48` | **Selected**: selected row, checked menu item, `aria-pressed` toggle, selected option card; also the rare decorative brand wash. |
| `--selected-hover` *(new)* | `bg-selected-hover` | V4 `#E7E1FF` | V4 `#2D2258` | A selected row or item under the pointer. |
| `--selected-border` *(new)* | `border-selected-border` | V6 `#CFC3FD` | V6 `#3E2D80` | Brand-tinted edge of a brand-washed chip or card. A selection that must be told apart by its edge uses `border-ring`. |
| `--primary` | `bg-primary` | V9 `#6E50F5` | V9 `#6E50F5` | Fill only: primary button, switch on, checkbox and radio checked, progress, slider range, unread dot. |
| `--primary-hover` *(new)* | `bg-primary-hover` | V10 `#5D3EE5` | V8 `#5D3EE5` | Primary hover and press (both darken, so white text stays at 6.39:1). |
| `--primary-foreground` | `text-primary-foreground` | white `#FFFFFF` | white `#FFFFFF` | Text and icons on `--primary`. |

- **Hover is translucent.** One `--accent` reads on every plane: white, canvas, sidebar, popover and the selected wash. A row that is selected uses `--selected-hover` instead of stacking `--accent`.
- **Rows:** hover `bg-accent`, selected `bg-selected`, selected and hovered `bg-selected-hover`. There is never a ring on a row.

#### 2.4.3 Borders

| Token | Utility | Light | Dark | Job |
|---|---|---|---|---|
| `--border-subtle` *(new)* | `border-border-subtle`, `divide-border-subtle` | N5 `#E4E3EB` | N5 `#2A2832` | Dividers **inside** a card: table body rows, list rows, section rules, the segmented track edge. |
| `--border` | `border-border` | N6 `#DCDAE4` | N6 `#32303B` | **Default edge** of cards, table cards, popovers, menus, dialogs, sheets, inspectors; the table header rule; the neutral status pill. |
| `--border-strong` *(new)* | `border-border-strong` | N7 `#CAC8D5` | N7 `#403D4A` | Outline buttons, filter chips, a hovered interactive card, scrollbar thumb. |
| `--input` | `border-input` | N8 `#898698` | N8 `#6D6A7C` | **Form controls** (3:1): input, select trigger, textarea, combobox, number field, date trigger, checkbox, radio, switch-off track (`bg-input`), drop-zone dashes. |
| `--input-hover` *(new)* | `border-input-hover` | N9 `#79758A` | N9 `#7F7C8D` | A form control under the pointer. |
| `--ring` | `outline-ring`, `border-ring`, `ring-ring` | V9 `#6E50F5` | V10 `#896CFB` | Focus outline, focused-input border, a selection told apart by its edge, a drag ring. |
| `--sidebar-border` | `border-sidebar-border` | N7 `#CAC8D5` | N5 `#2A2832` | **Shell lines**: sidebar edge, brand-cell rule, sidebar footer rule, **top-bar bottom rule**, nav tree guide. |

#### 2.4.4 Text

| Token | Utility | Light | Dark | Job |
|---|---|---|---|---|
| `--foreground` | `text-foreground` | N12 `#151320` | N12 `#EDECF4` | **High**: body, cell values, headings, KPI values, the active nav label. |
| `--foreground-heading` | `text-foreground-heading` | N12 `#151320` | N12 `#EDECF4` | Kept as an alias of `--foreground` for page and dialog titles. |
| `--muted-foreground` | `text-muted-foreground` | N11 `#4F4B62` | N11 `#BDBAC9` | **Medium**: labels, descriptions, helper text, table headers, inactive tabs, inactive nav labels, control icons. |
| `--faint` | `text-faint` | N10 `#625E73` | N10 `#9E9CAB` | **Low** (now AA): timestamps, placeholders, kbd hints, tab counts, chart axis text, nav icons and chevrons. |
| `--disabled` *(new)* | `text-disabled` | N8 `#898698` | N8 `#6D6A7C` | **Disabled** control labels only (exempt from AA by WCAG 1.4.3). |
| `--link` | `text-link` | V11 `#5134C5` | V11 `#B6A3FF` | **Link and accent text**: inline links, accent icons, the active nav icon. |
| `--primary-foreground` | `text-primary-foreground` | white `#FFFFFF` | white `#FFFFFF` | **On solid**: text on `--primary` and on the white-text tone solids. |

- **The tiers moved one step darker in light and lighter in dark.** `text-muted-foreground` is now the medium tier (8.35:1 on white, up from 5.83), which is most of what makes the UI stop looking faint. `text-faint` is now the AA low tier (6.24:1 on white, up from 2.87), so placeholders, kbd hints and tab counts are legible.
- **`text-primary` is still never text.** Accent text is `text-link`.
- **Icons** follow their label's tier. Inactive nav icons and chevrons use `text-faint`; icons inside controls use `text-muted-foreground`.

#### 2.4.5 Status tokens

| Token | Utility | Step (both themes) | Job |
|---|---|---|---|
| `--{tone}` | `text-{tone}`, `bg-{tone}` (dot), `fill-{tone}`, `border-{tone}` (invalid field) | 11 | Tone text, 6px dot, tone icon, progress in a tone, invalid border |
| `--{tone}-subtle` *(new)* | `bg-{tone}-subtle` | 3 | Attention pill, callout and banner, toned hover |
| `--{tone}-border` *(new)* | `border-{tone}-border` | 6 | Callout and banner edge, toned outline button |
| `--{tone}-solid` *(new)* | `bg-{tone}-solid` | 9 | Destructive confirm (danger), toned primary, solid count badge |
| `--{tone}-solid-hover` *(new)* | `bg-{tone}-solid-hover` | 10 | Hover and press of the solid |
| `--{tone}-foreground` | `text-{tone}-foreground` | white; warning: ink `250 24% 10%` | Text on the solid |
| `--{tone}-emphasis` *(new)* | `text-{tone}-emphasis` | 12 | Callout title on the subtle background |

`{tone}` is `success`, `warning`, `danger` or `info`. `--destructive` and `--destructive-foreground` alias `--danger-solid` and `--danger-foreground` until the §2.8 sweep is done, and then they are deleted.

#### 2.4.6 Sidebar tokens

| Token | Utility | Light | Dark | Job |
|---|---|---|---|---|
| `--sidebar-foreground` | `text-sidebar-foreground` | N11 `#4F4B62` | N11 `#BDBAC9` | Inactive nav labels. |
| `--sidebar-accent` | `bg-sidebar-accent` | white `#FFFFFF` | N4 `#22212A` | **Active nav pill** (with `shadow-xs`). |
| `--sidebar-accent-foreground` | `text-sidebar-accent-foreground` | N12 `#151320` | N12 `#EDECF4` | Active nav label; count-chip digits. |
| `--sidebar-chip` *(new)* | `bg-sidebar-chip` | N6 `#DCDAE4` | N6 `#32303B` | Count chip fill. |
| `--sidebar-primary` | `bg-sidebar-primary` | Raayti Purple `#7A5CFF` | Raayti Purple `#7A5CFF` | The logo-mark tile only (Raayti Purple `251 100% 68%`, both themes). |
| `--sidebar-primary-foreground` | `text-sidebar-primary-foreground` | white `#FFFFFF` | white `#FFFFFF` | The glyph on the mark tile. |
| `--sidebar-ring` | `outline-sidebar-ring` | V9 `#6E50F5` | V10 `#896CFB` | Same as `--ring`. |

The sidebar's hover and press use the global `--accent` and `--pressed`, and its inactive icons use `--faint`. §6.11 has the anatomy.

#### 2.4.7 Elevation and shadows

| Token | Light (shadow colour `250 30% 15%`) | Dark |
|---|---|---|
| `--shadow-xs` *(new; overrides Tailwind's `shadow-xs`)* | `0 1px 2px hsl(250 30% 15% / 0.06)` | `inset 0 1px 0 hsl(0 0% 100% / 0.04)` (a top highlight, not a drop) |
| `--shadow-popover` | `0 4px 12px -2px hsl(250 30% 15% / 0.10), 0 2px 4px -2px hsl(250 30% 15% / 0.06)` | `0 8px 24px -4px hsl(0 0% 0% / 0.45), inset 0 1px 0 hsl(0 0% 100% / 0.04)` |
| `--shadow-modal` | `0 16px 40px -8px hsl(250 30% 15% / 0.18), 0 4px 8px -4px hsl(250 30% 15% / 0.08)` | `0 24px 48px -12px hsl(0 0% 0% / 0.60), inset 0 1px 0 hsl(0 0% 100% / 0.05)` |

§4.2 says which surface takes which shadow. The skeleton uses `--skeleton-base` (light N4, dark N5) and `--skeleton-highlight` (light N2, dark N6). The `.custom-scrollbar` thumb is N7, and N8 on hover.

#### 2.4.8 Tailwind map

- **Add** `--color-*` entries for `inset`, `pressed`, `selected-hover`, `selected-border`, `primary-hover`, `border-subtle`, `border-strong`, `input-hover`, `disabled`, `sidebar-chip`, `chart-6`…`chart-8`, `chart-comparison`, `chart-other` and `chart-seq-1`…`chart-seq-5`, and for `{tone}-subtle`, `{tone}-border`, `{tone}-solid`, `{tone}-solid-hover` and `{tone}-emphasis` per tone.
- **Tone keys reference the palette step directly** (`--color-success: hsl(var(--success-11))`, `--color-success-subtle: hsl(var(--success-3))`). This keeps v1's workaround for the `@theme inline` resolver, which drops the `hsl()` wrap when a tone key goes through a same-named middle token. The semantic `--success` alias stays for `hsl(var(--success))` in chart code.
- **Shadows:** `--shadow-xs: var(--shadow-xs-value)` joins `--shadow-popover` and `--shadow-modal`.
- **Remove** `--color-destructive` and `--color-destructive-foreground` once the sweep is done.

**Platform.** `apps/platform/src/styles/globals.css` defines the same palette names and the same semantic map, so every panel-kit primitive renders identically in both panels.

- The neutral scale uses **hue 226** with the same saturation and lightness.
- The violet uses **hue 262** with the same steps, except light V9 `262 85% 61%` and V10 `262 72% 54%`, and dark V8 `262 72% 54%` and V9 `262 85% 61%`. That gives white text 5.05:1 on the fill and 6.38:1 on hover.
- The status scales and the chart palette are shared verbatim.
- Checked with the same pairs as §2.7, the tightest platform values are 4.55:1 (light low text on sidebar hover) and 3.07:1 (light control border on the canvas). Both pass.

### 2.5 Focus

| Element | Classes |
|---|---|
| Buttons, tabs, menu triggers, links, nav rows | `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`. Nav rows and list rows use `-outline-offset-2` (inset). |
| Inputs, selects, textareas, date triggers | `focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20` |
| Inside menus and lists | No ring; the highlighted row (`bg-accent`) is the focus. |

The ring is V9 in light (5.09:1 on white, 4.49 on the canvas, 4.26 on the sidebar) and V10 in dark (4.61 on the card, 4.25 on a popover, 5.16 on the sidebar). The 3px `ring-ring/50` glow stays gone.

### 2.6 Charts

**Categorical palette.** The order is fixed and never cycled. A chart with *k* categories uses slots 1 to *k*. Slot 1 is the brand violet.

| Slot | Hue | Light | vs white | Dark | vs card |
|---|---|---|---|---|---|
| `--chart-1` | violet | V9 `251 89% 63.7%` `#6E50F5` | 5.09 | V10 `252 95% 70.5%` `#896CFB` | 4.61 |
| `--chart-2` | teal | `170 100% 30%` `#009980` | 3.58 | `174 70% 40%` `#1FAD9F` | 6.20 |
| `--chart-3` | amber | `34 95% 42%` `#D17905` | 3.26 | `36 85% 45%` `#D48611` | 5.93 |
| `--chart-4` | pink | `330 68% 50%` `#D62980` | 4.68 | `330 72% 62%` `#E4589E` | 5.09 |
| `--chart-5` | sky | `205 85% 44%` `#1180D0` | 4.18 | `205 80% 55%` `#309CE8` | 5.79 |
| `--chart-6` | green | `140 55% 34%` `#278647` | 4.58 | `140 48% 44%` `#3AA65E` | 5.59 |
| `--chart-7` | plum | `285 55% 45%` `#9234B2` | 6.26 | `285 55% 64%` `#BC71D6` | 5.32 |
| `--chart-8` | orange | `18 85% 50%` `#EC5413` | 3.59 | `20 85% 58%` `#EF7639` | 6.02 |

- **Validated with the dataviz `validate_palette` checks** (lightness band, chroma floor, CVD and normal-vision separation of neighbours, 3:1 against the surface). Light on white: worst neighbouring pair ΔE 11.1 colour-blind and 21.5 normal. Dark on the card: 13.4 and 20.9.
- **Charts where any two marks can touch** (scatter, maps) use slots 1 to 3 only. Those are the slots that pass every pairing.

**Neutral and comparison series.**

| Token | Light | Dark | Job |
|---|---|---|---|
| `--chart-comparison` *(new)* | N8 `#898698` (3.54) | N8 `#6D6A7C` (3.29) | Previous-period series, always dashed |
| `--chart-other` *(new)* | N8 `#898698` | N8 `#6D6A7C` | The donut's folded «سایر» slice, and «پیش‌نویس» |
| gridlines | `--border-subtle` | `--border-subtle` | `stroke="hsl(var(--border-subtle))"` |
| axis and legend text | `--faint` / `--muted-foreground` | same | Axis ticks `--faint`, legend labels `--muted-foreground` |
| area fill | `--chart-1` at 12% → 0% | same | The one allowed alpha fill in charts |

**Order-status donut.** The colour follows the status, and the slice order is completed → processing → pending → cancelled → failed → on-hold → refunded → «سایر» (draft and the folded remainder).

| Status | Token | Light | Dark |
|---|---|---|---|
| completed | `--chart-status-completed` → `--chart-6` | `#278647` | `#3AA65E` |
| processing | `--chart-status-processing` → `--chart-5` | `#1180D0` | `#309CE8` |
| pending | `--chart-status-pending` → `--chart-3` | `#D17905` | `#D48611` |
| cancelled | `--chart-status-cancelled` → N10 | `#625E73` | `#9E9CAB` |
| failed | `--chart-status-failed` → danger 9 | `#CC1E24` | `#D6292F` |
| on-hold | `--chart-status-on-hold` → `--chart-2` | `#009980` | `#1FAD9F` |
| refunded | `--chart-status-refunded` → `--chart-7` | `#9234B2` | `#BC71D6` |
| draft and «سایر» | `--chart-status-draft`, `--chart-other` → N8 | `#898698` | `#6D6A7C` |

The order was searched over every permutation, including the pair where the ring wraps from the last slice back to the first. Light: worst neighbour ΔE 11.1 colour-blind and 17.2 normal. Dark: 8.8 and 16.4. Every slice is at least 3:1 against the card. The two greys are never neighbours, and the chroma check reports only them, by design. Slices keep a 2px card-coloured gap, and the legend always shows the values.

**Other meaning palettes** (the tokens keep their names, and their values become references):

| Token | Maps to |
|---|---|
| `--chart-device-mobile`, `-desktop`, `-tablet` | `--chart-1`, `--chart-2`, `--chart-3` |
| `--chart-audience-member`, `-guest` | `--chart-1`, `--chart-2` |
| `--chart-visitor-new`, `-returning` | `--chart-1`, `--chart-2` |
| `--chart-vital-good`, `-ni`, `-poor` | `--chart-6`, `--chart-3`, danger 9 |
| `--chart-ink-on-fill` | Deleted. Labels never sit inside a chart fill: no single text colour passes 4.5:1 on every light slot. They go in the legend row or beside the mark. |

**Sequential ramp** (`--chart-seq-1…5`, magnitude and heatmaps):

- Light: V7 `#BBABFA` → V8 `#9C86F3` → V9 `#6E50F5` → V11 `#5134C5` → V12 `#271A5B`.
- Dark: V7 `#5039AC` → V9 `#6E50F5` → V10 `#896CFB` → V11 `#B6A3FF` → V12 `#E7E0FF`.
- Both pass the ordinal check: lightness only moves one way, each step differs from the next by OKLCH ΔL 0.06 or more, and the lightest step clears 2:1 against the surface (2.04 light, 2.07 dark).

**Single-series charts and sparklines:** the line is `--chart-1`, the area is `--chart-1` from 12% to 0%, gridlines are `--border-subtle`, and axis text is `--faint`.

### 2.7 Contrast verification

These are the floors that CI checks (§7.5). Text needs 4.5:1 and graphics 3:1, in both themes, on every surface where the pairing can appear, hover and selection included.

**Light — text on resting surfaces**

| Text | card / popover / dialog / field | canvas | sidebar | inset | muted / secondary | selected | active pill |
|---|---|---|---|---|---|---|---|
| High `--foreground` `#151320` | 18.33 | 16.18 | 15.33 | 16.18 | 15.33 | 15.97 | 18.33 |
| Medium `--muted-foreground` `#4F4B62` | 8.35 | 7.37 | 6.99 | 7.37 | 6.99 | 7.27 | 8.35 |
| Low `--faint` `#625E73` | 6.24 | 5.50 | 5.22 | 5.50 | 5.22 | 5.43 | 6.24 |
| Link `--link` `#5134C5` | 7.93 | 7.00 | 6.64 | 7.00 | 6.64 | 6.91 | 7.93 |

**Light — text on states**

| Text | hover on card | hover on canvas | hover on sidebar | hover on popover | pressed on card | secondary hover | selected + hover |
|---|---|---|---|---|---|---|---|
| High `--foreground` `#151320` | 16.53 | 14.64 | 13.86 | 16.53 | 15.24 | 14.39 | 14.50 |
| Medium `--muted-foreground` `#4F4B62` | 7.53 | 6.67 | 6.31 | 7.53 | 6.94 | 6.55 | 6.60 |
| Low `--faint` `#625E73` | 5.62 | 4.98 | 4.71 | 5.62 | 5.19 | 4.89 | 4.93 |
| Link `--link` `#5134C5` | 7.15 | 6.34 | 6.00 | 7.15 | 6.60 | 6.23 | 6.28 |

**Light — specific pairs**

| Pair | Tokens | Ratio |
|---|---|---|
| Text on the primary fill | white on `--primary` | 5.09 |
| Text on the primary hover | white on `--primary-hover` | 6.39 |
| Placeholder | `--faint` on `--field` | 6.24 |
| kbd hint, count chip | `--faint` / `--muted-foreground` on `--muted` | 5.22 / 6.99 |
| Neutral label chip | `--muted-foreground` on `--secondary` | 6.99 |
| Sidebar label, inactive | `--sidebar-foreground` on `--sidebar` / hover | 6.99 / 6.31 |
| Sidebar label, active | `--sidebar-accent-foreground` on `--sidebar-accent` | 18.33 |
| Sidebar count digits | `--sidebar-accent-foreground` on `--sidebar-chip` | 13.26 |
| Tooltip (inverse) | `--background` on `--foreground` | 16.18 |

**Light — graphics (3:1)**

| Graphic (needs 3:1) | Against | Ratio |
|---|---|---|
| Control border `--input` | card · canvas · popover | 3.54 · 3.13 · 3.54 |
| Switch-off track `bg-input` | card | 3.54 |
| Focus ring `--ring` | card · canvas · sidebar · popover · inset | 5.09 · 4.49 · 4.26 · 5.09 · 4.49 |
| Checked checkbox, switch on, progress `--primary` | card · popover | 5.09 · 5.09 |
| Active nav icon `--link` | active pill | 7.93 |
| Active guide segment `--link` | sidebar | 6.64 |
| Unread and closed-group dot `--primary` | sidebar · canvas | 4.26 · 4.49 |
| Inactive nav icon and chevron `--faint` | sidebar · hover | 5.22 · 4.71 |
| success dot `--success` | card · canvas | 6.45 · 5.70 |
| warning dot `--warning` | card · canvas | 6.59 · 5.81 |
| danger dot `--danger` | card · canvas | 6.95 · 6.14 |
| info dot `--info` | card · canvas | 7.64 · 6.74 |

**Light — planes and edges** (design targets, not WCAG)

| Plane or edge | Ratio |
|---|---|
| Canvas against card | 1.13 |
| Sidebar against canvas | 1.05 |
| Popover against card | 1.00 |
| Default border against card · canvas | 1.38 · 1.22 |
| Subtle border against card | 1.27 |
| Strong border against card · canvas | 1.65 · 1.46 |
| Shell line against sidebar · canvas | 1.38 · 1.46 |
| Inset against card | 1.13 |
| Muted / secondary against card | 1.20 |
| Hover against card · canvas · sidebar · popover | 1.11 · 1.11 · 1.11 · 1.11 |
| Selected against card | 1.15 |
| Active pill against sidebar | 1.20 |
| Count chip against sidebar · pill | 1.16 · 1.38 |

**Dark — text on resting surfaces**

| Text | card / field | popover / dialog | canvas | sidebar | inset | muted / secondary | selected | active pill |
|---|---|---|---|---|---|---|---|---|
| High `--foreground` `#EDECF4` | 14.72 | 13.58 | 15.75 | 16.49 | 15.75 | 12.37 | 13.15 | 13.58 |
| Medium `--muted-foreground` `#BDBAC9` | 9.07 | 8.36 | 9.70 | 10.16 | 9.70 | 7.62 | 8.10 | 8.36 |
| Low `--faint` `#9E9CAB` | 6.41 | 5.91 | 6.86 | 7.18 | 6.86 | 5.38 | 5.73 | 5.91 |
| Link `--link` `#B6A3FF` | 7.95 | 7.33 | 8.51 | 8.91 | 8.51 | 6.68 | 7.10 | 7.33 |

**Dark — text on states**

| Text | hover on card | hover on canvas | hover on sidebar | hover on popover | pressed on card | secondary hover | selected + hover |
|---|---|---|---|---|---|---|---|
| High `--foreground` `#EDECF4` | 12.46 | 13.62 | 14.47 | 11.43 | 10.98 | 11.04 | 12.09 |
| Medium `--muted-foreground` `#BDBAC9` | 7.67 | 8.39 | 8.91 | 7.04 | 6.77 | 6.80 | 7.45 |
| Low `--faint` `#9E9CAB` | 5.43 | 5.93 | 6.30 | 4.98 | 4.78 | 4.81 | 5.26 |
| Link `--link` `#B6A3FF` | 6.73 | 7.36 | 7.82 | 6.17 | 5.93 | 5.96 | 6.53 |

**Dark — specific pairs**

| Pair | Tokens | Ratio |
|---|---|---|
| Text on the primary fill | white on `--primary` | 5.09 |
| Text on the primary hover | white on `--primary-hover` | 6.39 |
| Placeholder | `--faint` on `--field` | 6.41 |
| kbd hint, count chip | `--faint` / `--muted-foreground` on `--muted` | 5.38 / 7.62 |
| Neutral label chip | `--muted-foreground` on `--secondary` | 7.62 |
| Sidebar label, inactive | `--sidebar-foreground` on `--sidebar` / hover | 10.16 / 8.91 |
| Sidebar label, active | `--sidebar-accent-foreground` on `--sidebar-accent` | 13.58 |
| Sidebar count digits | `--sidebar-accent-foreground` on `--sidebar-chip` | 11.04 |
| Tooltip (inverse) | `--background` on `--foreground` | 15.75 |

**Dark — graphics (3:1)**

| Graphic (needs 3:1) | Against | Ratio |
|---|---|---|
| Control border `--input` | card · canvas · popover | 3.29 · 3.52 · 3.03 |
| Switch-off track `bg-input` | card | 3.29 |
| Focus ring `--ring` | card · canvas · sidebar · popover · inset | 4.61 · 4.93 · 5.16 · 4.25 · 4.93 |
| Checked checkbox, switch on, progress `--primary` | card · popover | 3.39 · 3.13 |
| Active nav icon `--link` | active pill | 7.33 |
| Active guide segment `--link` | sidebar | 8.91 |
| Unread and closed-group dot `--primary` | sidebar · canvas | 3.80 · 3.63 |
| Inactive nav icon and chevron `--faint` | sidebar · hover | 7.18 · 6.30 |
| success dot `--success` | card · canvas | 9.10 · 9.73 |
| warning dot `--warning` | card · canvas | 9.93 · 10.63 |
| danger dot `--danger` | card · canvas | 6.96 · 7.45 |
| info dot `--info` | card · canvas | 7.45 · 7.97 |

**Dark — planes and edges**

| Plane or edge | Ratio |
|---|---|
| Canvas against card | 1.07 |
| Sidebar against canvas | 1.05 |
| Popover against card | 1.08 |
| Default border against card · canvas | 1.33 · 1.43 |
| Subtle border against card | 1.19 |
| Strong border against card · canvas | 1.63 · 1.75 |
| Shell line against sidebar · canvas | 1.33 · 1.27 |
| Inset against card | 1.07 |
| Muted / secondary against card | 1.19 |
| Hover against card · canvas · sidebar · popover | 1.18 · 1.16 · 1.14 · 1.19 |
| Selected against card | 1.12 |
| Active pill against sidebar | 1.21 |
| Count chip against sidebar · pill | 1.49 · 1.23 |

**Status text** (attention pills, callouts, solids): see the two contrast tables in §2.3. Every step-11 text is at least 5.66:1 on white, the canvas and its own subtle background in light, and at least 5.99:1 in dark. Every solid carries its text at 4.98:1 or more.

**Low margins, on purpose and still passing.** Light `--faint` on sidebar hover is 4.71; dark `--faint` on a pressed card is 4.78; the dark control border on a popover is 3.03. Don't lighten N10 (light), N8 (dark) or the hover alphas without re-running §7.5.

### 2.8 Migration map

Apply it mechanically, in this order. "Keep the prefix" means a variant such as `hover:`, `dark:`, `data-[…]:` or `aria-invalid:` stays in front of the new class.

**1. Palette (`globals.css` only).** Delete v1's `--color-gray-*`, `--color-brand-*`, `--{tone}-h` and `--{tone}-foreground-h`, and the intermediate aliases `--background-base`, `--background-layer-1`, `--background-layer-2`, `--background-subdued`, `--background-elevated`, `--foreground-base`, `--foreground-subdued` and `--foreground-disabled`. Paste the §2.1 to §2.3 scales and `--brand-purple`. The only direct palette reads outside CSS are platform's `hsl(var(--warning-h))` and `hsl(var(--danger-h))` in `components/charts/severity.ts` and `SeverityMarker.tsx`; they become `hsl(var(--warning))` and `hsl(var(--danger))`.

**2. Semantic token values** (`globals.css`; the class names stay):

| Token | v1 light → v2 light | v1 dark → v2 dark |
|---|---|---|
| `--background` | gray-75 `#F5F4FA` → N3 `#F1F0F6` | gray-75 `#121119` → N2 `#141319` |
| `--sidebar` | `#F0EFF6` → N4 `#EBEAF1` | Ink `#0B0A14` → N1 `#0E0D13` |
| `--card`, `--card-foreground` | white, gray-900 → white, N12 | `#17161E`, gray-800 → N3, N12 |
| `--popover` | white → white | `#1C1B24` → N4 `#22212A` |
| `--dialog` | white → white | `#201F28` → N4 `#22212A` |
| `--field` | white → white | white at 3.5% → N3 `#1B1A21` |
| `--muted` | gray-100 `#EFEEF5` → N4 | gray-150 → N5 `#2A2832` |
| `--secondary` | gray-100 → N4 | gray-200 → N5 |
| `--secondary-hover` | gray-150 → N5 | gray-300 → N6 |
| `--accent` | gray-150 (solid) → ink 5% | gray-200 (solid) → white 6% |
| `--selected` | brand-100 `#EEE9FF` → V3 `#F1EDFF` | `#211B3D` → V3 `#261E48` |
| `--border` | gray-200 `#E2E1EA` → N6 `#DCDAE4` | `#26252F` → N6 `#32303B` |
| `--input` | `#D9D8E2` → N8 `#898698` | `#2F2E39` → N8 `#6D6A7C` |
| `--ring`, `--sidebar-ring` | brand-500 `#7A5CFF` → V9 `#6E50F5` | brand-500 → V10 `#896CFB` |
| `--foreground`, `--foreground-heading`, `--*-foreground` (card, popover, dialog, secondary, accent) | gray-900 → N12 `#151320` | gray-800 / gray-900 → N12 `#EDECF4` |
| `--muted-foreground` | gray-500 `#656377` → N11 `#4F4B62` | gray-500 `#8E8D9A` → N11 `#BDBAC9` |
| `--faint` | gray-400 `#9897A6` → N10 `#625E73` | gray-400 `#5F5E6B` → N10 `#9E9CAB` |
| `--primary` | brand-600 → V9 (same value) | same |
| `--link` | brand-700 `#5E3FE0` → V11 `#5134C5` | brand-400 `#9B7BFF` → V11 `#B6A3FF` |
| `--success`, `--warning`, `--danger`, `--info` | `-h` light → step 11 | `-h` dark → step 11 |
| `--{tone}-foreground` | white → white (warning: ink) | near-black → white (warning: ink) |
| `--destructive`, `--destructive-foreground` | → aliases of `--danger-solid`, `--danger-foreground`, then deleted | same |
| `--sidebar-foreground` | gray-600 Slate → N11 | gray-600 → N11 |
| `--sidebar-accent` | gray-150 → white | gray-150 → N4 |
| `--sidebar-accent-foreground` | gray-900 → N12 | gray-900 → N12 |
| `--sidebar-border` | gray-200 → N7 `#CAC8D5` | `246 12% 13%` → N5 `#2A2832` |
| `--sidebar-primary` | brand-500 → `--brand-purple` (same value) | same |
| `--overlay` | `246 33% 6% / 0.25` → `250 24% 10% / 0.25` | `246 33% 3% / 0.55` → `250 16% 3% / 0.55` |
| `--shadow-popover-value`, `--shadow-modal-value` | → §2.4.7 | → §2.4.7 |
| `--skeleton-base`, `--skeleton-highlight` | gray-150, white → N4, N2 | `247 13% 14.5%`, `247 12% 19%` → N5, N6 |
| `--chart-1`…`--chart-5` | brand and grey steps → §2.6 categorical | same |
| `--chart-status-*`, `-device-*`, `-audience-*`, `-visitor-*`, `-vital-*` | hex → triples referencing §2.6 | same |

New tokens, all defined in §2.4: `--inset`, `--pressed`, `--selected-hover`, `--selected-border`, `--primary-hover`, `--border-subtle`, `--border-strong`, `--input-hover`, `--disabled`, `--sidebar-chip`, `--{tone}-subtle`, `--{tone}-border`, `--{tone}-solid`, `--{tone}-solid-hover`, `--{tone}-emphasis`, `--chart-6`…`8`, `--chart-comparison`, `--chart-other`, `--chart-seq-1`…`5`, `--shadow-xs-value`.

**3. Class migrations** (in `apps/admin/src`, `apps/platform/src` and `packages/panel-kit/src`; keep the prefix):

| v1 class | v2 class | Note |
|---|---|---|
| `bg-muted/20` … `bg-muted/70` (resting) | `bg-inset` | wells, card footers, previews, drop zones |
| `hover:bg-muted`, `hover:bg-muted/40` … `/70` | `hover:bg-accent` | |
| `bg-accent/30` … `/60` | `bg-accent` | the token is already translucent |
| `border-border/40` … `/70`, `divide-border/40` … `/70`, `bg-border/60` … `/70` | `border-border-subtle`, `divide-border-subtle`, `bg-border-subtle` | |
| `border-border` on a row divider inside a card | `border-border-subtle` | table body rows, list rows; card edges stay `border-border` |
| `text-muted-foreground/30` … `/80`, `text-foreground/40` | `text-faint` | |
| `text-foreground/70` … `/80` | `text-muted-foreground` | |
| `bg-{tone}/5` … `/20` (plus any `dark:bg-{tone}/14`) | `bg-{tone}-subtle` | delete the `dark:` duplicate |
| `bg-destructive/5` … `/10` | `bg-danger-subtle` | |
| `hover:bg-{tone}/10`, `data-[highlighted]:bg-danger/10` | `hover:bg-{tone}-subtle`, `data-[highlighted]:bg-danger-subtle` | |
| `border-{tone}/30` … `/50`, `border-destructive/30` … `/40` | `border-{tone}-border`, `border-danger-border` | |
| `bg-{tone}` with `text-{tone}-foreground` (a filled control or badge) | `bg-{tone}-solid` | a 6px dot keeps `bg-{tone}` |
| `hover:bg-{tone}/90`, `hover:bg-danger/90` | `hover:bg-{tone}-solid-hover` | |
| `text-destructive`, `bg-destructive`, `text-destructive-foreground`, `border-destructive` | `text-danger`, `bg-danger-solid`, `text-danger-foreground`, `border-danger` | |
| `ring-destructive/20` … `/40` | `ring-danger/20` | a focus halo, allowed alpha |
| `bg-primary/[0.04]`, `bg-primary/5` … `/20` | `bg-selected` | |
| `border-primary/20` … `/60` | `border-selected-border` | |
| `ring-primary/20` … `/70`, `ring-ring/40` … `/50` (selection, drag, today) | `ring-ring` | at the stated ring width, no alpha |
| `bg-primary/30` … `/60` (connectors, resize handles) | `bg-primary`, or `hover:bg-ring` for a handle | |
| `hover:bg-primary/90`, `active:bg-primary/85` | `hover:bg-primary-hover active:bg-primary-hover` | |
| `hover:border-ring/40` on a field or picker | `hover:border-input-hover` | |
| `hover:border-ring/40` on a card | `hover:border-border-strong` | |
| `border-foreground/20` … `/60` on a checkbox, radio or control | `border-input`, with hover `border-input-hover` | |
| `bg-muted-foreground/35` … `/40`, `dark:bg-foreground/70` (switch-off track) | `bg-input` | |
| `bg-muted-foreground/40` … `/50` (decorative dots, idle bars) | `bg-border-strong` | |
| `hover:bg-muted-foreground/15`, `hover:bg-foreground/8` … `/10` | `hover:bg-accent` | |
| `bg-foreground/25`, `hover:bg-foreground/40` (scrollbar thumb) | `bg-border-strong`, `hover:bg-input` | |
| `bg-secondary` used as a track | `bg-muted` | |
| `bg-background` inside a card (a nested surface) | `bg-inset` | review each one |
| `shadow-xs` or `shadow-sm` on a card | `shadow-xs` (new value) | buttons and inputs carry no shadow |

**Alpha that stays** (the §7.4 allowlist): focus halos `ring-ring/20` and `ring-danger/20`; the scrim `bg-overlay`; translucent sticky chrome with `backdrop-blur` (`bg-card/90` … `/95`, `bg-background/80` … `/95`, `bg-popover/95`, `bg-dialog/95`); overlays on images and on the inverse surface (`bg-foreground/…`, `bg-background/…`, `text-background/…`); and the chart area fill.

**4. Panel-kit primitives:**

| Primitive | v2 colour classes |
|---|---|
| Button | §5.2 |
| Input, Textarea, NumberField, date trigger | `border-input bg-field hover:border-input-hover placeholder:text-faint` plus the §2.5 input focus; `aria-invalid:border-danger aria-invalid:ring-danger/20`; NumberField stepper `hover:bg-accent` |
| Select | Trigger as Input, plus `data-[popup-open]:border-ring`. Popup `bg-popover border-border shadow-popover`, highlighted `bg-accent` |
| Checkbox, Radio | `border-input bg-field hover:border-input-hover`; checked `bg-primary border-primary text-primary-foreground`; a radio card when checked `bg-selected border-ring` |
| Switch | off `bg-input`, on `bg-primary` |
| Card | `rounded-lg border border-border bg-card shadow-xs`; toned card `border-{tone}-border` |
| Badge | §6.7 |
| Tabs (`line`) | inactive `text-muted-foreground hover:text-foreground`; active `text-foreground` with the 2px `bg-foreground` indicator; list rule `border-b border-border`; `hover:bg-muted/50` becomes `hover:bg-accent` |
| SegmentedControl | Track `bg-muted border-border-subtle`. Indicator `bg-card border-border shadow-xs dark:bg-secondary-hover`. Item `text-muted-foreground`, checked `text-foreground` |
| Dialog, Sheet, AlertDialog, CommandPalette | `bg-dialog border-border shadow-modal`, scrim `bg-overlay`; palette well `bg-inset`; rows `hover:bg-accent`, highlighted `bg-accent` |
| DropdownMenu, Popover, HoverCard, Toast | `bg-popover border-border shadow-popover`; highlighted `bg-accent`; destructive item `text-danger`, highlighted `bg-danger-subtle`; shortcut `text-faint` |
| Tooltip | unchanged: `bg-foreground text-background` in light, `dark:bg-popover dark:border-border dark:text-popover-foreground` |
| Progress | track `bg-muted`; bar `bg-primary`, or `bg-{tone}` (step 11) |
| Slider | track `bg-muted`; range `bg-primary`; thumb `bg-card border-primary`; focus per §2.5 (drop `ring-ring/50`) |
| TabCount | `text-faint` |
| EmptyState | icon `text-muted-foreground`; drop zone `border-dashed border-input bg-inset` |
| ScrollArea | thumb `bg-border-strong hover:bg-input` |
| OnboardingHint | `bg-selected border-selected-border`; icon disc `bg-selected text-link`; well `bg-inset` |
| StickyActionBar | `bg-popover/95 backdrop-blur border-border shadow-popover` (allowed alpha) |

**5. Charts:**

- Every chart token is now an HSL triple. Code that reads `var(--chart-…)` as a colour wraps it: `hsl(var(--chart-status-completed))`.
- The comparison series moves from `hsl(var(--chart-2))` to `hsl(var(--chart-comparison))`. The donut's `OTHER_COLOR` moves to `hsl(var(--chart-other))`.
- `STATUS_ORDER` becomes completed, processing, pending, cancelled, failed, on_hold, refunded, draft, with «سایر» folded last.
- Axis ticks move from `hsl(var(--muted-foreground))` to `hsl(var(--faint))`. Gridlines move from `hsl(var(--border))` to `hsl(var(--border-subtle))`. Chart tooltips keep `--popover` and `--border`.
- Audience share bars stop printing labels inside the fill (`--chart-ink-on-fill` is deleted). The label and value go in the legend row.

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
- **Weights.** Use 400, 500 and 600 only. 700 is for printed documents only (invoice and packing slip), and even there use 600 for headings.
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
| Cards, table cards, inspectors, stat tiles | `shadow-xs`: a soft 1px drop in light, a top highlight in dark |
| The sidebar's active pill, the active segment of a SegmentedControl | `shadow-xs` |
| Buttons, inputs, selects, badges | none |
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
| Main | `px-6 py-5` (md and up), `px-4 py-4` (mobile), on `bg-background`. |
| Page width | Lists and workbenches are full width. Detail, settings and form pages are capped at `max-w-[72rem]` and start-aligned, not centred. The one exception is the profile page, which joins the settings layout. |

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
| Header row | `h-10` (40), `text-meta` 500 `text-muted-foreground`, `bg-inset`, bottom rule `border-border-strong` painted on each `<th>` (it survives a sticky header). Sort glyph sits right after the label (`gap-1`); the column grip sits at the cell's end. (v2.1: 32px headers with a `border-border` rule read too faint.) |
| Pinned and hover-revealed cells | Use the row's surface in every state: the row paints its opaque fill plus the hover / focus tint as a background image, and pinned cells inherit both. Their scroll fade inherits the cell's paint through a mask, never a fixed `--card` gradient. |
| Cell padding | `px-3`. The first cell in reading order gets `ps-4`, the last `pe-4`. |
| Separators | `border-b border-border-subtle` between rows, none after the last row, no zebra striping |
| Hover / selected | Hover: `bg-accent`. Selected: `bg-selected`, and `bg-selected-hover` under the pointer. **No ring or border on a selected row.** |
| Thumbnails | 28px (`size-7 rounded-md`) at cozy, 32px at comfortable |
| Sort affordance | The sort icon shows only on the sorted column and on header hover. Not on every column. |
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
3. **Empty states are not primary when the header already has one.** If the empty-state action duplicates the header action ("Add tag" twice), delete it and let the one-line empty state point at the header. An empty state may carry a primary only when nothing else on screen is primary, and the export-history empty state is the only current case.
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
9. **No disabled primary slabs.** A primary that is disabled because the form is pristine renders with the **outline** look: `disabled:border disabled:border-border-strong disabled:bg-card disabled:text-disabled disabled:opacity-100`. The v1 secondary look vanishes on the v2 canvas (an N4 fill on N3 is 1.05:1). It turns violet when there is something to commit, so the colour itself signals "you have changes".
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
  - `disabled:pointer-events-none disabled:opacity-60`;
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
- **Bulk bar.** It docks in the table card as it does today. The count chip is neutral (`bg-secondary`), not `bg-primary`.
- **Steppers.** Import and export share one `Stepper`: a 16px dot (`bg-primary` when done or current, `border-input` when upcoming), a `text-ui` label, and a 1px `bg-border` connector (`bg-primary` once done). The current step is shown by its text weight, not by a filled pill.

### 6.3 Tables and the data-grid
See §4.6. In short: 44px rows (56px for two-line tables), hairlines, actions on hover, no pills for numbers, no violet links in every row.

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

### 6.6 Empty states (panel-kit `EmptyState`, retuned)

- **Layout.** No dashed border unless it is a drop zone. `py-10`, centred, `max-w-80`.
- **Content.**
  - A 20px icon in `text-muted-foreground`, with no tinted disc.
  - An optional title in `text-body` 500.
  - One line in `text-ui text-muted-foreground`.
  - At most one action, `secondary` `sm`, following §5.1 (3).
- **Two kinds of empty.** "Nothing matches your filters" shows a `ghost` "Clear filters". Today it is filled (`data-table.tsx` `clearAction`). "Nothing here yet" shows the create action only when the header lacks it.
- **Placement.** An empty table keeps the card's full height (the `FillPage` rule) and centres this block inside it. It is never a full-height dashed box (the returns page today).
- **Drop zones** (media, import, product images) keep a dashed `border-input` border on `bg-inset`, `rounded-lg`, and a height of at most 160px (`min-h-40`) when empty. Today it is about 290px. While a file is dragged over, the zone turns `border-ring bg-selected`.

### 6.7 Badges and pills

- **Status pill (the default).**
  - `h-5 rounded-full border border-border px-2 gap-1.5 text-meta font-medium text-foreground`.
  - It has a leading 6px dot in the tone colour (`bg-success` and so on, step 11), and **no background fill**.
  - This is what `StatusBadge` renders.
- **Attention pill** (for states that need action: out of stock, payment failed, awaiting review):
  - `h-5 rounded-full px-2 text-meta font-medium bg-{tone}-subtle text-{tone}`.
  - The classes are the same in both themes, with no `dark:` duplicate. Step 11 on step 3 measures at least 5.66:1 in light and 5.99:1 in dark.
  - Use at most one per row.
- **Neutral label / chip** (guest, type, variants): `h-5 rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground` (6.99:1 light, 7.62:1 dark).
- **Count chip:** `h-4.5 min-w-4.5 rounded-sm bg-muted px-1 text-micro tabular-nums text-muted-foreground`.
- **Callout / banner:** `rounded-lg border border-{tone}-border bg-{tone}-subtle px-3 py-2.5`. Title `text-{tone}-emphasis`, body `text-foreground`, icon `text-{tone}`.
- **Consistency.** One status maps to one tone everywhere. Active is success on customers, payments and deals alike. The map lives in one `status-tone.ts` per domain.
- **Banned:**
  - filled tone badges (a solid is only for a count badge);
  - violet-outlined pills;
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
  - Detail and settings pages save from the **page header primary**, which renders disabled with the outline look until the form is dirty (§5.1 (9)). Ctrl/⌘ S also saves.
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
- **Scrim:** the `--overlay` token. Focus moves into the first field with the §2.5 input focus (no 3px glow).

### 6.10 Menus and the command palette

- **Menu popup:** `min-w-44 p-1 rounded-lg border bg-popover shadow-popover`.
  - Item: `h-7 px-2 gap-2 rounded-md text-ui`, with a 16px `text-muted-foreground` icon at inline-start, the label, and a shortcut in `text-micro text-faint` at inline-end.
  - Highlighted item: `bg-accent`. Destructive item: `text-danger`, highlighted `bg-danger-subtle`. Separator: `my-1 bg-border`.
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
2. **Icons belong to level 1 only.** Every level-1 row has one, and no sub-item does. The whole nav shows 7 icons, none repeated.
3. **A level-1 row is a link or a group.** Links: داشبورد, تحلیل و گزارش, تنظیمات. Groups: فروش, کاتالوگ, بازاریابی, فروشگاه آنلاین.
4. **A group never navigates.** It only opens and closes. It has at least 2 children, and every child is a page.
5. **Groups are the only thing that collapses, and all four behave identically** (§6.11.3).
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
| ↳ | نقد و بررسی‌ها | `reviews` | `/products/reviews` | — | pending |
| ↳ | رسانه‌ها | `media` | `/media` | — | — |
| **group** `marketing` | بازاریابی | `marketing` | — | `BadgePercent` | — |
| ↳ | کدهای تخفیف | `coupons` | `/coupons` | — | — |
| ↳ | پیشنهادهای شگفت‌انگیز | `deals` | `/marketing/deals` | — | — |
| ↳ | مجموعه‌ها | `collections` | `/marketing/collections` | — | — |
| **group** `onlineStore` | فروشگاه آنلاین | `onlineStore` | — | `Store` | — |
| ↳ | طراحی فروشگاه | `design` *(new)* | `/design` (`/banners` and `/branding` redirect here) | — | — |
| ↳ | صفحه‌ها | `pages` | `/pages` | — | — |
| footer link | تنظیمات | `settings` | `/settings/general` (`/settings`, `/tax`, `/shipping`, `/payments`, `/messages`) | `Settings` | — |

What moved, and why:

- **مشتری‌ها joins فروش** beside orders and returns, as in every commerce admin the nav study compared (Shopify, WooCommerce, Salla).
- **کدهای تخفیف moves to بازاریابی.** Discounts are promotion; Salla and WooCommerce file them there too.
- **طراحی فروشگاه leaves the settings rail and joins فروشگاه آنلاین.** The `/design` folder moves from `(store-config)` to `(authenticated)`, and its `TABS` entry is removed from `SettingsNav`. The page is about how the shop looks, not a setting.
- **تحلیل و گزارش becomes one link.** Its nine reports move into the page (§6.11.5). That is what lets every group start open and the nav still fit.

**Counts.** One `useNavCounts()` hook reuses the list pages' query keys, so the sidebar and the tabs share one cache. It uses `staleTime` 60s and `refetchOnWindowFocus`; the 15s polling stays on the orders list only.

| Item | Count shown | Source |
|---|---|---|
| سفارش‌ها | `processing`: paid and waiting for the shop | `useOrderCounts()` → `GET orders/counts` |
| مرجوعی‌ها | `requested` | `useReturnCounts()` → `GET returns/counts` |
| نقد و بررسی‌ها | `pending` | `reviews?limit=1&filter[]=status:pending`, read from `meta.total` |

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

`تحلیل و گزارش` is one sidebar link. Every `/analytics/*` page renders the nine reports as line tabs (§6.2), placed under its `PageHeader` and above the sticky toolbar. They are rendered once, from the analytics chrome.

- **Order and labels:** بررسی اجمالی, درآمد, سفارش‌ها, محصولات, دسته‌بندی‌ها, کدهای تخفیف, مالیات, موجودی انبار, مخاطبان.
- **New `Nav` keys:** `reportOrders`, `reportProducts`, `reportCategories`, `reportCoupons`, `reportTaxes` and `reportStock`, holding the short labels. The existing `analyticsOverview`, `analyticsRevenue` and `analyticsAudience` keep theirs.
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
  - every `page.tsx` under `(authenticated)` resolves to exactly one active link, except an allow-list: `/profile`, the print routes, and the `/banners` and `/branding` redirects.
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

---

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
- **What it counts.** `[data-slot="button"][data-variant="primary"]:not(:disabled)` elements that are visible (`checkVisibility()`).
- **On more than one match:**
  - `console.warn("[primary-action] N primaries on <path>", elements)`, once per path and count;
  - `document.documentElement.dataset.primaryConflict = N`.
- **Playwright smoke.** `tests/e2e/primary-actions.spec.ts` visits every route in the §8 checklist, read-only, in fa light, and asserts that `primaryConflict` is unset. It runs against a spin, alongside the existing e2e suite.

### 7.3 Type scale (follow-up, `warn`)
Extend `raayti/semantic-tokens` with a `typeScale` check, or add a sibling rule, that warns on `text-sm`, `text-base`, `text-lg`, `text-xl` and `text-2xl` and on arbitrary `text-[…px]` in `apps/admin/src`. The semantic `text-*` tokens are the vocabulary. It stays at `warn` until the sweep lands, then flips to `error`.

### 7.4 Lint: `raayti/no-token-alpha` (toolings/lint)

v2 moves every tint into a step token (§2.8), and this rule keeps it that way.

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

`apps/admin/src/styles/contrast.test.ts`, with a twin in `apps/platform`.

- **What it does.**
  1. Reads `globals.css` and resolves the light `:root` block and the dark `@variant theme-dark` block into two maps.
  2. Resolves every semantic token through `var()` to an HSL triple, compositing alpha over the stated surface.
  3. Rounds to 8-bit sRGB, as this spec does.
  4. Asserts every §2.7 pair: text at 4.5:1 or more, graphics at 3:1 or more.
  5. Asserts the plane floors: light canvas against card at 1.12 or more, default border against card at 1.33 or more, and the shell line against the sidebar at 1.3 or more.
- **Why.** A token edit that drops a pairing under AA fails CI instead of shipping.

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

- **Provide the Raayti logo as SVG:**
  - the full triangle-and-ray mark with «ر»;
  - the «ر» monogram;
  - mono light and dark versions.

  Until then the placeholder mark stays, tinted Raayti Purple. No logo is invented.
- **Settings › Returns** fails to load in the local spin. This needs an investigation that is separate from the polish work.
- **The dashboard's «در انتظار ارسال» tile** counts pending and processing orders among only the last 100 orders (`useAdminOrdersQuery(100)`). It should read `GET orders/counts`. This is a separate fix, outside v2.
