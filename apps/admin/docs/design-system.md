# Admin design system: the Raayti polish spec

This spec sets the visual language of the shop-owner admin (`apps/admin`). The platform console (`apps/platform`) uses it too wherever the two panels share `@raayti/panel-kit` primitives.

- **Scope.** It covers the look: tokens, type, density, action hierarchy and component rules.
- **Code architecture** stays in [`src/design-system/DESIGN_SYSTEM.md`](../src/design-system/DESIGN_SYSTEM.md): tiers, folders, `tv()` and data-slots. That file's §3.10 (Buttons) and §4 (token reference) are rewritten to point here as part of the foundation step (§8.0).
- **Source of the values.** Every number here is a decision, not a suggestion. They come from three places:
  - the owner's Raayti brand board;
  - a read of Linear's production stylesheet and bundles (2026-12-01);
  - a measured audit of the current admin, all 60+ routes in fa, light and dark.
- **Where values live.** Colour values exist once, in `apps/admin/src/styles/globals.css`. Platform has its own token blocks in `apps/platform/src/styles/globals.css`. Everything else reads semantic tokens.

---

## 1. Principles

1. **Calm.** Colour means something. The brand violet marks the one action you came to take, the current selection and focus. Everything else is ink, slate and cloud. No rainbow icon chips, filled status pills or saturated chart blocks.
2. **Dense, not cramped.** The admin is a tool the owner uses all day. Use 32px controls, 44px rows, 13px UI text and a 4px spacing grid. Smaller chrome makes room for data. Persian text stays readable through generous line heights, never by tracking or weight tricks.
3. **Premium through restraint.** Use hairline borders, flat surfaces, almost no shadows, one radius family and one icon size per context. Alignment is exact. Hover is instant, while fade-outs and overlays move at 150ms and 260ms.
4. **One loud thing per view.** Each view has exactly one filled primary button (§5). The top bar never has one.
5. **Raayti, not Linear.** Linear supplies the proportions. Raayti supplies the identity: violet light on deep ink in dark, violet on soft cloud in light, and Persian-first typography.

---

## 2. Tokens

All values are HSL triples, in the shape the `globals.css` palette layer already uses. The admin AGENTS.md rule stands: **HSL only, no OKLCH**. Hex values are given for reference and screenshots. Components read only the semantic layer (`bg-card`, `text-muted-foreground`, …). The `raayti/semantic-tokens` lint rule already bans raw palette utilities.

### 2.1 Brand scale (`--color-brand-*`)

The brand values are the same in both themes. Only the semantic mapping differs (§2.4).

| Step | Hex | HSL | Role |
|---|---|---|---|
| 50 | `#F6F3FF` | `255 100% 97.6%` | faint wash (light hover-on-selected) |
| 100 | `#EEE9FF` | `254 100% 95.7%` | light **selected** row / nav tint |
| 200 | `#E2D9FF` | `254 100% 92.5%` | light chart area fill, focus halo base |
| 300 | `#D7C6FF` | `258 100% 88.8%` | **Lavender**: illustration, chart fills (never text on light) |
| 400 | `#9B7BFF` | `255 100% 74.1%` | **Violet**: dark-mode accent text / links (5.96:1 on dark canvas) |
| 500 | `#7A5CFF` | `251 100% 68%` | **Raayti Purple**: logo mark, focus ring, chart series 1 |
| 600 | `#6F50F5` | `251 89% 63.7%` | **primary fill** in both themes (white text 5.07:1, AA) |
| 700 | `#5E3FE0` | `252 72% 56.3%` | light accent text / links (6.44:1 on white) |
| 800 | `#4A30B5` | `252 58% 44.9%` | pressed state, light text on lavender |

The dark-only selection tints are:

| Token | Hex | HSL | Role |
|---|---|---|---|
| `brand-100` (dark override) | `#211B3D` | `251 39% 17.3%` | dark **selected** row / nav tint (body text on it is 14.8:1) |
| `brand-200` (dark override) | `#2E2558` | `251 41% 24.5%` | dark hover-on-selected |

