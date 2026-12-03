# `DataGrid` cell family

Preset cell renderers that wrap `#/lib/format` so view-level `columns.tsx` files stop reinventing the formatter boilerplate. Every cell normalises `null` / `undefined` to a thin em-dash (`—`) so empty cells read as "not provided" instead of vanishing into row whitespace.

## Cells

All exported from `#/components/ui/data-grid/cells` (one file per family in `cells/`), except the list cell (`DataGridCellList`, `DataGridCellTags`), imported from `#/components/ui/data-grid/cells/list` so its hover card stays out of routes that never render a list (the barrel is not tree-shaken per route). The kinds and their rules are in "Cell vocabulary" below.

| Component | Kind | Key props |
|---|---|---|
| `DataGridCellId` | 1 identifier | `value`, `locale`, `href?`, `hash?` (default `true`), `copy?: { label, value? }`, `secondary?` |
| `DataGridCellCode` / `CodeChip` | 2 code chip | `value`, `identity?` (foreground 500 when the code is the row), `href?`, `copy?` |
| `DataGridCellEntity` | 3 entity | `media?`, `name` (empty → «بی‌نام»), `secondary?`, `label?`, `href?`, `anchor?` (default `true`), `ltr?` |
| `DataGridCellImage` | 3 thumbnail | `src`, `size?: 7 \| 8 \| 10` (28 / 32 / 40px), `fit?: "contain" \| "cover"`, `icon?` |
| `DataGridCellAvatar` | 3 avatar | `name`, `image?`, `size?: 6 \| 7` (24 / 28px), one initial |
| `DataGridCellType` / `TypeCircle` | 4 type indicator | `indicator` (from a `defineTypeIndicators` map), `label`, `value?` (24px circle heads a stack), `iconOnly?`, `muted?` |
| `DataGridCellStatus` | 5 status pill | `tone`, `children`, `dot?` (default `true`; `false` is the dotless attention pill), `title?` |
| `DataGridCellMoney` | 6 amount | `value`, `locale`, `anchor?`, `unit?: "inline" \| "header"`, `signed?`, `compareAt?`, `secondary?` |
| `DataGridCellCount` | 7 count | `value`, `locale`, `emphasis?`, `unit?`, `tone?`, `blankWhenZero?` |
| `DataGridCellMeter` | 7 meter | `value`, `max` (`null` → «بدون سقف»), `locale`, `neutral?`, `note?` (Base UI `Meter`) |
| `DataGridCellDate` | 8 date | `value`, `locale`, `kind?: "timeline" \| "deadline"`, `relative?`, `withTime?`, `absoluteBelow?`, `secondary?`, `signalledElsewhere?`, `tone?`, `now?` |
| `BooleanMark` (`DataGridCellBoolean`) | 9 boolean | `value`, `onlyTrue?` |
| `DataGridCellList` | 10 list | `items: { key, label, onSelect?, href?, onOpen?, openHref? }[]`, `locale`, `title?`, `variant?: "tag" \| "code"`, `selectLabel?`, `hint?`, `empty?` |
| `DataGridCellTags` | 10 list (plain strings) | `items: string[]`, `locale`, `title?` |
| `DataGridCellRating` | 11 rating | `value`, `locale`, `max?` |
| `DataGridCellEmpty` | 12 empty | none |
| `DataGridCellText`, `DataGridCellNumber`, `DataGridCellPercent`, `DataGridCellDateTime` | plain | `value`, `locale` |

Helpers: `rationRowAccents` (restraint rule 1), `meterTone`, `deadlineTone`, `defineTypeIndicators` (throws past two toned types), `DataGridCopyButton` / `useCopyToClipboard` (the «کپی شد» toast), `ROW_REVEAL_CLASS`, `CellStack`. Coupons is the reference grid: `views/coupons/list/columns.tsx` with its map and accent resolution in `views/coupons/shared/coupon-row.ts`.

## Line count and row height

Every preset cell above is **one line**. A cell that stacks a primary line over a muted second line is **two lines**, and its column says so, which sets the height of every row in the table (spec §4.6, `tableRowLines` in `types.ts`):

| Cell kind | Lines | Column flag |
|---|---|---|
| Text, money, number, percent, date, status pill, switch, thumbnail, row actions | 1 | none |
| Name + SKU / contact / address, price + struck-through old price, start + end date, count + progress bar, method + payment pill | 2 | `meta: { lines: 2 }` (data grid) or `lines: 2` (simple `DataTable`) |