**Why the primary fill is not #7A5CFF.** White text on Purple #7A5CFF measures 4.37:1, which fails WCAG AA for 13px labels. #6F50F5 reads as the same purple and passes at 5.07:1. Purple stays the brand colour for the mark, focus rings and charts.

### 2.2 Neutral ramp (`--color-gray-*`)

The ramp is derived from Ink, Slate and Cloud at hue 245–250, so the greys carry a faint violet cast.

| Step | Light hex | Light HSL | Dark hex | Dark HSL |
|---|---|---|---|---|
| 50 | `#FFFFFF` | `0 0% 100%` | `#0B0A14` (**Ink**) | `246 33% 5.9%` |
| 75 | `#F5F4FA` (**Cloud**) | `250 37% 96.9%` | `#121119` | `248 19% 8.2%` |
| 100 | `#EFEEF5` | `249 26% 94.7%` | `#17161E` | `248 15% 10.2%` |
| 150 | `#E8E7EF` | `248 20% 92.2%` | `#1C1B24` | `247 14% 12.4%` |
| 200 | `#E2E1EA` | `247 18% 90%` | `#24232D` | `246 12% 15.7%` |
| 300 | `#CBCAD5` | `245 12% 81.4%` | `#33323D` | `245 10% 21.8%` |
| 400 | `#9897A6` | `244 8% 62.2%` | `#5F5E6B` | `245 6% 39.4%` |
| 500 | `#656377` | `246 9% 42.7%` | `#8E8D9A` | `245 6% 57.8%` |
| 600 | `#48465C` (**Slate**) | `245 14% 31.8%` | `#B0AFBB` | `245 8% 71%` |
| 700 | `#312F42` | `246 17% 22.2%` | `#CBCAD4` | `246 10% 81.2%` |
| 800 | `#1E1C2B` | `248 21% 13.9%` | `#E4E3EA` | `249 14% 90.4%` |
| 900 | `#12111C` | `245 24% 8.8%` | `#F4F3F8` | `252 26% 96.3%` |

### 2.3 Status hues (muted use only)

The status hues live in `--success-h`, `--warning-h`, `--danger-h` and `--info-h`. Dark keeps the validated values. Light darkens the same hues so tone text passes WCAG AA (at least 4.5:1) on white, on Cloud and on the hue's own `/10` tint. The earlier light values measured 2.3–3.8:1. White text reads on every light fill, so `--warning-foreground` is white in light.

| Hue | Light | Dark |
|---|---|---|
| success | `152 64% 28%` | `151 50% 53%` |
| warning | `35 92% 30%` | `39 77% 60%` |
| danger | `0 84% 44%` | `0 76% 69%` |
| info | `210 95% 40%` | `209 88% 66%` |

Info (210°) stays well clear of the brand (251°). What changes is how they are used (§6.7):

- as a 6px dot;
- as text in that tone;
- as a background tint at `/10` (light) or `/14` (dark).

They are never a solid fill, except the danger fill on a destructive confirm button.

### 2.4 Semantic layer