- One-line tables are 44px at cozy; a table with any visible two-line column is 56px for **every** row (36 / 48 at compact, 52 / 64 at comfortable).
- Inside a cell, `text-ui` runs on an 18px line and `text-meta` on 16px, so a stack is 34px and centres in the row. Don't add `leading-*` or top alignment to a cell; write the stack as `flex flex-col` with the second line `text-meta text-muted-foreground`.
- Numbers, money and dates are `tabular-nums`. A struck-through old price is `text-muted-foreground line-through`, never `text-faint`.
- Three lines never fit: fold the third fact into one of the two lines (as the coupon usage cell does with its 7-day count) or give it its own column.

## Cell vocabulary (grid soul, 2026-12-02)

The owner's review: every grid had become "soul-less". All cells had the same weight, every category chip was grey, there were no visual anchors, and colour sat where it said nothing (a green «فعال» on every row) instead of where it helps. This vocabulary brings the character back with a **small, fixed set of cell kinds**. Every column of every admin table (data-grid, the simple `DataTable`, panel-kit `Table`, hand-rolled lists) renders exactly **one** of these kinds, and no column invents a new look. The tokens are the Calm Neutral semantic tokens (design-system §2.4); no hex values, alpha classes, `text-primary` or `bg-primary` in a cell.

The kinds are built once in `cells/index.tsx` (and split into files when it grows). The names below are the components to export, and the existing `DataGridCell*` cells are revised to match.

### Restraint rules (apply to every row of every table)

1. **At most two coloured accents per row.** A coloured accent is anything that shows a status hue (info, success, warning or danger): a tinted pill, a toned type circle, toned text, a toned meter fill, rating stars. Product thumbnails, provider logos and avatar photos are content, not accents. Violet on a checked checkbox or switch is a control state and does not count.
   - When a row would show a third accent, the lowest-ranked one renders neutral **in that row only**. The ranking, from highest: an attention signal (danger or warning text, a warning or danger meter, an attention pill), then the status pill, then the rating, then the type indicator. The type indicator's glyph still carries its meaning when its tint drops.
2. **No decorative colour.** A hue always means a state or a meaningful category. "Yes" is not green (a read-only check is `text-foreground`), a count is never violet, a link in a cell is never violet, and a bar is never violet.
3. **Icons only where they add meaning.** An icon either names a category (the type indicator) or marks an action (copy). Never put an icon in front of a value just to decorate it, never repeat the same icon on every row of a column whose header already says it, and never use an icon to replace a word the operator needs to read.
4. **Secondary lines are always muted and small:** `text-meta text-muted-foreground`, `truncate`, never `text-faint`, never 500, never toned. The one exception is the struck-through old price, which is `line-through` in the same colour.
5. **Each row has one anchor.** Exactly one cell per row is the row's anchor: `font-medium` (500) for a name or amount, or `font-semibold` (600) for an identifier. Every other cell is 400. The anchor is the identifier or entity column. In report tables it is the key metric.
6. **One dot-pill column per table** (status). Every other state in the row (payment, stock, review pending) is a dotless attention pill, at most one per row.
7. **Normalise the empty case.** `—` means "expected but missing". When empty is the norm for a column (no constraints, no likes), the cell is blank, not a column of dashes.
8. **Numbers, money and dates are `tabular-nums`.** Latin machine strings (code, SKU, phone, email) sit in `<bdi dir="ltr">`.

### The kinds

| # | Kind | Component | Lines | Use for |
|---|---|---|---|---|
| 1 | Identifier | `DataGridCellId` | 1 (2 with a secondary line) | order, return and invoice numbers |
| 2 | Code chip | `DataGridCellCode` | 1 | coupon codes, gateway, method and class codes |
| 3 | Entity | `DataGridCellEntity` | 1 or 2 | product, customer, brand, deal, media, page: anything with a picture or a name and a fact |
| 4 | Type indicator | `DataGridCellType` | 1 (or heads a 2-line cell) | categorical types: discount type, collection type, channel, media kind, source |
| 5 | Status pill | `DataGridCellStatus` (`StatusBadge`) | 1 | the record's lifecycle status |
| 6 | Amount | `DataGridCellMoney` (v2) | 1 or 2 | prices, totals, refunds, revenue |
| 7 | Count / meter | `DataGridCellCount`, `DataGridCellMeter` | 1 / 2 | counts; used against a cap |
| 8 | Date | `DataGridCellDate` (v2, relative) | 1 or 2 | created, updated, expiry, deadline |
| 9 | Boolean / toggle | `BooleanMark`, panel-kit `Switch` | 1 | read-only flags; inline on/off |
| 10 | List | `DataGridCellList` / `DataGridCellTags` | 1 | categories, tags, brands, coupon codes, customer tags, locations, postcodes |
| 11 | Rating | `DataGridCellRating` | 1 | review score |
| 12 | Empty | the `—` every cell renders | 1 | missing values |