| Token (Tailwind) | Light | Dark | Notes |
|---|---|---|---|
| `--sidebar` (`bg-sidebar`) | `249 28% 95.1%` `#F0EFF6` | gray-50 Ink `#0B0A14` | darkest/greyest plane: the inverted-L frame |
| `--background` (`bg-background`) | gray-75 Cloud | gray-75 `#121119` | app canvas behind pages |
| `--card` | gray-50 `#FFFFFF` | gray-100 `#17161E` | cards, table cards, inspectors |
| `--popover` | gray-50 | gray-150 `#1C1B24` | menus, selects, popovers |
| `--dialog` | gray-50 | `247 13% 13.9%` `#201F28` | dialogs, sheets, command palette |
| `--field` | gray-50 | `0 0% 100% / 0.035` | input fill (keep the translucent dark lift) |
| `--muted` | gray-100 | gray-150 | quiet fills: skeletons, track, kbd |
| `--secondary` | gray-100 `#EFEEF5` | gray-200 `#24232D` | secondary button fill |
| `--accent` (hover) | gray-150 `#E8E7EF` | gray-200 `#24232D` | hover fill; rows use `bg-accent/60` |
| **`--selected`** (new, `bg-selected`) | brand-100 `#EEE9FF` | brand-100 dark `#211B3D` | selected row, active inspector target, checked menu item |
| `--sidebar-accent` | gray-150 | gray-150 `#1C1B24` | active nav item (neutral, not violet) |
| `--border` (hairline) | gray-200 `#E2E1EA` | `246 12% 16.5%` `#26252F` | every divider and card edge |
| `--input` (field stroke) | `246 15% 86.7%` `#D9D8E2` | `245 11% 20.2%` `#2F2E39` | inputs, outline buttons, checkboxes |
| `--sidebar-border` | gray-200 | `246 12% 13%` | |
| `--foreground` (text primary) | gray-900 `#12111C` | gray-800 `#E4E3EA` | body text, cell values |
| `--foreground-heading` | gray-900 | gray-900 `#F4F3F8` | h1, dialog titles, KPI values |
| `--muted-foreground` (text secondary) | gray-500 `#656377` (5.3:1 on Cloud) | gray-500 `#8E8D9A` (5.5:1 on card) | meta, helper, table header, inactive nav |
| **`--faint`** (new, `text-faint`, text tertiary) | gray-400 `#9897A6` | gray-400 `#5F5E6B` | placeholders, kbd hints and decorative meta only (under 4.5:1 by design) |
| disabled | `text-faint` + `opacity-60` on the control | same | never a lavender slab (§5.2) |
| `--sidebar-foreground` | gray-600 Slate | gray-600 `#B0AFBB` | dimmed nav text; the active item uses `--foreground-heading` |
| `--primary` | brand-600 `#6F50F5` | brand-600 `#6F50F5` | **fills only**: primary button, switch on, checkbox checked, progress |
| `--primary-foreground` | `0 0% 100%` | `0 0% 100%` | white on violet in both themes |
| **`--link`** (new, `text-link`) | brand-700 `#5E3FE0` | brand-400 `#9B7BFF` | accent text: links, active tab text, accent icons |
| `--ring` | brand-500 `#7A5CFF` | brand-500 `#7A5CFF` | focus ring (4.3:1 against both canvases) |
| `--sidebar-primary` | brand-500 | brand-500 | the logo-mark tile |
| `--destructive` / `--danger` | danger hue | danger hue | |
| `--chart-1` | brand-500 | brand-500 | the one brand series |
| `--chart-2` | gray-400 | gray-400 | comparison / previous period (dashed) |
| `--chart-3`…`--chart-5` | brand-300 · brand-700 · gray-300 | brand-300 · brand-200 · gray-300 | stacked series stay on the brand ramp; status and audience hex tokens keep their meaning palettes |
| `--overlay` | `246 33% 6% / 0.25` | `246 33% 3% / 0.55` | scrim (Linear: .25 / .4) |

The new tokens are `--selected`, `--faint` and `--link`. Each gets a `--color-*` entry in the `@theme inline` map.

**Rule:** `text-primary` is no longer used for text, because in dark mode #6F50F5 on the canvas is only 3.7:1. Accent text uses `text-link`, and the sweep moves the existing `text-primary` text uses over. `text-primary-foreground` is unaffected.

**Platform:** the console keeps its own brand hue (262°, "mission control") and defines the three new tokens in its own `.dark {}` block shape. Don't copy admin's `@variant theme-dark` blocks across verbatim.

### 2.5 Focus

| Element | Classes |
|---|---|
| Buttons, tabs, menu triggers, links | `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`. An outline with an offset reads on any surface, unlike a ring with a fixed offset colour. |
| Inputs, selects, textareas | `focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20` |
| Inside menus and lists | no ring; the highlighted row (`bg-accent`) is the focus |

The current 3px `ring-ring/50` glow goes away.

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