#### 1. Identifier: `DataGridCellId`

- `text-ui font-semibold tabular-nums text-foreground`. This is the prototype's `.cell-id` (600, high text). It is never `text-muted-foreground` (as the dashboard's order number is today) and never `text-link`.
- Formatted by `formatOrderNumber` (or the domain's formatter), so fa shows Persian digits with the `#` prefix.
- **Don't repeat the entity's name in every row.** The header says «مرجوعی», so the cell is «۱۰۰۱», not «مرجوعی ۱۰۰۱».
- When the row opens a detail page, the identifier is the link: `hover:underline`, focus outline per §2.5, no colour change.
- **Optional copy** (`copyValue`): a ghost `icon-xs` button with a 14px `Copy` icon at the inline end. It is hidden until the row is hovered or focused, with the same reveal as row actions (`opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100`). It copies the raw Latin value and confirms with the toast «کپی شد». Its `aria-label` names what it copies. The button stops propagation, so a click never opens the row.
- **Optional secondary line**, for example the order a return belongs to: `text-meta text-muted-foreground`.

#### 2. Code chip: `DataGridCellCode`

- `<bdi dir="ltr"><code className="inline-flex h-5 items-center rounded-sm bg-muted px-1.5 font-mono text-meta">`. It promotes `CodeChip` (`views/store-config/table-cells.tsx`) into `cells/`, and the store-config tables re-import it from there.
- **Ink by role.** When the code *is* the row's identity (a coupon), it is the row's anchor: `text-foreground font-medium`. When it is a secondary machine string (a gateway or method code), it is `text-muted-foreground`.
- **Latin only.** Never use it for Persian text, and never for slugs, which can be Persian. A slug is plain UI text in `<bdi dir="ltr">`, `text-meta text-muted-foreground` (§3 Monospace).
- Long codes `truncate` at `max-w-40` with a `title`.
- Optional copy works as it does for the identifier (the coupon list already has `onCopyCode`).

#### 3. Entity: `DataGridCellEntity`

The layout is a media slot followed by a text stack, `flex items-center gap-2.5 min-w-0`.

- **Media: a thumbnail** (products, deals, brands, collections, media files), through the fixed `DataGridCellImage`:
  - `rounded-md bg-inset ring-1 ring-border-subtle`. The image uses `object-contain` by default, so white-background product cut-outs and wide logos sit on a tile. Pass `fit="cover"` for photos (media library). Drop the old `rounded border bg-muted` look.
  - **Size follows the table:** 28px (`size-7`) in one-line tables, 32px (`size-8`) in two-line tables, and 40px (`size-10`) only in the item tables on detail pages (order line items). Brand logos use the same sizes.
  - **Fallback:** the same tile holding a 14px glyph in `text-faint`. Use `ImageIcon` by default, or the kind's glyph for media files.
- **Media: an avatar** (customers, reviewers, authors):
  - Panel-kit `Avatar` through `UserAvatar`, in a neutral circle (`bg-muted text-muted-foreground text-meta font-medium`, no ring, no violet tint).
  - It shows **one** initial: the first letter of the display name, which is the prototype's `avatar-sm`. It never shows two crammed Persian letters, and `accountInitials` gains a single-letter mode.
  - A photo is shown when one exists.
  - **Size:** 24px (`size-6`) in one-line tables and 28px (`size-7`) in two-line tables.
  - A person with no name gets the person glyph in the circle, «بی‌نام» as the muted primary line, and the phone as the secondary line. **The phone is never promoted to the name.**
- **Primary line:** `text-ui font-medium text-foreground truncate`. This is the row's anchor and the row's link, with `hover:underline`.
- **Inline label:** at most one neutral label after the primary line (for example «مهمان»). It is the §6.7 neutral chip.
- **Secondary line:** optional, `text-meta text-muted-foreground truncate`. Machine strings in it (SKU, phone, email) are `<bdi dir="ltr">`. A phone shows Persian digits through `#/lib/format`. Put a fact here when it would otherwise need its own low-value column (for example SKU under the product name).
- **Media is optional.** A page title over its path is an entity with no media.
- Every text part carries `title`, so it shows its full text when truncated (DATA_GRID.md).

#### 4. Type indicator: `DataGridCellType` (the "soul" circle)

- **The circle:** `inline-grid shrink-0 place-items-center rounded-full`, with no border, ring or dot.
  - **20px** (`size-5`) with a 12px glyph (`size-3`) when it sits in a one-line cell beside a label.
  - **24px** (`size-6`) with a 14px glyph (`size-3.5`) when it heads a two-line cell (for example a coupon's value over its type).
- **Tone:**
  - Neutral (the default): `bg-muted text-muted-foreground`.
  - Toned: `bg-{tone}-subtle text-{tone}`, with `tone` limited to `info` or `success`. These are the pill pairs measured at ≥ 5.5:1 in §2.7. **Never `warning` or `danger`** (they mean "act on this", not "this kind") and **never violet**.
- **Label:** shown beside the circle as `text-ui text-foreground` 400, or as the muted second line under the value when the circle heads a stack. With no visible label, the circle has an `aria-label` and a native `title` with the type name. The glyph is `aria-hidden`.
- **The map:** one frozen `Record<Type, { icon, tone }>` per domain, in a `type-indicator.ts` beside that domain's `status-tone.ts`.
  - **Colour only when the type's meaning matters to the operator** (it changes how the row's value reads), and **at most two toned types per map**; the rest are neutral. A map whose types are all neutral is the normal case.
- **At most one type-indicator column per table.** If the type is shown in the entity or value cell, there is no separate type column.

The fixed maps:

| Domain | Type | Glyph | Tone |
|---|---|---|---|
| Coupon discount | `percent` «درصدی» | `Percent` | **info** |
| | `free_shipping` «ارسال رایگان» | `Truck` | **success** |
| | `fixed_cart` «مبلغ ثابت سبد» | `Banknote` | neutral |
| | `fixed_product` «مبلغ ثابت محصول» | `Package` | neutral |
| Collection | `rule` «خودکار» | `Wand2` | **info** |
| | `manual` «دست‌چین» | `ListOrdered` | neutral |
| Message channel | `email` / `sms` / `phone` | `Mail` / `MessageSquare` / `Phone` | neutral |
| Media kind | image / video / audio / archive / document / spreadsheet | `ImageIcon` / `FileVideo` / `FileAudio` / `FileArchive` / `FileText` / `FileSpreadsheet` | neutral |
| Import / export file | csv / xlsx | `FileSpreadsheet` | neutral |
| Page | home / system page | `Store` / `FileText` | neutral (circle only on home and system pages) |
| Traffic source | search / social / referral / direct | `Search` / `Users` / `Link2` / `MousePointerClick` | neutral |

#### 5. Status pill: `DataGridCellStatus` / `StatusBadge`

- The §6.7 status pill: `h-5 rounded-full px-2 gap-1.5 text-meta font-medium bg-{tone}-subtle text-{tone}`, a 6px `bg-{tone}-dot` dot, borderless. Neutral is `bg-secondary text-muted-foreground` with a `bg-control` dot.
- The tone comes from the domain's `status-tone.ts`, and one status always maps to one tone.
- **This is the only dot pill in the table.** Payment, stock, review and delivery states are **attention pills**: the same pill without the dot (`DataGridCellStatus dot={false}`), and **at most one per row**. The payment pill always keeps its state's colour (`orderPaymentPillTone`, `views/orders/shared/order-row.ts`); an order's risk flag keeps its own icon and never greys the payment. Payment follows the prototype: paid is success, cash on delivery is neutral, failed is danger, pending is warning.
- **Quiet normal state** (`quiet`; **awaits the owner's yes**, design-system §9): when a grid's normal state is shared by nearly every row («فعال», «منتشرشده», «تأییدشده»), it renders as a 6px tone dot plus `text-ui text-muted-foreground`, with no fill. The tone stays the same, so "one status, one tone" holds, but the pill weight is kept for the states that need a look. Until the owner approves, render the full pill.

#### 6. Amount: `DataGridCellMoney` (v2)

- **Digits:** `text-ui font-medium tabular-nums text-foreground`. Format them with `formatMoney(value, locale, { withSymbol: false })`.
- **Unit:** the configured unit label («تومان») after the digits, with `ms-1 font-normal text-muted-foreground`. This is the prototype's amount.
- **Zero** renders the whole cell `font-normal text-muted-foreground`.
- **Sign tone.** A negative value (a refund line, a net loss) renders its digits `text-danger`, and the minus sign sits inside the LTR-isolated number.
  - A column where *every* value is a refund (the returns list's refund column) stays untoned, because its header already says so.
  - Positive values are never green in a cell.
- **Weight:** 500 only when the amount is the row's anchor or key figure (an order total, a deal price). Otherwise the digits are 400 and the unit is still muted.
- **Secondary line:** the struck-through old price is `text-meta text-muted-foreground line-through`, followed by the discount as `text-meta font-medium text-foreground` («۲۵٪»), with no chip and no red. Alternatively the secondary line is a fact such as «۳ قلم».
- **`unit="header"`** (report tables): the cells show bare digits, and the header carries the unit once («فروش خالص (تومان)»).

#### 7. Count and meter: `DataGridCellCount`, `DataGridCellMeter`

- **Count:** `text-ui tabular-nums`, never a pill or chip, never violet. A count above zero that is the column's point (orders per customer, products per tag) is `font-medium text-foreground`. Zero is a muted «۰» (`text-muted-foreground`), so unused rows recede.
- **Meter** (only when a cap exists: coupon usage limit, deal stock cap). It is a two-line stack:
  - **Top line:** «۱۲ از ۵۰», with the used count `font-medium text-foreground tabular-nums` and «از ۵۰» `text-muted-foreground`.
  - **Bar:** a Base UI `Meter` (`@base-ui/react/meter`: `Meter.Root` with `value`, `min` and `max`, then `Meter.Track` and `Meter.Indicator`), so it gets the `meter` role and values. The track is `h-1 w-full max-w-24 rounded-full bg-muted`.
  - **Fill:** `bg-control` (the neutral G9) below 80%, `bg-warning-dot` from 80%, `bg-danger-dot` at 100% or more. **Never `bg-primary`**: today's violet `Progress` bars on every deal row are what this replaces.
- **No cap:** the count over a muted «بدون سقف», with no bar. Never «۰ / ∞».
- A row whose meter is warning or danger counts that as its attention accent (rule 1).

#### 8. Date: `DataGridCellDate` (v2)

- **The top line is relative for recent dates and absolute otherwise.**
  - Within 7 days in either direction it is relative («امروز», «دیروز», «۳ روز پیش», «۵ روز دیگر»), through a day-granular wrapper over `formatRelativeTime`.
  - Further away it is the absolute Jalali date (`formatDate`).
  - It is `text-ui tabular-nums`, `text-muted-foreground` for timeline dates (created, updated) and `text-foreground` for deadlines (expiry, deal end).
- **Two-line variant** (`withTime`): the day on top and the time (`HH:mm`) under it as the muted secondary line («امروز» over «۱۴:۱۶»). This is the prototype's order date.
- **Hover:** the cell is a `<time dateTime={iso}>` with `title={formatDateTime(iso)}`, so the absolute date and time always sit one hover away. It uses a native title, not a `Tooltip`, because it repeats on every row.
- **Tone, for deadlines only** (`deadline`):
  - `text-warning` when the deadline is 7 days away or less.
  - `text-danger` once it has passed **and no status pill in the row already says so**. A coupon whose pill says «منقضی» shows its expiry date muted: a deadline is signalled once.
  - Created and updated dates are never toned.

#### 9. Boolean and toggle

- **Read-only:** `BooleanMark` shows a 16px `Check` in `text-foreground` (not `text-success`) for true, and a muted `—` for false, with `sr-only` yes and no. It never uses a disabled checkbox.
- **Editable:** panel-kit `Switch` (Base UI), with settle-then-persist as in AGENTS.md. Its checked violet is the allowed control colour.
- When true is the rare case worth seeing (a collection on the home page), show only true and leave false blank (rule 7).

#### 10. List: `DataGridCellList` (`DataGridCellTags` for plain strings)

Every column that holds several things (categories, tags, brands, coupon codes, customer tags, zone locations, tax postcodes) renders this one cell. Never hand-roll "first two + N".

- **Whole chips only.** The cell measures itself and its chips (one shared `ResizeObserver`, applied in a single synchronous render, so a column drag never paints a stale frame) and `fitChips` (`cells/chip-fit.ts`, pure and tested) decides how many fit on the line with the counter. A chip is drawn whole or not at all; only when not even one fits beside the counter does the first one ellipsize. Then the `+N` count chip (§6.7, digits only, `text-micro`).
- The chips are the §6.7 tag (`h-5 rounded-md bg-muted px-2 text-meta text-muted-foreground`), or with `variant="code"` the LTR mono code chip. No colour, no outline, no `title`; one line, centred in the row.
- **Hover card** (panel-kit `HoverCard`, Base UI `PreviewCard`): hovering the cell for 450ms, focusing it, or tapping it on touch opens a card with `title`, the count, an optional `hint` and **every** value, wrapped. A value acts through `onSelect` (a button: products filter the grid by the term) or `href` (a link: an order's coupon opens the coupons list searched by its code); `onOpen` / `openHref` add a small open button after it (products: the taxonomy detail sheet). The card opens only when it adds something: a hidden or ellipsized value, or an action.
- **Row click still opens the row.** A mouse press in the cell closes the card and blocks it until the pointer leaves; the click bubbles to the row. A touch tap opens the card instead.
- **Keyboard.** The cell is a tab stop when it has a card; Enter, Space or ArrowDown opens it and focuses the first value (the row's Enter never sees it). Tab moves through the values; tabbing off either end or Esc closes it and returns focus to the cell.
- Screen readers get the whole list from an `sr-only` summary («۴ مورد: …»); the drawn chips are `aria-hidden`.
- Empty is the muted `—` (`empty` overrides it, e.g. tax rates' «همه‌جا»).

#### 11. Rating: `DataGridCellRating`

- Five 12px `Star` glyphs (`size-3`, `gap-0.5`). Filled stars are `fill-warning-dot text-warning-dot`; empty stars are `fill-muted text-muted`. Half stars round to the nearest whole.
- There is no digit beside them. An `sr-only` «۴ از ۵» carries the value, and the `title` repeats it.
- The stars count as one accent (rule 1). A low score adds no extra red: the stars already read as sparse.

#### 12. Empty

- `—` in `text-muted-foreground`. Every cell returns it for `null`, `undefined` or `""`, as today.
- Blank instead, where empty is the column's norm (rule 7).
- A person or entity with no name is not "empty": it shows «بی‌نام» (kind 3).

### Composition summary

```
Identifier          #۱۲۴۰                                600, foreground
Code                [SUMMER25] ⧉                          mono chip, LTR, copy on hover
Entity              [▣] گوشی گلکسی A55                    500 · thumb 28/32 on inset tile
                        SM-A556E                          meta, muted, LTR
Type                (%) ۱۵٪                               circle 24, info tint · value 500
                        درصدی                             meta, muted
Status              (● فعال)                              tinted dot pill, one column only
Amount              ۴٬۵۴۰٬۰۰۰ تومان                       digits 500 · unit muted 400
                        ۳ قلم                             meta, muted
Meter               ۱۲ از ۵۰                              used 500 · "از ۵۰" muted
                        ▬▬▬▭▭▭                            4px, neutral → warning 80% → danger 100%
Date                ۵ روز دیگر                            deadline: warning ≤ 7 days
                        ۱۴۰۵/۰۹/۱۶                        meta, muted; full datetime on hover
```

## Per-grid plan

Each grid's columns mapped to a kind (the audit of 2026-12-02 against `f4aae1c3` and the prototype). DG = data-grid, ST = the simple `DataTable`, HR = a hand-rolled or panel-kit `Table`. The "Accents" column lists the coloured accents a row can show, at most two.

| Grid | Columns → kinds | Accents |
|---|---|---|
| **Coupons** DG `views/coupons/list/columns.tsx` | **code** → Code (anchor, copy) · **value** → Type circle 24 heading Amount or «۱۵٪» (500) over the muted type label; this **replaces the type column** · **usage** → Meter when a limit exists, else count over «بدون سقف» · **constraints** → «۲ شرط» muted with a `title` listing them, blank when there are none · **expiresAt** → Date (deadline) · **status** → Status pill · hidden columns: description → Entity secondary text, startsAt → Date, minimum → Amount, freeShipping and individualUse → Boolean | type tint, status; deadline warning outranks the type tint |
| **Orders** DG `views/orders/list/columns.tsx`, `customer-cell.tsx` | **number** → Identifier (copy) · **date** → Date with time · **status** → Status pill · **delivery** → Entity with a carrier `ProviderLogo` 20px, method over promise; **hidden by default** so payment fits at 1440 · **customer** → Entity (no avatar, as in the prototype) name over phone, «مهمان» label · **total** → Amount (anchor) over «N قلم» · **payment** → attention pill without a dot (paid success, COD neutral, failed danger, pending warning) | status, payment |
| **Products** DG `views/products/list/columns.tsx` | **thumb + name** → Entity, 32px thumb, name over **SKU** (this **removes the SKU column**) · **price** → Amount; on sale, struck old price + «٪۲۰» on the second line · **stock** → Count (500 + muted unit «موجود»); low stock → attention pill «موجودی کم» (warning); out of stock → attention pill (danger); untracked → muted «—» · **status** → Status pill (quiet «منتشرشده» once approved) · favourite → toggle (star) | stock, status |
| **Customers** DG `views/customers/list/columns.tsx` | **customer** → Entity with a one-initial avatar of 28px, name over phone («بی‌نام» when there is no name); the **phone column is hidden by default** · **orders** → Count · **totalSpent** → Amount (0 renders muted) · **lastOrder** → Date (relative) · **status** → Status pill (quiet «فعال») · tags (where shown) → Tags | status |
| **Reviews** DG `views/products/reviews/columns.tsx` | **reviewer** → Entity with a 28px avatar, name, and the verified glyph as the inline label (neutral `BadgeCheck`) · **product** → Entity with a 32px thumb, name only · **rating** → Rating · **body** → Entity with no media: title (500) over a muted excerpt · **status** → Status pill (quiet «تأییدشده»; pending is warning) · **likes** → Count pair, blank when both are 0 · **date** → Date | rating, status |
| **Pages** DG `views/pages/list/columns.tsx` | **title** → Entity with no media (the Type circle only for home and system pages), title over path in LTR · **status** → Status pill · **updated** → Date (relative) · **published** → Date | status |
| **Messages log** DG `views/messages/messages-log.tsx` | **created** → Date with time · **channel** → Type (neutral) with its label · **provider** → `ProviderLogo` + name (text) · **type** → text · **recipient** → LTR tabular text · **status** → Status pill · **attempts** → Count, `text-warning` when above 1 · **detail** → muted text | status, attempts |
| **Versions** DG `views/products/detail/sections/versions-card.columns.tsx` | **version** → Entity with a 28px variation thumb and terms joined with «·» · **SKU** → inline input (unchanged) · **price** → `MoneyInput` (unchanged) · **status** → the popover trigger renders the standard Status pill (borderless) | status |
| **Returns** ST `views/returns/returns-list.tsx` | **number** → Identifier «۱۰۰۱» over the muted order number (this **folds in the order column**) · **customer** → Entity with a 24px one-initial avatar · **items** → Count · **reason** → neutral label chip · **status** → Status pill · **refund** → Amount (untoned) · **requested** → Date with time | status |
| **Deals** ST `views/marketing/deals/deals-view.tsx` | **product** → Entity with a 32px thumb, name over SKU · **price** → Amount (500) with a struck regular price + «۲۵٪» · **window** → Date (deadline) «۲ روز مانده» or «پایان‌یافته» over the muted range · **sold/cap** → Meter (neutral fill) · **status** → Status pill · **active** → Switch · ended rows: text muted | meter, status |
| **Collections** ST `views/marketing/collections/collections-view.tsx` | **title** → Entity (a cover thumb if the API has one) title over slug in LTR · **type** → Type (rule info, manual neutral) with its label · **count** → Count · **public** → Switch · **home** → Boolean, showing only true | type tint |
| **Payments** ST `views/store-config/payments/payments-view.tsx` | **title** → Entity with a 28px `ProviderLogo`, title over description, «توسعه» neutral label · **code** → Code (muted) · **status** → Status pill (stub warning) · **refunds** → Boolean (foreground check) | status |
| **Shipping methods** ST `shipping/shipping-methods-view.tsx` | **title** → Entity with a 28px `ProviderLogo`, title over carrier; free shipping is a Type circle `Truck` (success) instead of the info pill · **delivery** → two lines: «۲ تا ۴ روز کاری» over the muted «آماده‌سازی ۱ روز · تا ساعت ۱۳:۰۰» · **code** → Code (muted) · **zones** → Count | type tint |
| **Shipping zones** ST `shipping/shipping-zones-view.tsx` | **name** → text (500) + the neutral label «پیش‌فرض» · **locations** → List (whole province chips + «+N», all in the hover card) · **methods** → up to 3 `ProviderLogo` 20px + «+N» | none |
| **Tax classes** ST `tax/tax-classes-view.tsx` | **name** → text (500) · **slug** → muted LTR text (not a chip) · **rates** → Count | none |
| **Tax rates** ST `tax/tax-rates-view.tsx` | **label** → Entity with no media, label over class · **rate** → «۹٪» at 600 (the anchor) · country and province → text · **postcodes** → muted LTR, or a muted «همه» · **priority** → Count · **compound / shipping** → Boolean | none |
| **Analytics reports** ST `analytics/components/report-table-card.tsx` (revenue, orders, products, categories, coupons, taxes, stock) | money → Amount `unit="header"` · key metric column → 500 · order number → Identifier · product status → Status pill · coupon → Code + Type (neutral glyph, no tint in reports) · product and stock → Entity with a 28px thumb · net sales in the products and categories reports → a muted share bar (Meter without a cap, `bg-control`) | status only |
| **Audience** ST `analytics/audience/audience-view.tsx` | **source** → Type (neutral) + label · **visits / orders** → Count · **share** → a percentage beside a neutral bar · **bounce / conversion** → Percent · Web Vitals: unchanged | none |
| **Tags** HR `views/products/tags/tags-list.tsx` | **name** → text (500) · **slug** → muted LTR · **count** → Count | none |
| **Brands** HR `brands/brands-list.tsx` | **logo + name** → Entity with a 28px logo tile (`object-contain`) · **slug** → muted LTR · **count** → Count | none |
| **Attributes** HR `attributes/attributes-list.tsx` | **name** → text (500) · **code** → Code (muted) · **terms** → «۸ مقدار» + Tags (the first 2 terms + «+N»), with the expander for the rest | none |
| **Attribute terms** HR `attributes/terms/terms-list.tsx` | **name** → text (500) · **slug** → muted LTR · products → Count if the API has it | none |
| **Categories tree** `categories/category-tree-row.tsx` | **thumb/icon + name** → Entity with a 28px inset tile; top-level names 500, children 400 · **slug** → muted LTR · **descendants** → count chip (unchanged) · **products** → Count | none |
| **Media list** HR `views/media/media-list.tsx` | **file** → Entity with a 32px tile (`fit="cover"`; non-images get the kind's Type glyph), title over the muted «۱۲۰۰×۸۰۰ · ۲۴۰KB» · **author** → Entity with a 24px avatar · **uploadedIn** → muted text · **date** → Date; rows snap to 56px | none |
| **Import / export history** HR `products/import/import-history.tsx`, `export/export-history.tsx` | **file** → Entity with a neutral `FileSpreadsheet` Type circle, name over size · **date** → Date with time · **status** → Status pill · **counts** → one cell «۱۲۰ جدید · ۸ به‌روز · ۲ خطا», with only the failed part `text-danger` and only when above 0 | status, failed |
| **Dashboard recent orders** HR `views/dashboard/recent-orders-card.tsx` | **number** → Identifier (foreground, 600) · **customer** → Entity with a 24px one-initial avatar · **time** → Date · **status** → Status pill · **total** → Amount | status |
| **Order line items** HR `views/orders/detail/items-card.tsx` | **item** → Entity with a 40px thumb, name over the muted «مشکی · ۲۵۶GB · SKU» · **qty** → muted «×۲» · **price** → Amount (400) · **total** → Amount (500) | none |
| **Small tables** (collection editor, zone methods, delivery slots, bulk deal sheet) | products → Entity with a 28px thumb · money → Amount · wizard previews (export `step-review`, import `step-mapping`) unchanged | — |

**Out of scope:** the invoice and packing-slip print views, and the console (`apps/platform`). The console must render unchanged: every change above lives in `apps/admin`, or in an opt-in panel-kit prop with a console fallback (§2.4.8).

## Usage

```tsx
import {
    DataGridCellDate,
    DataGridCellMoney,
    DataGridCellStatus,
    DataGridCellText,
} from "#/components/ui/data-grid/cells";

const columns: ColumnDef<Order>[] = [
    { accessorKey: "number",     cell: ({ row }) => <DataGridCellText value={row.original.number} /> },
    { accessorKey: "totalMinor", cell: ({ row }) => <DataGridCellMoney value={row.original.totalMinor} locale={locale} /> },
    { accessorKey: "createdAt",  cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} /> },
    {
        accessorKey: "status",
        cell: ({ row }) => (
            <DataGridCellStatus tone={statusToTone(row.original.status)}>
                {t(`status.${row.original.status}`)}
            </DataGridCellStatus>
        ),
    },
];
```

## The `DataGrid.Cell.*` namespace

The original prompt 04 spec calls for `<DataGrid.Cell.Money …>` — that namespace lands once the data-grid root component re-exports the cell module under a namespace. For now consumers import the flat `DataGridCell*` names; the namespace shape is purely cosmetic and the canonical import path stays at `#/components/ui/data-grid/cells`.

## Migrating existing `columns.tsx`

Each list view's `columns.tsx` swaps inline formatter calls for the matching cell:

| Before | After |
|---|---|
| `cell: ({ row }) => <span>{formatMoney(row.original.totalMinor, locale)}</span>` | `cell: ({ row }) => <DataGridCellMoney value={row.original.totalMinor} locale={locale} />` |
| `cell: ({ row }) => <span>{formatDate(row.original.createdAt, locale)}</span>` | `cell: ({ row }) => <DataGridCellDate value={row.original.createdAt} locale={locale} />` |
| `cell: ({ row }) => <StatusBadge tone="success">…</StatusBadge>` | `cell: ({ row }) => <DataGridCellStatus tone="success">…</DataGridCellStatus>` |

The bulk migration is mechanical and lands in a follow-up sweep.