| Surface | Shadow |
|---|---|
| Cards, tables, buttons, inputs, inspectors | **none**. Drop `shadow-xs` and `shadow-sm` from Button, Input, Select and Card. Separation comes from surface steps and hairlines. |
| Popovers, menus, selects, tooltips | `shadow-popover`. Values: light `0 1px 4px -1px hsl(246 33% 6% / .09), 0 4px 16px -4px hsl(246 33% 6% / .10)`; dark keeps today's value. |
| Dialogs, sheets, command palette | `shadow-modal` (today's values) |
| Sticky action bar, toasts | `shadow-popover` |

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
| Sidebar | `w-60` (240px) on `bg-sidebar` with an inline-end `border-sidebar-border` hairline. Brand cell `h-11 px-3` holds a 24px mark tile on `bg-sidebar-primary`, the shop name in `text-ui` 600 and a chevron (shop switcher). |
| Sidebar nav | `px-2 py-3`. Groups are separated by `gap-4`. Group label: `h-6 px-2 text-meta text-muted-foreground`, weight 500. |
| Sidebar item | `h-7 px-2 gap-2 rounded-md text-ui` at weight 500 for every item, so the active item doesn't shift. Icon `size-4` with `stroke-[1.75]` in `text-muted-foreground`. |
| Sidebar item states | Hover: `bg-sidebar-accent/60`. Active: `bg-sidebar-accent text-sidebar-accent-foreground`, with the icon in `text-foreground`. No violet fill and no bold. |
| Sidebar collapsible groups | Analytics is a disclosure, collapsed by default and opened automatically when the route is inside it. Customers and Settings must be visible at 1440×900 without scrolling. **Settings moves to a pinned footer area** (`border-t`, same item style). |
| Top bar | `h-11` (44px), `bg-background`, `border-b` hairline, `px-4`, every control `sm` (28px). Inline-start: mobile menu and search trigger. Inline-end: View shop, Customize shop, separator, bell, avatar. |
| Search trigger | `h-7 w-64 rounded-md bg-muted/60 border border-transparent hover:border-input`, text `text-ui text-muted-foreground` (AA; `text-faint` was 2.9:1), and a `text-micro` kbd hint (Ctrl K). |
| View shop / Customize shop | **ghost `sm`** with a 16px icon and label; icon-only below `lg`. **Never primary.** |
| Bell | ghost `icon-sm` with a 6px `bg-primary` unread dot. The number goes in the popover header, not as a "+۹۰" badge. |
| Avatar | `size-6` |
| Main | `px-6 py-5` (md and up), `px-4 py-4` (mobile). Canvas `bg-background`, so the old `bg-muted/20` goes. |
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
| Row densities | `comfortable` 52 (`h-13`), **`cozy` 44 (`h-11`, the new default)**, `compact` 36 (`h-9`). They replace today's 64 / 56 / 44. |
| Cell clamp | 36px content box at cozy and comfortable, 28px at compact. |
| Second line in a cell | Allowed at cozy and comfortable only: `text-ui` at line-height 18, plus `text-meta` at line-height 16. Never at compact. Prefer a separate column, or drop low-value repeats such as "فروشگاه آنلاین" under the order number, or "دیروز" under a status. |
| Header row | `h-8` (32), `text-meta` 500 `text-muted-foreground`, `bg-transparent`, bottom hairline |
| Cell padding | `px-3`. The first cell in reading order gets `ps-4`, the last `pe-4`. |
| Separators | `border-b border-border/70` between rows, none after the last row, no zebra striping |
| Hover / selected | Hover: `bg-accent/60`. Selected: `bg-selected`. **No ring or border on a selected row.** |
| Thumbnails | 28px (`size-7 rounded-md`) at cozy, 32px at comfortable |
| Sort affordance | The sort icon shows only on the sorted column and on header hover. Not on every column. |
| Row actions | Hidden until row hover or focus-within (`opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100`): ghost `icon-xs` buttons plus one `…` menu. Keyboard and touch still reach them (focus-within and `pointer-coarse:opacity-100`). |
| Count cells | Plain `tabular-nums` text, **not pills** |
| Links in cells | The primary column is `text-foreground` 500 with hover underline. **Not violet in every row.** `text-link` is only for inline links in prose. |
| Pagination bar | `h-10 px-4 text-meta`, buttons `icon-xs` ghost |
| Table card | `rounded-lg border bg-card`, no shadow. Inside a `FillPage` it fills the height, as today. |

The density change touches the AGENTS.md "Rows are one fixed height" paragraph, `data-grid/types.ts`, `table-layout.ts`, `stable-height.test.tsx` and `table-layout.test.ts`. Update all of them in the same commit.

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
7. **Selected or "on" states are never primary.** Segment selections, weekday chips, the "discount type" choice, stepper current step and "New" badges use `SegmentedControl`, `Toggle` (`aria-pressed`, `bg-selected text-foreground border-input`) or a neutral badge.
8. **Inline and table actions are ghost icons** (`icon-xs`, with a tooltip).
9. **No disabled primary slabs.** A primary that is disabled because the form is pristine renders with the secondary look (`disabled:bg-secondary disabled:text-faint disabled:opacity-100`). It turns violet when there is something to commit, so the colour itself signals "you have changes".
10. **Popovers are their own small scope.** A filter popover's "Apply" may be `primary` `xs`, because it is covered by the popover rule: it doesn't count toward the page.

### 5.2 Button variants (panel-kit `buttonVariants`)

| Variant | Classes (beyond the base) | Use |
|---|---|---|
| `primary` | `bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/85 disabled:bg-secondary disabled:text-faint disabled:opacity-100` | the one main action per view, and the dialog confirm |
| `secondary` (**new default**) | `bg-secondary text-secondary-foreground hover:bg-accent data-[popup-open]:bg-accent` (subtle fill, no border, no shadow) | commits in embedded surfaces, empty-state actions, card-level actions |
| `outline` | `border border-input bg-transparent text-foreground hover:bg-accent data-[popup-open]:bg-accent` (no shadow) | standalone header and toolbar commands (Export, Import, Filters), demoted workbench create |
| `ghost` | `text-foreground hover:bg-accent data-[popup-open]:bg-accent`. Icon-only ghost buttons use `text-muted-foreground hover:text-foreground`. | top bar, row actions, icon buttons, Cancel, view options, overflow `…` |
| `destructive` | `bg-danger text-danger-foreground hover:bg-danger/90` | the confirm in a destructive dialog **only** |
| `link` | `text-link underline-offset-4 hover:underline h-auto px-0` | inline actions in prose and helper text |

- **Tones.** `tone="danger" | "warning" | "success"` keeps today's compound classes on `outline`, `ghost` and `link`. `variant="primary" tone="danger"` stays an alias of `destructive`; `ConfirmDialog` uses it.
- **Base classes:** `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium text-ui outline-none transition-colors duration-150 hover:duration-0`, plus the §2.5 focus classes, plus `disabled:pointer-events-none disabled:opacity-60`. Icons are 16px by default.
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

- **Page-level views use underline tabs, one style everywhere.** That covers products, orders, returns, coupons, the taxonomy "All / Used / Unused", tax and shipping sub-pages, and settings sub-tabs.
  - Built with `CountTabs` or panel-kit `Tabs variant="line"`.
  - Triggers are `h-9 text-ui` at weight 500. Inactive triggers are `text-muted-foreground`; the active one is `text-foreground`, with a 2px `bg-foreground` underline (not violet).
  - The count is `text-micro text-muted-foreground tabular-nums` with no parentheses (`text-faint` measured 2.8:1, under AA for a figure people read).
  - Tabs scroll horizontally when they overflow, with an edge fade. Orders' 11 tabs are grouped: the main statuses are tabs, and the rest go into a "More" menu tab.
  - The filter-chip segments on the taxonomy pages become these tabs.
- **In-toolbar mode switches** (compare period, granularity, chart or table, metric) use `SegmentedControl size="sm"`: a `h-7` track on `bg-muted`, and the active segment on `bg-card` with `text-foreground` and a 1px `border`.
  - The `variant="primary"` segment style is removed.
  - Audience's "chart / table" toggle uses this control too.
- **The toolbar is one row** under the tabs, `min-h-11`:
  - search at inline-start (`sm`, `w-60`);
  - then filter chips (`xs` outline "+ Filter", and active filters as `h-6 rounded-md border bg-muted/50 text-meta` with a × button);
  - then, at inline-end, view options and refresh (ghost `icon-sm`).
- **Bulk bar.** It docks in the table card as it does today. The count chip is neutral (`bg-secondary`), not `bg-primary`.
- **Steppers.** Import and export share one `Stepper`: a 16px dot (`bg-primary` when done or current, `border-input` when upcoming), a `text-ui` label, and a 1px connector. The current step is shown by its text weight, not by a filled pill.

### 6.3 Tables and the data-grid
See §4.6. In short: 44px rows, hairlines, actions on hover, no pills for numbers, no violet links in every row.

### 6.4 Inspector side panels (taxonomy workbench)

- **Size and surface.** Width `w-90` (360px), `rounded-lg border bg-card`. It sits beside the table with `gap-3`.
- **Header.** `h-11 px-4 border-b`, with the title in `text-body` 600, an optional `text-meta` breadcrumb on the second line, and a close ghost `icon-sm` at inline-end. The filled "New" (تازه) badge goes; use the title "New tag" instead.
- **Body.** `p-4`, `gap-4`.
  - Helper text only where the field is not obvious. Today every field has one.
  - The icon picker is a `size-8` trigger, not a large box.
- **Footer.** `border-t px-4 py-3`, with a ghost Cancel and the commit button. The commit follows the swap rule in §5.1 (4).
- **Idle state.** No dashed box, no CTA and no tutorial. It is one centred line, "Select a tag to edit, or add one from the header", in `text-ui text-muted-foreground` with a 20px muted icon. The help copy moves to a `HelperTooltip` beside the page title.

### 6.5 Cards and stat tiles

- **Card.**
  - `rounded-lg border bg-card`, with no shadow, no drag handle and no collapse chevron by default. Collapsing is opt-in for long optional sections only.
  - Header: `px-4 pt-3.5 pb-0`, title `text-body` 600, optional `text-meta` description, actions as ghost or outline `sm` at inline-end.
  - Body: `p-4`, `gap-3`.
- **No card inside a card.** Group content inside a card with a `divide-y` list, or a `rounded-md bg-muted/50 p-3` well with no border.
- **Stat tile.**
  - `p-4`, with a `text-meta text-muted-foreground` label (no uppercase) and the value in `text-kpi text-foreground-heading tabular-nums`.
  - The delta is `text-meta` in the success or danger tone, with a 12px arrow.
  - The icon is optional: 16px `text-muted-foreground` at inline-end. **No coloured icon chips.**
  - Tiles in a row have equal widths: `grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]`, never a 3+2 split.
- **Charts.**
  - One brand series (`--chart-1`), with the comparison series in `--chart-2`, dashed.
  - Area fills are the brand at 12% to 0% opacity, not dark gradients.
  - Gridlines are `border/60`. Axis labels are `text-meta text-muted-foreground`.
  - Meaning palettes (order status, device, Web Vitals) keep their validated hex tokens, but are drawn as thin bars, small donuts with at most 5 slices (group the rest into "Other"), or legend dots. Never as 48px solid blocks.

### 6.6 Empty states (panel-kit `EmptyState`, retuned)

- **Layout.** No dashed border unless it is a drop zone. `py-10`, centred, `max-w-80`.
- **Content.**
  - A 20px icon in `text-muted-foreground`, with no tinted disc.
  - An optional title in `text-body` 500.
  - One line in `text-ui text-muted-foreground`.
  - At most one action, `secondary` `sm`, following §5.1 (3).
- **Two kinds of empty.** "Nothing matches your filters" shows a `ghost` "Clear filters". Today it is filled (`data-table.tsx` `clearAction`). "Nothing here yet" shows the create action only when the header lacks it.
- **Placement.** An empty table keeps the card's full height (the `FillPage` rule) and centres this block inside it. It is never a full-height dashed box (the returns page today).
- **Drop zones** (media, import, product images) keep a dashed `border-input` border, `rounded-lg`, and a height of at most 160px (`min-h-40`) when empty. Today it is about 290px.

### 6.7 Badges and pills

- **Status pill (the default).**
  - `h-5 rounded-full border border-border px-2 gap-1.5 text-meta font-medium text-foreground`.
  - It has a leading 6px dot in the tone colour (`bg-success` and so on), and **no background fill**.
  - This is what `StatusBadge` renders.
- **Attention pill** (for states that need action: out of stock, payment failed, awaiting review):
  - `h-5 rounded-full px-2 text-meta font-medium bg-{tone}/10 text-{tone}` in light, `/14` in dark.
  - Use at most one per row.
- **Neutral label / chip** (guest, type, variants):
  - `h-5 rounded-sm bg-secondary px-1.5 text-meta text-muted-foreground`.
- **Count chip:** `h-4.5 min-w-4.5 rounded-sm bg-muted px-1 text-micro tabular-nums text-muted-foreground`.
- **Consistency.** One status maps to one tone everywhere. Active is success on customers, payments and deals alike. The map lives in one `status-tone.ts` per domain.
- **Banned:**
  - filled tone badges;
  - violet-outlined pills;
  - mono chips for Persian;
  - more than two badges next to a title.

### 6.8 Forms

- **Labels.** `text-ui` 500 `text-foreground`, with `gap-1.5` to the control. Required is marked with `*` in `text-muted-foreground`, not red.
- **Helper text.** `text-meta text-muted-foreground`, only when it adds something the label doesn't say. Validation errors use `text-meta text-danger` and replace the helper.
- **Layout.**
  - Fields stack with `gap-4` and sections with `gap-6`.
  - Short fields pair up in `lg:grid-cols-2`.
  - Each section is a card with a `text-body` 600 title.
- **Saving.**
  - Detail and settings pages save from the **page header primary**, which is disabled-as-secondary until the form is dirty (§5.1 (9)). Ctrl/⌘ S also saves.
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
  - Highlighted item: `bg-accent`. Destructive item: `text-danger`. Separator: `my-1`.
- **Icon alignment.** Icons and labels align on one inline-start column in both directions; the user menu's icons sit at the wrong edge today.
- **Command palette.** Keep the current palette, which is already close to Linear. Input `h-11 text-body`, rows `h-9`, group labels `text-meta text-muted-foreground`, selected row `bg-accent`.
- **Notifications popover.** `w-90`. Items are two lines: the title in `text-ui` and the time in `text-meta`. The unread dot is 6px `bg-primary`.

### 6.11 Sidebar nav
See §4.4. It is quiet: dimmed text, small icons, a neutral active state, Analytics collapsed and Settings in the footer. The brand mark is today's placeholder icon tinted `bg-sidebar-primary` (Raayti Purple) until the owner supplies the logo.

### 6.12 Top bar
See §4.4. It is all ghost, 44px tall, with no primary.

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

---

## 8. Rollout checklist

Ship in three branches, in order: foundation first, then the two section sweeps. Each section branch includes before/after fa screenshots (light and dark, 1440×900) of every route it touches, and leaves the §7 audit silent on each of them.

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
- No `rounded-2xl`, no card shadows, no `text-2xl`.
- Light and dark both checked in fa.
- `pnpm lint`, `pnpm typecheck` and the admin unit tests are green.

---

## 9. Decisions and owner TODOs

**Defaults chosen** (each can be reversed by changing one token or one line):

- **fa UI base is 13px**, carried by 22px line heights. The fallback is 14px for fa only (`--text-ui` under `html[lang=fa]`).
- **The primary fill is #6F50F5**, not #7A5CFF, for AA contrast. Purple stays for the mark, focus and charts.
- **Bare `<Button>` is now `secondary`.** Primaries are opt-in.
- **Default row density is 44px.** 36px stays available as `compact`.
- **Platform keeps its 262° violet.** It adopts the sizes, type and action rules.
- **Workbench primary swap** (§5.1 (4)), not a permanently demoted header button.
- **No Linear-style inset content panel** in this pass. The inverted-L comes from the sidebar's darker plane alone.

**Owner TODOs**

- **Provide the Raayti logo as SVG:**
  - the full triangle-and-ray mark with «ر»;
  - the «ر» monogram;
  - mono light and dark versions.

  Until then the placeholder mark stays, tinted Raayti Purple. No logo is invented.
- **Settings › Returns** fails to load in the local spin. This needs an investigation that is separate from the polish work.
