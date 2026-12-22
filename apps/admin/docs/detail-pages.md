# Admin detail pages: the record-page spec

This spec covers every single-record page in the shop admin (`apps/admin`): each `[id]` route, each `/new` route, and the dialogs and sheets that stand in for a record page. It sets one shared pattern and gives a plan for each page. It sits under [`design-system.md`](design-system.md): Calm Neutral, the one-primary rule and the type and size scales still apply as written. Where this spec is more specific (page width, the sticky header, card chrome on detail pages), it wins, and design-system §6.14 points here.

- **Version.** 2026-12-02. It is a synthesis of three read-only audits of the live `electro` spin (product, order, and every other page), at 1920, 1440 and 390 in fa. Screenshots are under the session scratchpad `detail-pages/audit/{product,order,others}/`.
- **Scope.** `apps/admin` only. The console (`apps/platform`) does not change. `@raayti/panel-kit` changes only when a shared primitive needs a new prop, and then the change must stay token-only.
- **Locale.** Verify in fa. Add en keys for every new string so en keeps compiling. Tech terms (SKU, GTIN/EAN, slug, URL, IP, Sandbox, TLS) stay English, wrapped in `<bdi dir="ltr">`.
- **Rules carried over.**
  - Base UI first (panel-kit and admin `ui/` wrappers).
  - No new dependencies.
  - Ordering is always drag and drop.
  - JSDoc comments only.
  - Overlays that open for a target mount through `OverlayTarget`.
- **What it retires.**
  - `components/sections/DETAIL_PAGE.md`, `DetailPageShell`, `DraggableSectionGrid` and `SectionCard` on detail pages (no drag grips, collapse chevrons or per-user card order).
  - Per-field info buttons.
  - Card-level save buttons.
  - The order page's free status select and its «عملیات سفارش» card.

---

## 1. The shared detail-page pattern

### 1.1 Three kinds of record surface

| Kind | When | Examples |
|---|---|---|
| **Record page** (`RecordPage`) | The record has its own route, more than one section, or its own activity. | product, order, coupon, customer, return, collection, content page, blog post, payment gateway, new order |
| **Record sheet** (`Sheet`, 480–640px, sticky footer) | A medium record edited from its list, with one to four short sections. | deal, shipping method, media item (720), review, taxonomy term from the product list, product quick edit (the products list's «ویرایش سریع», 560px; a bottom sheet on phones) |
| **Record dialog** (`Dialog` `md`/`lg`) | A small record with at most six fields. | tax class, tax rate, shipping zone, attribute settings |

**Every list row opens its record when clicked.** Records that open in a sheet or dialog get the same behaviour: a hover-only pencil is never the only way in. Overlay records follow design-system §6.9 (header `h-12`, body `p-4`, sticky footer with ghost Cancel and one primary).

The taxonomy workbenches (tags, brands, categories, attributes, attribute terms) are list pages with an inspector (§6.4). They are not record pages; §4 lists their fixes.

### 1.2 Layout archetypes

There are two archetypes, plus the editor frame for a writing surface. All are drawn from constants in `components/record/record-layout.ts`, which the route skeleton uses too, so nothing jumps when the data arrives.

**A: Split (main + aside).** Use it for a record that has properties to set or read beside its content: status, relations, stats or activity.

```
┌──────────────────────── max-w-[80rem] mx-auto ────────────────────────┐
│ RecordHeader (sticky)                                                 │
│ banner? (trashed / locked / risk)                                     │
│ ┌──────────── main minmax(0,1fr) ──────────┐ ┌── aside 20rem ──────┐ │
│ │ next step / stats strip                  │ │ lead card (status / │ │
│ │ card                                     │ │ summary)            │ │
│ │ card                                     │ │ card                │ │
│ │ …                                        │ │ card                │ │
│ │ activity                                 │ │  (xl:sticky top-12) │ │
│ └──────────────────────────────────────────┘ └─────────────────────┘ │
└───────────────────────────────────────────────────────────────────────┘
```

- Grid: `grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] [&>*]:min-w-0`.
  - It goes two-column at `xl` (1280px). Below that, a 320px aside would leave the main column under 420px.
  - `min-w-0` on each child stops the implicit-`auto`-track overflow (the returns bug).
- Aside: `flex flex-col gap-4 xl:sticky xl:top-12 xl:self-start`, sticky only while it fits the viewport (`data-fits`, measured by `RecordPage`; a taller aside scrolls with the page so its foot stays reachable). Sticky offsets count from `<main>`'s 20px padding, so `top-12` lands 16px under the compact header. A short aside therefore travels with the reader and never shows as a blank band beside a long main column.
- Width: `max-w-[80rem]`, **centred** (`mx-auto`). This replaces the start-aligned 72rem cap of design-system §4.4 for detail pages.
  - At 1440 the page fills the area exactly as before (1152px).
  - At 1920 the 1280px column is centred, so there is no 500px dead band on one side.
- **The aside never holds the form's main fields.** It holds status and visibility controls, the summary, relations, organisation pickers and read-mostly facts. It never takes long text, rich text or tables.

**B: Single column.** Use it for a record whose fields form one flow, with no meaningful properties or activity.

- Width: `max-w-[48rem] mx-auto`.
- Cards stack with `gap-4`, and status sits in the header badges plus the first card.
- There is no half-empty side column.

**Editor frame.** Only for a record whose main content is a long document written in place (the blog post). The page owns the whole content pane: `<main>` drops its padding and, from `xl`, its scroll (`globals.css`, "The editor frame").

```
┌───────────── the full content pane, no cap ─────────────┐
│ bar: RecordHeader (not sticky) + banner?, px-5           │
├─────────────────────────────────┬────────────────────────┤ ← one hairline
│ document pane (own scroll)      │ inspector 21rem        │
│ toolbar bar (sticky, hairline)  │ (own scroll, sections  │
│      title + body, centred      │  edge to edge, p-5)    │
└─────────────────────────────────┴────────────────────────┘
                                  ↑ one vertical hairline, bar to bottom
```

- From `xl` the panes sit side by side, the inspector at the inline end; below it they stack under the sticky bar and `<main>` scrolls.
- The bar reports a scrolled document (`data-stuck`) without changing height, so a view can swap its label for the record's name.
- Hiding the inspector (`[data-slot=record-aside]`) removes the vertical hairline with it and the document pane takes the width.
- Every frame line (the bar, the divider, the toolbar bar, the inspector's section and tab rules) is `border-sidebar-border`, the shell's own frame weight (G7, white 11% in dark): they are the editor's frame, so it matches the top bar and sidebar edges. `border-subtle` and `border-border` read washed out here (owner review 2026-12-19).
- The bar is the header alone (it renders without the sticky sentinel), so its 12px above and below stay equal; a view's stuck label stays on one line (`whitespace-nowrap`) so the bar keeps its height on a phone.

**Choosing.** Use A when the record has at least two of these: a status or visibility control, a relation to other records, performance numbers, or an activity history. Otherwise use B. Each page's archetype is fixed in §2–§4; a new page states its archetype in its view file's JSDoc.

**Mobile stacking (below `xl`).** `RecordPage` renders `lead`, `main` and `aside` as three slots.

- On `xl` and up, `lead` and `aside` share the sticky aside column (lead first).
- Below `xl`, the aside column is `display: contents`, and `lead` gets `order-first`.
- The phone order is therefore: header, banner, **lead** (status / summary / customer), main cards, the remaining aside cards, and activity last. Activity is always the last main card.

### 1.3 Header (`RecordHeader`, built on `PageHeader`)

```
[←] Title  [status] [attention?]          [… ] [outline ≤2] [primary]
    meta · meta · meta                 (dirty: "۳ تغییر ذخیره‌نشده" [انصراف])
```

- **Back.** Always present. It links to the list the record belongs to and goes through the leave guard (§1.4).
- **Title.** The record's human name: the product name, «سفارش #۱۲۴۰», the coupon code, the customer's name, «مرجوعی #۱۰۰۱».
  - Never prefix it with a verb («ویرایش …»).
  - A `/new` page reads «محصول جدید», «کد تخفیف جدید», «سفارش جدید», «مجموعهٔ جدید».
  - Latin codes go in `<bdi dir="ltr">`.
- **Badges.** At most two, passed through `badges` and never inside the `h1`.
  - One **primary status**: the record's lifecycle.
  - One **secondary** pill, only when it adds information: an attention state (ناموجود, موجودی کم, منقضی, حالت آزمایشی) or a payment state that the order status does not already imply.
  - Two pills with the same text are never allowed.
  - Type, SKU and IDs never become badges.
- **Meta line.** `subtitle`: one line of facts joined with `·`, in this order: identifier (SKU, code, phone), the key relation (customer, order, URL), the record's kind (simple / variable, channel), then «ایجاد …» or «آخرین ویرایش …» as a relative time with the absolute date in a `title`. No taglines and no help text.
- **Actions**, inline-end, in this order:
  1. The overflow `…` (ghost `icon-sm`). It holds rare and destructive actions: duplicate, copy link, copy ID, view history, trash, delete permanently, unlock. Destructive items are `text-danger` and always confirm.
  2. At most two outline `sm` actions, for frequent secondary tasks: «مشاهده در فروشگاه», «چاپ», «ویرایش مشخصات».
  3. **One primary**:
     - on form records, «ذخیره» (on `/new`, the create verb);
     - on action records (order, return), the next step for the current state (§3, §4);
     - on read records (customer), the most common next task («سفارش جدید»).
- **Sticky.** The header sticks to the top of the main scroller: `sticky z-20 bg-background`, offset by `<main>`'s own padding (`-top-4 md:-top-5`) so it sits flush with the scrollport's edge.
  - Once content scrolls under it, a sentinel `IntersectionObserver` adds `border-b border-border` and a compact mode: the meta line hides and the title becomes `text-heading`.
  - The primary and the save state therefore stay reachable on long pages and on phones without a bottom bar.
- **Phone (below `md`).** The title truncates to one line. Outline actions fold into the overflow menu; the primary stays.

### 1.4 Save model (`RecordFormScope`)

Every editable record page saves one way.

1. **One commit, from the header.** The header primary «ذخیره» submits the whole form.
   - While the form is pristine it renders unavailable with the outline look (§5.1 (9)) and says that nothing has changed yet (6).
   - When the form is dirty, the sticky header **is** the unsaved-changes bar: before the actions it shows «N تغییر ذخیره‌نشده» (`text-meta text-muted-foreground`, N in Persian digits) and a ghost «انصراف».
   - The primary turns violet. «انصراف» resets to the saved values with no confirmation.
   - There is no bottom bar, no per-card Save, and no side "Actions" card, which keeps design-system §6.8 intact.
2. **⌘S / Ctrl+S** saves from anywhere on the page, including inside inputs. When the form is pristine it does nothing and never opens the browser's save dialog.
3. **Everything a page edits is form state.** Nothing writes per keystroke or on blur.
   - The product's stock, its version prices and statuses, and generated versions are form state too (§2).
   - Save runs the needed requests in sequence with `If-Match` where the API supports it. One failed request stops the sequence and reports which part failed; the parts that succeeded are already committed, and the form re-seeds from the server.
   - **The one exception: a blog post's body and title autosave** (§4.A "Blog post"). Losing a long post is the worst failure a writing tool can have, and the autosave writes only the post's private draft (`PUT posts/:id/draft` with `base_revision`), never what shoppers see; a live post changes only through publish. The exception is exactly those two fields: debounced 1500 ms after the last change (at most 10 s while typing), flushed before publish, preview and leaving, not audited per save, and a same-content save is a no-op. Every other field on the post page (slug, SEO, taxonomy, cover, excerpt, author) is form state saved by ⌘S as above. No other page autosaves; a new exception needs the same two conditions (long free-form writing, and a private draft that publishing gates).
4. **Independent commits are explicit and never mixed into the form.**
   - An independent commit is an action that is a decision in itself: add a note, mark paid, ship, refund, approve a return, add a customer tag.
   - Each is a `secondary` button or a dialog with its own confirm.
   - Switches that are settle-then-persist by nature (a content page's «نمایش در فروشگاه», a customer's marketing opt-ins) stay settle-then-persist and sit outside the form.
   - A record's status that belongs to the form (product, coupon, collection, gateway) is a field in the lead card. **There are no header switches.**
5. **Validation.**
   - zod messages are i18n keys (`RecordPage.errors.*` plus each domain's own), never English text or raw keys.
   - `onInvalid` scrolls to the first invalid field, opens any `Disclosure` that holds it, focuses it, and toasts «N مورد نیاز به اصلاح دارد».
   - A server 422 maps its field errors onto the fields the same way. Unmapped errors show the API's localized message in the toast, never a generic «…با خطا مواجه شد» when the API gave a reason.
6. **An unavailable button says why.** Every button, not only the primary: pass `disabledReason` (`Button`, `IconButton`), never a hand-made tooltip around a disabled button. It names the first unmet condition in the form's reading order: nothing changed yet, a missing title, an invalid slug, a slug check in flight, a trashed record. `RecordSaveButton` takes it from the form scope (`useRecordForm({ disabledReason })`); an overflow row takes `description`.
7. **Leave guard (`LeaveGuard`).** While the form is dirty, all three exits ask first:
   - **In-app links.** A capture-phase click listener on `document` catches internal `<a href>` clicks: the header back arrow, the sidebar, the top bar, record links. It opens `ConfirmLeaveDialog`: «تغییرات ذخیره نشده‌اند», with a ghost «ماندن» and a destructive «رها کردن تغییرات».
   - **Browser back and forward.** While dirty, one sentinel entry is pushed onto the history stack. On `popstate` the guard re-pushes it and opens the same dialog; confirming calls `history.go(-2)`.
   - **Tab close and reload.** `beforeunload`.
   - Programmatic navigation inside the page calls `guard.confirm()` first. `window.confirm` is never used.
8. **After create**, the page stays where it is. It calls `router.replace` to `/<resource>/<id>`, toasts «… ساخته شد», and re-seeds the form from the response. There is no full reload and no second save to finish the record.
9. **Conflicts.** A 412 opens the existing conflict dialog (`views/products/detail/conflict-dialog.tsx`, moved to `components/record/`). It offers «بارگذاری نسخهٔ جدید» or «بازنویسی».

### 1.5 Cards (`RecordCard`)

- Surface: `rounded-lg border border-border bg-card`, with **no shadow** (Calm Neutral).
- Header: `px-4 pt-3.5`. The title is `text-body` 600, with an optional one-line `text-meta text-muted-foreground` description. The optional header action sits at inline-end as a ghost or link `sm` («ویرایش», «همه»). There is no divider, no grip and no chevron. The title lines up with the body's 16px inset (this fixes the `SectionCard` 22px drift).
- Body: `p-4 flex flex-col gap-4`. An optional footer is `border-t border-border-subtle px-4 py-2.5`, for a «مشاهدهٔ همه» link or the item-edit commit.
- **No card inside a card.** Group with `divide-y divide-border-subtle` rows, or a `rounded-md bg-inset p-3` well.
- **Progressive disclosure (`Disclosure`)** replaces collapsible cards.
  - It is a ghost row inside a card: chevron, label, and a muted summary of the hidden values while closed, e.g. «تنظیمات بیشتر · نظرها فعال، فروش حضوری غیرفعال».
  - It is for rarely used fields only.
  - Open state is not persisted.
- **Optional sections that start empty** render one summary line with an action. For example, «محدود به: همهٔ محصولات · تغییر» instead of a collapsed card that hides it.

### 1.6 Fields and rows

- **`Field`** (moved from `views/products/detail/form-primitives.tsx` to `components/record/field.tsx`) takes `label`, `htmlFor`, `required`, `hint`, `error` and `span`.
  - Every control has a programmatic label (`htmlFor` + `id`). The audits found 8 unlabeled inputs on `/orders/new` and 7 on general settings; a placeholder is never the label.
  - The hint is `text-meta text-muted-foreground` and the error replaces it.
- **`FieldGrid`**: `grid gap-4 md:grid-cols-2` (or `cols={3}` for dimensions and the like).
  - Names, titles, descriptions and URLs span the full row.
  - Prices, quantities, dates, codes and selects take one column. A short field never stretches across 800px.
  - An odd short field leaves its half empty only when the next field would be unrelated.
- **`SettingRow`**: the switch or checkbox sits **at the inline-start**, with the label and an optional hint beside it (`gap-3`, `max-w-[40rem]`). This replaces every `justify-between` toggle row, where the switch sat up to 780px from its label. Group several with `divide-y`.
- **`KeyValueList`**: `grid grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2.5`. Labels are `text-meta text-muted-foreground`; values are `text-ui`. An optional copy button sits after the value. It replaces `InfoRow`'s full-width split; `InfoRow` stays as a thin wrapper until no call site is left.
- **`CopyField` / `CopyButton`.** Use them for codes, URLs, callback URLs, tracking codes, phone numbers and addresses. They go through `useCopyToClipboard`, which shows the «کپی شد» toast.
- **Numbers.**
  - Every number on screen, inputs included, renders Persian digits in fa: `NumberField` with locale formatting, and `MoneyInput` with «تومان».
  - Decimals use «٫».
  - File sizes, percentages and phone numbers go through the shared formatters (`formatPhone`, a fixed `formatFileSize`).
  - Codes (SKU, coupon, tracking) stay Latin in `<bdi dir="ltr">`.
- **Slugs.** The input is `dir="auto"` in the UI font (Persian slugs must never be scrambled by `dir="ltr"`). The preview shows `<bdi dir="ltr">` and the availability hint comes from the resource's slug-check endpoint.

### 1.7 Help

- Use inline hints only where the label alone is ambiguous.
- Allow at most three `HelperTooltip`s per page, for terms that need a definition: SKU, GTIN/EAN, slug, backorders.
- Page-level "how this works" copy goes in the header `help` slot.
- There are no per-field «اطلاعات بیشتر» buttons. They doubled the Tab stops on the product page.

### 1.8 States

- **Loading.** Each route's `loading.tsx` renders `RecordPageSkeleton({ archetype, mainCards, asideCards })` from the same layout constants. The view shows the same skeleton while its query is pending: one geometry, no second in-component skeleton. Overlay routes (media) and workbenches (attribute terms) use `ListPageSkeleton`.
- **Not found.** `RecordNotFound`: an `EmptyState` saying «این … پیدا نشد», with a secondary «بازگشت به …». It is generalised from the coupon editor's branch.
- **Load error.** `RecordLoadError`: `QueryErrorState` with retry. The header still renders with back and title text so the reader keeps their bearings.
- **Banners** (`RecordBanner`, a §6.7 callout under the header):
  - trashed, with «بازیابی»;
  - locked, plain text, with «باز کردن قفل» in the overflow;
  - risk flags on orders.
  - A banner is one line; it never repeats the badge.
- **Read-only records** (locked, cancelled, refunded, archived) render read views, not disabled inputs.
- **Saving.** The primary shows `isLoading`. Success toasts «ذخیره شد»; failure toasts the API's message.

### 1.9 Activity (`ActivityFeed`)

Records with a history (order, customer, return, coupon) show one activity feed as the **last card in the main column**.

- **Items:** `{ id, at, actor: { kind: "user" | "system" | "customer", name? }, kind, title, body?, href?, tone? }`.
- **Order:** newest first, with a stable tiebreak (`at` desc, then `id` desc). Items are grouped under day headers («امروز», «دیروز», «۹ آذر»).
- **Actors** read «توسط مریم», «سیستم» or «مشتری». The time shows as `HH:mm`, with the full date in a `title`.
- **System reason codes** (`checkout.submit`, `payment.cod.no_redirect`, `payment_verified`, …) map to fa sentences through one table per domain (`lib/activity/<domain>-reasons.ts`). An unknown code renders as «رویداد سیستمی» with the code in a `title`, never raw.
- **Composer** at the top: a textarea, a `SegmentedControl` where the domain has one (order: «یادداشت داخلی | پیام به مشتری»), and a secondary «ثبت» (⌘Enter). Notes can be deleted from their own row menu, with a confirm.
- **Length:** the 10 newest show first, then «نمایش همه (N)».
- **Filter:** an optional `SegmentedControl` («همه | یادداشت‌ها | رویدادها»).

### 1.10 Stats strip (`RecordStats`)

Records with performance numbers (product, coupon, customer, collection) open the main column with one card holding 3–4 inline stats.

- Stats are separated by `divide-x divide-border-subtle` (logical). On phones they form a 2×2 grid.
- Each stat has three lines: the label (`text-meta text-muted-foreground`); the value (`text-heading` 600, `tabular-nums`); and a context line (`text-meta text-faint`, e.g. «۳۰ روز اخیر» or «فقط پرداخت‌شده‌ها»).
- A stat may be a link (to the filtered list it summarises).
- The strip is hidden on `/new`. Its skeleton has the same height.
- No icons and no chips.

### 1.11 Keyboard

| Keys | Where | Action |
|---|---|---|
| ⌘S / Ctrl+S | every form record | save |
| ⌘Enter | activity composer, note fields | submit the note |
| ? | every record page | the shortcuts dialog (`ShortcutsDialog`) |
| Esc | overlays | close (never discards a page form) |
| J / K | record sheets opened from a list (reviews, deals, media) | previous / next row |
| ⌘P, ⌘⇧P | order | invoice, packing slip |

Single-letter shortcuts never fire while focus is in a field, and they are inert when their action is not valid in the current state.

### 1.12 Copy rules

- Card titles are nouns: «قیمت و موجودی», «اقلام», «مشتری». The verbs are «ذخیره», «انصراف», «ثبت ارسال».
- Empty sections are one sentence: «هنوز یادداشتی ثبت نشده».
- Counts and units read naturally: «۳ سفارش», «۱۲٫۵ میلیون تومان».
- «نامحدود», never `∞`.
- Dates are Jalali with a relative form in the meta line.

---

## 2. Product page plan (`/products/[id]`, `/products/new`)

**Archetype A.** Files: `views/products/detail/**`. The page is rebuilt on `RecordPage` and `RecordFormScope`.

### 2.1 Header

- **Title:** the product name. **Badges:**
  - The status pill: منتشرشده (success), پیش‌نویس (neutral), خصوصی (neutral), در انتظار بررسی (warning).
  - One attention pill from `inventory`: «ناموجود» (danger) when total stock is 0 and backorders are off, otherwise «موجودی کم» (warning) when `low_stock`.
  - The «چند نسخه» chip is removed.
- **Meta:** `<bdi>SKU</bdi> · ساده | چند نسخه (۶ نسخه) | گروهی | خارجی · ایجاد ۱۲ مهر · آخرین ویرایش ۳ ساعت پیش`.
- **Overflow:** «تکثیر» (`useDuplicateProduct`, then navigate to the copy), «کپی پیوند», «کپی شناسه», separator, «انتقال به زباله‌دان» (`RemoveProductDialog`).
  - A trashed product shows the trashed banner with «بازیابی» (`useRestoreProducts`), and «حذف دائمی» in the overflow.
- **Outline:** «مشاهده در فروشگاه».
  - The link is `useShopInfo().storefrontUrl + /product/<slug>`, opened in a new tab.
  - It is disabled for non-published products, with the `disabledReason` «پس از انتشار در دسترس است».
  - The list's `row-actions.tsx:37` switches from `NEXT_PUBLIC_STOREFRONT_URL` to the same source.
- **Primary:** «ذخیره».
- **/new:** the outline is «ذخیره به‌عنوان پیش‌نویس» and the primary is «انتشار». The status field is hidden on `/new` because the two buttons set it.

### 2.2 Main column, in order of use

1. **Stats strip** (existing products only):
   - **«قیمت فعلی»:** `effective_price`. The context line says «حراج تا ۱۰ آذر», «حراج به پایان رسیده» or «بدون حراج».
   - **«موجودی»:** the total, toned danger or warning. The context line reads «۶ نسخه · ۱ کم» on variable products.
   - **«امتیاز»:** «★ ۴٫۶۵». The context line is «۲۰ نظر», and the stat links to `/products/reviews?product=<id>`.
   - **«فروش ۳۰ روز»:** units and revenue, from the new performance endpoint (§5.2).
2. **«اطلاعات پایه»:**
   - name (required);
   - «توضیح کوتاه» (an auto-growing textarea, 2 to 8 rows, no inner scroll);
   - «توضیحات» (the lazy rich-text editor);
   - a `Disclosure` «جزئیات بیشتر» holding key features (one per line) and warranty.
   - Slug moves to SEO (item 7).
3. **«تصاویر»:** featured image and gallery merged into one drag-and-drop grid (`SortableList`).
   - The first tile is the cover, tagged «تصویر شاخص». Drag a tile there to make it the cover.
   - Tiles are 96px with an `object-contain` inset. Images are added from the media picker or by upload.
   - The empty drop zone is `min-h-40` at most.
4. **Simple product: «قیمت و موجودی».**
   - `FieldGrid`: «قیمت» and «قیمت حراج».
   - The sale schedule renders as a sentence under the sale price: «از ۱ آذر تا ۱۰ آذر», «تا ۱۰ آذر», «بدون محدودیت زمانی», or «پایان یافته ۱۰ آذر» in danger with «حذف حراج». A link button «زمان‌بندی» opens the date-range popover, and the six presets live inside that popover.
   - `JalaliDateRangeInput` shows a one-sided range (start or end only).
   - A divider, then:
     - `SettingRow` «پیگیری موجودی»;
     - when it is on, `FieldGrid` with «تعداد موجود» (Persian digits), «هشدار موجودی کم از», and «پیش‌فروش» (select: خیر / با اطلاع به مشتری / بله);
     - when it is off, a «وضعیت موجودی» select.
   - `FieldGrid` with SKU and GTIN/EAN.
   - `SettingRow` «فقط یک عدد در هر سفارش».
5. **Variable product: «نسخه‌ها»** (it replaces «نحوهٔ فروش», choices, versions and the parent price).
   - **Choices summary:** one row per attribute that is used for versions: «رنگ: [مشکی] [سفید] [آبی]». Only the selected values show, as tags, in drag order.
     - The header action «ویرایش انتخاب‌ها» opens a 560px sheet. It has a search across all terms (no chip wall), checkboxes, drag order for the selected values, and inline term create.
     - Its primary «اعمال» updates form state and adds the missing combinations as **new rows marked «جدید»**. They are created on Save.
   - **Versions table** (simple `DataTable`, two-line rows):
     - columns: thumbnail 32; «نسخه» (term names «مشکی / ۱۲۸GB», with SKU on the second line); «قیمت»; «قیمت حراج»; «موجودی» (Persian digits, with a «کم» or «ناموجود» pill); «وضعیت» (a status pill);
     - inline price and stock cells are form fields: no network until Save;
     - selection gives a bulk bar: «تنظیم قیمت…» (set or ±%), «تنظیم موجودی…», «فعال / غیرفعال», «حذف»;
     - at 1440 every column fits. At 390 the table renders as stacked rows (name, price, stock).
   - **Row click** opens the version sheet (560). It holds:
     - the image (picked from the product's images);
     - price, sale price and schedule;
     - stock settings (track, quantity, threshold, backorders);
     - SKU and GTIN;
     - weight and dimensions;
     - status.
     - Its primary «اعمال» writes to form state.
   - There are no parent price fields.
   - The parent-level stock card is gone: version stock lives in the table and the sheet.
6. **«مشخصات»:** a read view, `KeyValueList` with name on one side and values on the other, in two columns at `lg`. The header action «ویرایش» swaps in today's specs editor, collapsed to one row per spec with its value visible: no «۱ مقدار» rows to expand. Empty: «مشخصاتی ثبت نشده · افزودن».
7. **«سئو و نشانی»:** a search-result snippet.
   - Title: the name.
   - Address: `shopHost/product/<slug>` in `<bdi>`.
   - Description: `short_description || description`, plain text, cut to 160 characters. This matches the storefront's `generateMetadata`. Reuse `snippetTitle` and `shopHost` from `lib/pages/page-helpers.ts`.
   - The header action «ویرایش نشانی» reveals the slug field (`dir="auto"`, `GET products/check-slug`).
8. **Type-specific cards**, rendered only for their type:
   - **digital** (virtual / downloadable): «فایل‌های دانلودی». Rows of name plus a media file, the download limit and the expiry in days. They map to `downloads`.
   - **grouped:** «محصولات این گروه». An entity combobox plus a `SortableList`, mapped to `grouped_member_ids`.
   - **external:** «پیوند خرید». The URL and the button text (`external_button_text`).
9. **«ارسال»** (hidden for virtual products): weight, then dimensions in a three-column `FieldGrid` (length × width × height), then «کلاس ارسال», which moves here from the aside.
10. **«محصولات مرتبط»:** «پیشنهاد ارتقا» (`upsell_ids`) and «پیشنهاد هنگام خرید» (`cross_sell_ids`). Each is an entity combobox with chips and drag order. They round-trip today with no UI.

### 2.3 Aside

1. **Lead card «وضعیت»:**
   - the status select (not on `/new`);
   - «نمایش در» select (فروشگاه و جست‌وجو / فقط فروشگاه / فقط جست‌وجو / پنهان);
   - `SettingRow` «محصول ویژه» (it moves out of the collapsed «پیشرفته»);
   - the published date in `KeyValueList`;
   - «نوع محصول: ساده · تغییر».
     - «تغییر» opens a dialog with radio cards for the four types and a consequence line. For variable to simple: «۶ نسخه هنگام ذخیره بایگانی می‌شوند».
     - The change applies on Save, never immediately.
2. **«سازمان‌دهی»:** categories, brand and tags.
   - The selected values show as tags, each with ×.
   - Each opens a combobox popover: categories as an indented searchable tree, brand single-select, tags creatable.
   - Inline create stays inside the popover.
   - This replaces three always-open 500px pickers.
3. **«مالیات»:** «وضعیت مالیات» and «کلاس مالیات», together in one card.
4. **«منتظران موجودی»:** rendered only when the waitlist or price-drop count is above 0. It shows two numbers and «آخرین درخواست‌ها» as a link list.
5. **«تنظیمات بیشتر»** (a `Disclosure` with a summary): «نظرها فعال», «فروش حضوری (POS)», «یادداشت خرید».

### 2.4 Save sequence

On Save, in order:

1. `PATCH /products/:id` with `If-Match`, sending changed fields only.
2. `POST /products/:id/variations/batch`: create the «جدید» rows, update the edited rows, and delete or archive versions removed by a type change.
3. `PATCH /products/:id/inventory` with every changed stock row, for the product and its versions.

On `/new`, step 1 is `POST /products`. Steps 2 and 3 then use the new id, so a new product can be priced, stocked and given versions in one pass. Generate never saves the form behind the reader's back, and a type change never archives anything before Save.

Validation keys (en + fa) are: `name_required`, `slug_required`, `slug_taken`, `sale_price_must_be_below_regular`, `price_required_to_publish`, `version_price_required`. The sale-price error renders on the sale-price field, and `onInvalid` per §1.4 applies.

On `/new` the slug fills in automatically from the name (`autoSlug`) until the reader edits it. The explainer selling-mode cards render only on `/new`, as three radio cards at the top of the main column: «یک نسخه», «چند نسخه», «سایر (گروهی، خارجی)».

### 2.5 Removed, merged, moved

| Today | Becomes |
|---|---|
| Drag grip + chevron on every card; per-user card order in localStorage | Removed. The old keys are deleted once on mount (`resetSectionGridStorage`). |
| «اطلاعات بیشتر» info button on every field | Removed; `HelperTooltip` only on SKU, GTIN/EAN, slug and backorders. |
| Stock card's own «ذخیرهٔ موجودی» | Merged into the header Save. |
| Versions price/SKU/status writing per keystroke | Form state; saved by Save (fixes P0-1). |
| Selling-mode cards on every visit | `/new` only; afterwards the «نوع محصول» row. |
| Parent regular/sale price on variable products | Removed. |
| «نسخهٔ #981» rows | Term names via `VersionTermNames`. |
| Six date-preset buttons under the picker | Inside the picker popover. |
| Featured image + gallery cards | One «تصاویر» card. |
| Categories / tags / brand trees (about 500px each) | «سازمان‌دهی» tags plus popovers. |
| Tax status in the pricing grid; tax class and shipping class in collapsed aside cards | «مالیات» aside card; shipping class in «ارسال». |
| «پیشرفته» collapsed card | «محصول ویژه» moves to the status card; the rest goes in «تنظیمات بیشتر». |
| ExternalLink icon on the digital toggle; the same Sparkles icon for featured and reviews | Distinct icons (`Download`, `Star`, `MessageSquare`) through `#/icons`. |

### 2.6 Audit traceability

| Item | Resolution |
|---|---|
| P0-1 per-keystroke variation PATCH | Versions are form state; Save batches them (§2.4). |
| P0-2 silent invalid sale | The error is shown on the field; `onInvalid` focuses it and toasts. |
| P0-3 raw keys / English zod text | i18n-keyed messages in en and fa. |
| P0-4 cannot make a new product sellable | Stock, versions and auto-slug work on `/new`; publish in one click (§2.4). |
| P0-5 hidden expired / one-sided sale | Schedule sentence plus an «پایان یافته» state; the stats strip shows the effective price. |
| P0-6 edits lost on in-app navigation | `LeaveGuard` (§1.4). |
| P0-7 four save models | One Save; type change and Generate apply on Save. |
| P1-1 order by data model | §2.2 order. |
| P1-2 no header actions | Overflow plus «مشاهده در فروشگاه»; the storefront URL bug is fixed. |
| P1-3 stock not human | Term names, Persian digits, low/out pills, header attention pill, waitlist only above 0. |
| P1-4 detail weaker than quick edit | Manage stock, backorders and threshold on product and version. |
| P1-5 misleading parent price, clipped grid, two «وضعیت» buttons | Parent price removed; sale-price column; one status filter; version sheet. |
| P1-6 chip wall, 25 collapsed spec rows | Selected-only choices plus a search sheet; specs as a read view. |
| P1-7 no performance info | Stats strip plus `GET products/:id/performance`. |
| P1-8 no SEO surface, scrambled Persian slug | Snippet plus a `dir="auto"` slug. **Deferred:** meta title / description overrides. They need a migration and a storefront `generateMetadata` change, so they get their own API task. The seed's `attributes.dev_demo_shop.seo` stays hidden: it is demo data, not a feature. |
| P1-9 dead ends (downloads, grouped, external, upsells) | Type-specific cards plus «محصولات مرتبط». |
| P1-10 card chrome against the checklist | `RecordCard`; drop zone at most 160px. |
| Task 7: preview a draft on the storefront | **Deferred.** The storefront has editor preview for pages only. Product preview tokens are a storefront feature of their own. Until then «مشاهده در فروشگاه» is disabled for non-published products, with a reason. |
| P2 polish items | All addressed in §2.2–§2.5. |

---

## 3. Order page plan (`/orders/[id]`, invoice, packing slip)

**Archetype A.** Files: `views/orders/detail/**`. It reuses `views/orders/list/preview/sections.tsx` (`ShippingSection`, `ShipForm`, `NoteForm`, the shipping gate in `PreviewFooter`), `mark-paid-button.tsx`, `risk-flag-chip.tsx`, `ProviderLogo` and `CustomerDisplayName`. The page reads as an order to act on, not an edit form.

### 3.1 State machine and valid actions (from the API)

The transitions are `ORDER_TRANSITIONS` (`apps/api/app/enums/order_status.ts`):

- draft → pending or cancelled;
- pending → on_hold, processing, failed or cancelled;
- on_hold → processing, cancelled or failed;
- processing → completed, cancelled or refunded;
- completed → refunded;
- failed → pending.

cancelled and refunded are final. →processing stamps `date_paid_at`. →cancelled and →failed release stock. →completed grants downloads.

The admin derives what it offers from one pure function, `orderActions(order)` (`views/orders/shared/order-actions.ts`), which is unit-tested against this table. Payment is offline for `cod` and `bank_transfer` and online otherwise.

| State | Next step (callout sentence) | Header primary | Other actions (callout secondary / overflow) |
|---|---|---|---|
| draft | «پیش‌نویس؛ هنوز برای مشتری ثبت نشده» | «ثبت سفارش» (→pending) | edit items; overflow «لغو پیش‌نویس» (confirm) |
| pending, online | «در انتظار پرداخت مشتری» | none | overflow: «لغو سفارش» (confirm and reason), «نگه‌داشتن سفارش» (→on_hold) |
| pending/on_hold, COD, not shipped | «بسته را ارسال کنید؛ ۴٬۵۴۰٬۰۰۰ تومان هنگام تحویل دریافت شود» | «ثبت ارسال» | secondary «تأیید دریافت وجه»; edit items; overflow «لغو سفارش» |
| on_hold, COD, shipped | «ارسال شد؛ منتظر دریافت ۴٬۵۴۰٬۰۰۰ تومان هنگام تحویل» | «تأیید دریافت وجه» (→ completed, §3.6) | «ویرایش کد رهگیری» |
| pending/on_hold, bank transfer | «واریز ۴٬۵۴۰٬۰۰۰ تومان را در صورت‌حساب بانک بررسی کنید» | «تأیید واریز» (mark-paid with reference) | edit items; overflow «لغو سفارش» |
| processing, not shipped | «پرداخت شد؛ آمادهٔ ارسال» | «ثبت ارسال» (→completed) | overflow: «بازگشت وجه…», «لغو و بازگشت وجه…» |
| completed | «ارسال‌شده با تیپاکس · کد رهگیری …» | none | «ویرایش کد رهگیری»; overflow «بازگشت وجه…» |
| failed | «پرداخت ناموفق بود» | none | secondary «بازگرداندن به در انتظار پرداخت» (→pending) |
| cancelled / refunded | «لغو شد توسط مریم · ۹ آذر · دلیل: …» | none | read-only |

**Rules behind the table:**

- **The free status select is removed** from the header. The only status changes are the named actions above, each with its own confirm.
- **→processing for an unpaid order** happens only through mark-paid.
- **→refunded** happens only through a refund.
- **Cancel on a paid order** is «لغو و بازگشت وجه…». It opens the refund dialog with every line selected and restock on; the full refund moves the order to refunded.
- **Pure cancel** is for unpaid orders only. Its confirm takes a reason and says «موجودی آزاد می‌شود».
- **Refund** is offered only when money was received and the refundable amount is above 0. It is never offered on unpaid COD or on fully refunded orders.
- **Mark paid** requires status pending or on_hold *and* an offline method. Drafts never show it (the P1-10 fix).
- **Item editing** requires status draft, pending or on_hold, and the order not locked. Paid orders show the hint «برای تغییر سفارش پرداخت‌شده از بازگشت وجه استفاده کنید» in place of the edit action.

### 3.2 Header

- **Title:** «سفارش #۱۲۴۰», even when the order is locked.
- **Badges:**
  - The order status pill. on_hold is relabelled «در انتظار تأیید», so it no longer reads like pending's «در انتظار پرداخت».
  - The payment pill only when it adds information: awaiting_collection («پرداخت در محل»), awaiting_transfer («در انتظار واریز»), partially_refunded, failed. Paid is implied by processing and completed; refunded is implied by refunded. Two identical pills never render.
- **Meta:** «۹ آذر ۱۴۰۵، ۱۴:۱۶ · فروشگاه آنلاین · پرداخت در محل · ارسال با تیپاکس · ۳ کالا».
- **Risk flags** (high_value, shipping_mismatch, failed_payment) render as a warning `RecordBanner` under the header: «بررسی شود: مبلغ بالا · مغایرت آدرس».
- **Overflow:**
  - «ارسال دوبارهٔ تأییدیهٔ سفارش»;
  - the state's other actions (§3.1);
  - «کپی شمارهٔ سفارش»;
  - «میان‌برهای صفحه کلید»;
  - separator, then «انتقال به زباله‌دان» (confirm);
  - when locked, «باز کردن قفل» (typed word, as today).
- **Outline:** «چاپ», a menu with «فاکتور» (⌘P) and «برگهٔ بسته‌بندی» (⌘⇧P).
- **Primary:** the next step from §3.1. While items are in edit mode, the primary swaps to «ذخیرهٔ اقلام» and the next step steps back (the workbench swap rule, §5.1 (4)).

### 3.3 Main column

1. **Next step** (`NextStepCallout`): a §6.7 callout in the state's tone, with the sentence from §3.1, the amount in bold, and at most one secondary button. It never repeats the header primary.
2. **Customer note.** It is rendered only when `customer_note` is present: a quote callout titled «یادداشت مشتری», with the text at `text-body` and «هنگام ثبت سفارش» in muted text. The admin `AdminOrder` mapper maps `customer_note` (P0-1).
3. **«اقلام»: a read view with the totals under it** (in the same card).
   - **Rows** (`divide-y`):
     - a 40px thumbnail;
     - the product name on up to two lines (no truncation), linking to the product;
     - variant values («مشکی / ۱۲۸GB») from `variant_label` (§5.2);
     - SKU in `<bdi>`;
     - «۲ × ۱٬۰۴۰٬۶۰۰»;
     - the line total at inline-end;
     - refunded quantity as a muted «۱ بازگشت‌داده‌شده».
   - **Receipt totals** (`KeyValueList`, numbers aligned at inline-end):
     - «جمع اقلام»;
     - «ارسال (تیپاکس)»;
     - «تخفیف» with the coupon codes as tags;
     - each fee by its title;
     - «مالیات» only when above 0;
     - «مجموع» in 600.
     - Then a divider: «پرداخت‌شده · ۹ آذر», «بازگشت‌داده‌شده», «خالص دریافتی». For unpaid offline orders, one due line replaces these: «قابل دریافت هنگام تحویل» or «در انتظار واریز» (P0-7).
   - **Edit mode** (header action «ویرایش اقلام», allowed states only):
     - quantity steppers, price inputs and remove buttons;
     - «افزودن محصول» through a picker that supports variations;
     - «افزودن هزینه»;
     - «روش ارسال» (a select of the zone's methods, no raw code);
     - «کد تخفیف».
     - Existing shipping, fee and coupon rows are removable.
     - The card footer shows «مجموع جدید: X (+Y)».
     - The header primary commits («ذخیرهٔ اقلام»); a ghost «انصراف» sits in the footer.
     - «بازنشانی محاسبات» is removed.
4. **«ارسال».**
   - **Before shipment:** the method with its `ProviderLogo`, the delivery slot, and «هنوز ارسال نشده».
   - **After shipment:** the carrier logo and name, the tracking code with copy, «پیگیری مرسوله» (tracking URL), «ارسال‌شده در …», and the ghost «ویرایش کد رهگیری».
   - **Ship dialog** (`ShipOrderDialog`, `md`), opened from the header primary:
     - «شرکت حمل» (a select with `ProviderLogo`, from `GET shipping-carriers`, defaulting to the order's method carrier);
     - «کد رهگیری»;
     - `SettingRow` «اطلاع‌رسانی به مشتری (پیامک / ایمیل)», on by default;
     - no item checklist (it saved nothing and read as choosing what to ship; the packing slip PDF is the checklist) and no tracking link field;
     - the primary «ثبت ارسال».
   - The always-open inputs of today are removed.
5. **«پرداخت».**
   - The method with its `ProviderLogo` and the payment status.
   - Attempts: the PSP reference, the card mask and the time. For offline attempts, `verified_at` is labelled «ثبت در تسویه», never «زمان پرداخت».
   - The mark-paid reference and its date.
   - Refunds list: amount, lines, reason, who, and the PSP result («بازگشت از طریق زرین‌پال انجام شد» / «ناموفق: …» / «دستی؛ وجه را به مشتری بازگردانید»).
   - A secondary «بازگشت وجه» when the order is refundable.
   - **Refund dialog** (`RefundDialog`, `lg`):
     - per-line quantity pickers capped at the remaining quantity;
     - an optional extra amount;
     - a running total capped at «قابل بازگشت: X»;
     - `SettingRow` «بازگشت به موجودی» (on when lines are picked);
     - a reason;
     - the destination sentence («به کارت ****1234 از طریق زرین‌پال», or «دستی؛ نقدی یا کارت به کارت»);
     - the primary «بازگشت X تومان» (destructive tone).
     - It always sends an explicit amount and lines. Every amount is in تومان.
6. **«فعالیت»** (`ActivityFeed`). It merges:
   - status history (with the actor and the from-status);
   - notes;
   - message deliveries («پیامک تأیید سفارش ارسال شد»);
   - refunds;
   - shipments;
   - linked returns (with a link).

   The composer's segments are «یادداشت داخلی | پیام به مشتری (پیامک / ایمیل)». A failed note toasts «ثبت یادداشت انجام نشد». Notes can be deleted.

### 3.4 Aside

1. **Lead card «مشتری».**
   - The name (a link to the customer) and the «مهمان» chip for guests.
   - The phone: formatted, `tel:` link, copy and «پیامک».
   - The email: `mailto:` and copy.
   - «۳ سفارش · ۱۲٫۵ میلیون تومان · مشتری از مهر ۱۴۰۴», then «سفارش‌های دیگر» → `/orders?customer=<id>`.
   - It replaces the customer-history card and its «به‌روزرسانی» button.
2. **«آدرس ارسال».**
   - The address is printed once, with copy and «نمایش روی نقشه» (when it has coordinates).
   - The edit pencil is a visible ghost icon in editable states.
   - Below it: «آدرس صورت‌حساب: مشابه آدرس ارسال», or the billing address printed in full when it differs.
3. **«جزئیات سفارش»** (`KeyValueList`): کانال, تاریخ ثبت, تاریخ پرداخت, تاریخ تکمیل, IP (`<bdi>`), مرورگر, ارجاع‌دهنده. «مبدا سفارش» is renamed and folded in.
4. **«فیلدهای سفارشی»:** a `Disclosure` with a count summary. When there are none it is a single «افزودن فیلد» link row.

### 3.5 Removed or merged

- The «عملیات سفارش» card (select «انتخاب عمل…» plus «اجرا»): deleted; its actions live in the header and overflow.
- The header status select: deleted (§3.1).
- `DraggableSectionGrid` on the order: deleted.
- The locked amber strip with disabled inputs: replaced by read views plus a one-line banner.
- Keyboard: «a», «r», «s» and «n» are removed. «?», ⌘P and ⌘⇧P stay.
- Copy:
  - «ویرایش سفارش» becomes «سفارش»;
  - «زمان‌بندی» (timeline) becomes «فعالیت»;
  - «یادداشت مشتری» (the admin's customer-visible note) becomes «پیام به مشتری»;
  - «افزودن آیتم محصول» becomes «افزودن محصول»;
  - «ارسال مجدد ایمیل تأیید» becomes «ارسال دوبارهٔ تأییدیهٔ سفارش»;
  - «مبلغ بازگشت (ریال)» becomes «مبلغ بازگشت (تومان)».
- The refund service's English internal note («Refund #… IRR») is no longer written; the refund appears in the feed from its own record.

### 3.6 API decisions the order page depends on

1. **COD ships before it is paid.**
   - `POST orders/:id/mark-shipped` on an on_hold COD order records the shipment and emits `order:shipped` (so the customer is notified), with no status change.
   - `POST orders/:id/mark-paid` on an order that already has a shipment moves it pending/on_hold → processing → completed in one transaction (`set_paid_at`, then `completed_at`, grant downloads), with one history row per step.
   - Online orders are unchanged.
2. **Transition guards** in `transitionStatus`:
   - →processing is refused unless payment was received (`E_ORDER_USE_MARK_PAID`);
   - →refunded is refused without a refund record (`E_ORDER_USE_REFUND`);
   - →cancelled on a paid order is refused (`E_ORDER_REFUND_FIRST`).
3. **Item-edit guard.** Line-item, fee, shipping-line and coupon writes are refused outside draft, pending and on_hold (`E_ORDER_NOT_EDITABLE`). Each successful edit writes an `order.items_edited` history row with a short diff summary.
4. **`mark-paid` takes optional `reference` and `paid_at`.** They are stored on the payment attempt and the audit row and shown in «پرداخت».
5. **Actors and codes.** The history and notes payloads add `actor: { kind, id, name }`. System reasons stay stable codes; the admin maps them (§1.9).
6. **Variant values.** Checkout and admin order create write `attributes_snapshot` (the term names). The order transformer adds `variant_label`, resolved from the snapshot, or for old orders from `variation_id`.
7. **Customer stats** (`orders/:id/customer-stats`): count every non-draft, non-cancelled order, and return `orders_count`, `paid_total_minor` and `first_order_at`.
8. **Drafts.** `resolveOrderPaymentStatus` reports `awaiting_payment` for drafts, never `awaiting_collection` or `awaiting_transfer`.

### 3.7 Invoice and packing slip

- **Invoice:** add the payment method and status, the line «پرداخت در محل؛ مبلغ هنگام تحویل دریافت می‌شود» for unpaid COD, and the shipping method.
- **Packing slip:** add the shipping method, the delivery slot, the customer note, variant values per line, and the order number as a Code 128 barcode, drawn as inline SVG by a small encoder in the API (`app/services/orders/documents/barcode.ts`). No dependency.
- Both are PDFs from the API, in Persian digits throughout, opened in the `orders.pdf` export sheet: preview, layouts, download, print ([`docs/invoices.md`](../../../docs/invoices.md) §8.8). There are no print pages.

### 3.8 Mobile (390)

- Order of content: header (sticky with the primary), banner, lead customer card, next step, customer note, items and totals, shipping, payment, the remaining aside cards, activity.
- Item rows are read views.
- The phone and address are one tap from the top.

---

## 4. Every other detail page

The work splits into two halves of roughly equal effort. Each half runs in its own worktree after the foundation (§5.1) lands. Product (§2) and order (§3) are tracks of their own.

### 4.A Half A: catalog and marketing

**Routes:**

- `/coupons/[id]`, `/coupons/new`
- `/marketing/collections/[id]` (and `new`)
- `/marketing/deals` (deal sheet)
- `/products/attributes/[id]` (the terms workbench and the attribute settings dialog)
- `/products/attributes`, `/products/tags`, `/products/brands`, `/products/categories` (the inspectors), and the taxonomy detail sheet opened from the product list (`?sheets=`)
- `/products/reviews` (review sheet)
- `/media/[id]` (media sheet)
- `/pages/[id]`, `/pages/new`

#### Coupon (`/coupons/[id]`, `/coupons/new`): archetype A

**P0.**

- Expiry is stored as the **end of that day in Asia/Tehran**, and start as the start of its day in Tehran.
- An unchanged date is not sent: the PATCH carries changed fields only.
- The shown date is derived in the Tehran zone.
- The pure helpers `couponDateToIso` and `isoToCouponDate` live in `views/coupons/detail/coupon-dates.ts`, unit-tested for the 20:30 UTC edge and for round-tripping `…T14:47:48Z` unchanged.

**Header.**

- Title: the code (`<bdi>`, weight 500). New: «کد تخفیف جدید».
- Badges: status (فعال, غیرفعال, زمان‌بندی‌شده, منقضی), plus the attention pill «رو به اتمام» when at most 10% of uses are left.
- Meta: «۲۰٪ تخفیف کل سبد · ۴۷ استفاده · ایجاد ۱۲ مهر».
- Overflow: «تکثیر» (duplicate dialog), «آزمایش کد» (quick-test sheet), «تمدید انقضا» (expiry sheet), «کپی کد», «حذف» (confirm).
- Primary: «ذخیره» (new: «ساخت کد تخفیف»).
- The header switch is removed.

**Lead «خلاصه».**

- The code with copy (plus «تولید کد» on new). The code check is inline.
- A **summary sentence**, live from the form, built by `couponSummary(values, t)`. Example: «۲۰٪ تخفیف روی کل سبد، بدون حداقل خرید، تا ۹ آذر ۱۴۰۷، حداکثر ۱۰۰ بار».
- The status select (فعال / غیرفعال).
- `KeyValueList`: «زمان باقی‌مانده», «استفاده: ۴۷ از ۱۰۰» (or «نامحدود»), «ایجاد».

**Main.**

1. **Stats strip:** «دفعات استفاده», «مجموع تخفیف داده‌شده», «فروش سفارش‌ها», «آخرین استفاده».
2. **«تخفیف»:**
   - the type as a full-width `SegmentedControl` (درصدی / مبلغ ثابت / ارسال رایگان) whose three equal segments fit at 390;
   - the value (a percent `NumberField` in Persian digits, or `MoneyInput`), paired in `FieldGrid` with «حداکثر مبلغ تخفیف».
3. **«شرایط استفاده»:**
   - «حداقل / حداکثر خرید» (`FieldGrid`).
   - One summary row for each of: «محصولات», «دسته‌بندی‌ها», «برندها», «ایمیل‌های مجاز». Each row reads «همه · تغییر» or «۳ محصول · تغییر», and «تغییر» opens the existing picker in place as a `Disclosure`.
   - `SettingRow` «روی کالاهای حراجی اعمال نشود» and `SettingRow` «با کدهای دیگر ترکیب نشود».
4. **«محدودیت استفاده»:** «کل دفعات» and «برای هر مشتری». An empty field means «نامحدود», shown as the placeholder.
5. **«زمان‌بندی»:** «شروع» and «پایان» date fields. The end field's hint reads «تا پایان همان روز معتبر است».
6. **«توضیح داخلی».**
7. **«استفاده‌ها»:** the 10 most recent redemptions (order number link, customer, discount, date), then «همه» → `/orders?coupon=<code>`. The coupon's change history moves into this card's `ActivityFeed` tab.

**Other fixes.** «کپی کد» confirms with a toast. The in-component skeleton is removed (§1.8). `/coupons/new` uses the same layout with the lead summary live; it never falls back to a full-width single column.

#### Collection (`/marketing/collections/[id]`): archetype A

- **Header.**
  - Title: the collection name. New: «مجموعهٔ جدید».
  - Badge: «نمایش در فروشگاه» or «پنهان».
  - Meta: `<bdi>/collections/slug</bdi> · ۲۴ کالا · آخرین ویرایش …`. This replaces the generic tagline.
  - Overflow: «مشاهده در فروشگاه», «کپی پیوند», «حذف» (confirm).
  - Primary: «ذخیره».
- **Main.**
  1. «اطلاعات پایه» (titled): name fa/en, slug, description.
  2. «کالاها»:
     - The type is a `SegmentedControl` (دستی / بر اساس قانون).
     - Manual: a `SortableList` of products with an add picker.
     - Rules: one rule per row, with each `SettingRow` switch beside its label.
  3. «پیش‌نمایش»: up to 12 product tiles on a `bg-inset` well (no bordered cards inside the card), with «۲۴ کالا» linking to the storefront.
- **Aside.**
  - Lead «نمایش»: the visibility select (form state).
  - «تصویر»: a drop zone of at most 160px, with ghost overlay buttons.
  - «جزئیات» (`KeyValueList`).
- The disabled Save explains itself (§1.4 (6)). ⌘S and the leave guard come from the foundation.

#### Deal (`/marketing/deals`): record sheet (560)

- Row click opens the sheet (today only the hover pencil does).
- Sheet header: the product name and a status pill, including «پایان‌یافته».
- An ended deal shows the callout «این پیشنهاد ۳ روز پیش تمام شده» with «تمدید» (it focuses the end date).
- Body: the product, the discount (`SegmentedControl` plus value), the schedule, and the stock cap with a 4px progress bar.
- Footer: ghost «انصراف» and the primary «ذخیره».
- J/K moves between rows.
- In the list, ended deals show the «پایان‌یافته» pill in place of an «on» switch.

#### Attribute terms (`/products/attributes/[id]`): workbench

- `FillPage` (the 102-term page currently grows to 4.6k px). `loading.tsx` renders `ListPageSkeleton`.
- **Header:**
  - Title: the attribute name.
  - Meta: «کد: `<bdi>color</bdi>` · ۱۰۲ مقدار · نوع: رنگ».
  - Overflow: «تنظیمات ویژگی» opens a dialog (`md`) with the name, code, type and «ترتیب مقادیر» (سفارشی / الفبایی). In custom order the terms are dragged in the list.
  - Primary: «افزودن مقدار» (it swaps with the inspector commit per §5.1 (4)).
- **Colour attributes** show a 16px `rounded-sm` swatch in each row and a colour field in the term inspector.
- The header-row drag grip is removed.

#### Tags, brands, categories, attributes (inspectors, §6.4)

- The brands row click opens the inspector (a bug today).
- Inspectors follow §6.4: one-line idle state, the footer commit, the primary swap.
- Hints only where needed; slugs in `<bdi>`.
- The taxonomy detail sheet (`views/products/_taxonomy-shared/taxonomy-detail-sheet.tsx`) adopts §6.9 sheet anatomy with a sticky footer.

#### Review (`/products/reviews`): record sheet (keep it as the reference)

- The header carries the product thumbnail and name as a link, «★ ۴», and the status pill.
- The footer primary depends on status: pending gives «تأیید», approved gives «پاسخ».
- Everything else stays; this sheet is the pattern the other sheets copy.

#### Media item (`/media/[id]`): wide record sheet (720) over the media list

A sheet, not a record page: the owner browses the library and opens item after item, so the grid stays beside it and prev / next never leaves the list. It is 45rem wide (wider than the 480–640 record sheets) because the preview is the point of the record.

- The route keeps deep links: `/media/[id]` renders the list with the sheet open. `loading.tsx` renders `ListPageSkeleton`.
- **Header:** the title (else the file name), «۳ از ۶۰» position, prev / next (`ChevronStart` / `ChevronEnd`), close. Opening focuses the title, so the keys work at once.
- **Preview:** a fixed-height stage (`min(22rem, 42vh)`, so stepping never resizes the sheet) on `bg-inset` with a faint checkerboard; the whole file at its own aspect ratio (`object-contain`, never cropped or upscaled, `shrink-0` so the scrolling form cannot squash it). Click or «بزرگ‌نمایی» opens the original in a lightbox. Small ghost actions under it: zoom, open, download, copy the address.
- **Facts strip** (one bordered row, 2×2 on phones): dimensions, size, format (with «(از JPG)» when a raster upload was converted to WebP), uploaded by + date.
- **«متن جایگزین»** is the one field up front, with «استفاده از نام محصول: …» when a product features the file and the alt differs.
- **«کاربردها»** (`GET media/:id/references`): one row per record that uses the file (kind icon, name, kind · detail, role chips such as «تصویر اصلی», «گالری», «در توضیحات», «دسکتاپ», «پیش‌نویس»), each linking to where the record is edited. Empty: «این فایل جایی استفاده نشده» with a calm safe-to-delete hint.
- **«جزئیات بیشتر»** (`Disclosure`): «عنوان», «توضیح مختصر», «توضیح», and the full address (`CopyField`).
- **Footer:** ghost danger «حذف» at the inline-start; «تغییرات ذخیره نشده» while dirty, ghost «انصراف», primary «ذخیره» with its ⌘S `Kbd`. One PATCH, nothing on blur; the sheet stays open after saving.
- **Delete** confirms with the usage list («این پرونده در N جا استفاده شده است…», the first five records, «و N مورد دیگر»); gallery images and downloads that use the file are detached by the API, every other reference is cleared.
- **Keys:** J / K, ↑ / ↓ and ← / → (reading direction) step; ⌘S / Ctrl+S saves; Esc closes.

#### Content page (`/pages/[id]`: archetype A; `/pages/new`: archetype B)

- Move onto `RecordPage` and `RecordFormScope`. This adds ⌘S, the leave guard and the sticky header.
- Keep the primary swap («ویرایش در Composer» ↔ «ذخیره»).
- The «نمایش در فروشگاه» switch stays settle-then-persist, outside the form.
- `/pages/new` moves from its 56rem cap to archetype B (48rem, centred).

#### Blog post (`/posts/[id]`: editor frame; `/posts/new`: archetype B)

Reference: [`apps/web/docs/blog.md`](../../web/docs/blog.md) §6. The editor is a `RecordPage` like every other record, with no custom shell (`views/posts/editor/post-editor.tsx`, in `record-pages.test.ts` `MIGRATED`).

- **Main** is the writing canvas: a column centred in the document pane (the 44rem measure) with the title field (a large auto-growing textarea; Enter moves into the body) and the lazy body editor. **Aside** is the inspector, in tabs «نوشته» (status and visibility, schedule, pin, address, categories with the primary category, tags, featured image, excerpt, author, details) and «سئو» (search and Telegram previews, fields, the checklist). The inspector toggle (`Mod+Shift+\`) and focus mode hide the aside on `xl` and give the canvas the full width; focus mode also floats the outline at the logical start.
- **Header.** Back «نوشته‌ها», the status badge, the autosave pill (`aria-live="polite"`), outline «پیش‌نمایش» and «نسخه‌ها», the overflow menu. One primary: «انتشار…» (never published), «به‌روزرسانی…» (live with changes), «ویرایش زمان‌بندی…» (scheduled), disabled with a reason when nothing changed. Staff have no publish: their primary is a disabled «انتشار با مدیر فروشگاه است».
- **Save model.** The body and the title autosave (the §1.4 (3) exception). The inspector is the record form: dirty count, «انصراف», ⌘S, the leave guard, which also holds while autosave has unflushed changes. The publish dialog (⌘⏎) saves both before publishing. A 409 from autosave is a `RecordBanner` with «بارگذاری نسخهٔ تازه» / «جایگزینی با نسخهٔ من», not the §1.4 (9) conflict dialog; a crash copy found on load is a banner with «بازیابی».
- **States.** Trashed: a banner with «بازیابی» and a read-only canvas. Not found: `RecordNotFound`.
- `/posts/new` is archetype B: it creates a draft titled «نوشتهٔ بی‌عنوان» and replaces the URL with the editor (autosave needs an id).
- Categories and tags are list pages (a drag-and-drop tree and a data grid) with record sheets (`posts.category`, `posts.tag`), not record pages.

### 4.B Half B: sales, customers and settings

**Routes:**

- `/customers/[id]`
- `/returns/[id]`
- `/orders/new` (admin-created draft orders)
- `/payments/[code]`
- `/shipping/zones` (zone dialog, zone methods dialog), `/shipping/methods` (method sheet)
- `/tax/classes`, `/tax/rates` (record dialogs)
- `/settings/[group]`, `/profile`

#### Customer (`/customers/[id]`): archetype A

- **Header.**
  - Title: the display name.
  - Badges: the status pill (فعال / معلق), plus the neutral «مهمان» chip for guests.
  - Meta: formatted phone (`<bdi>`), email, «عضو از مهر ۱۴۰۴», and the acquisition channel **translated** («پرداخت سفارش», never `checkout`).
  - Overflow (it replaces the side «عملیات» card):
    - «ارسال پیوند بازنشانی رمز»;
    - «ورود به‌جای مشتری»;
    - «تبدیل به حساب کاربری» (guests);
    - «ادغام با…»;
    - separator;
    - «تعلیق حساب» / «رفع تعلیق» (`text-danger`, confirm with a reason);
    - «حذف» (confirm).
  - Outline: «ویرایش مشخصات», which opens a `md` dialog with name, phone, email and birthday. The hover-only pencil is removed.
  - Primary: «سفارش جدید» → `/orders/new?customer=<id>`.
- **Main.**
  1. Stats strip: «سفارش‌ها», «مجموع خرید» (context «فقط پرداخت‌شده‌ها»), «میانگین سفارش», «آخرین سفارش».
  2. «سفارش‌ها»: the 5 newest orders (number link, date, status pill, total), then «همهٔ سفارش‌ها» → `/orders?customer=<id>`. It uses `useListQuery` with `scope: id` and the existing `customer_id` filter.
  3. «آدرس‌ها»: `AddressCard` list with «پیش‌فرض» chips and copy.
  4. «فعالیت»: the timeline, with order rows linking to their orders, and notes merged in with the composer «یادداشت داخلی». It replaces the separate notes card.
- **Aside.**
  - Lead «تماس»: the phone (call / copy / SMS) and the email (mailto / copy).
  - «برچسب‌ها»: tags plus a creatable combobox. This is an independent commit per add or remove.
  - «بازاریابی»: settle-then-persist (the reference implementation, unchanged).
  - «جزئیات» (`KeyValueList`): شناسه, کانال جذب, آخرین ورود.
- **Other fixes.** Skeleton per §1.8. The lifetime-stats dividers become consistent through `RecordStats`. The note and tag inputs get labels.

#### Return (`/returns/[id]`): archetype A

**P0.** Use `RecordPage`, whose grid carries `grid-cols-1 [&>*]:min-w-0`. This fixes the 390px overflow.

**Transitions** (`RETURN_TRANSITIONS`): requested → approved, rejected or cancelled; approved → received; received → refunded. Rejected, refunded and cancelled are final.

**Header.**

- Back → `/returns`. The text link «همهٔ مرجوعی‌ها» is removed.
- Title: «مرجوعی #۱۰۰۱». The status pill goes in `badges`.
- Meta: «سفارش #۱۲۴۰ · مریم احمدی · ثبت ۹ آذر».
- Primary by state:
  - requested: «تأیید درخواست», with the outline «رد درخواست» (dialog with a reason) and «لغو» in the overflow;
  - approved: «ثبت دریافت کالا»;
  - received: «بازپرداخت ۱٬۲۰۰٬۰۰۰ تومان». It **always confirms**, in a dialog with the amount, the destination and the restock choice.
  - Terminal states have no primary.

**Main.**

1. `NextStepCallout`.
2. «اقلام مرجوعی»: thumbnail, name, variant, quantity, reason (translated), customer photos. The SKU is aligned under the name, not the quantity column.
3. «بازپرداخت»: the amount and its result.
4. `ActivityFeed`.

**Aside.**

- Lead «مشتری»: the same component as the order's customer card, with the formatted phone.
- «سفارش»: a link plus its total and status.
- «جزئیات»: «بررسی‌کننده» (a name, never an email; §5.2) and the dates.

**States.** Not-found and error go through `RecordNotFound` / `RecordLoadError` (no bare `<p>`).

#### New order (`/orders/new`): archetype A

- **Header.**
  - Title: «سفارش جدید».
  - Outline: «ذخیره به‌عنوان پیش‌نویس» (it creates the draft).
  - Primary: «ثبت سفارش». It creates the draft, then adds the shipping line and coupon, recalculates, and moves the order to pending, in sequence through the existing endpoints. Then it navigates to `/orders/<id>`.
  - The primary stays disabled until there is at least one item and a customer (or guest contact), with a tooltip giving the reason.
- **Main, in order:**
  1. «مشتری»: a customer combobox (name, phone or email), or `SettingRow` «مشتری مهمان» with name, phone and email fields. Picking a customer fills the address from their default address. `?customer=<id>` preselects one.
  2. «اقلام»: a product picker with variations; quantity, price and line total rows.
  3. «ارسال»:
     - the shipping address (labelled fields);
     - «روش ارسال» (the zone's methods with their `ProviderLogo`);
     - `SettingRow` «آدرس صورت‌حساب متفاوت است», which reveals the billing address.
  4. «یادداشت‌ها»:
     - «یادداشت برای مشتری» (sent as `customer_note`);
     - «یادداشت داخلی» (posted to `POST orders/:id/notes` as internal after create). This fixes the internal note leaking to the customer.
- **Aside, lead «خلاصه»:**
  - live totals: subtotal, shipping (estimated), discount, total, with «برآورد؛ پس از ثبت قطعی می‌شود»;
  - «روش پرداخت» (a select with `ProviderLogo`);
  - «کد تخفیف».
- **Labels.** Every input gets `htmlFor` and `id`.

#### Payment gateway (`/payments/[code]`): archetype B inside the settings rail

- **Header.**
  - `ProviderLogo` and the gateway name.
  - Badges: «فعال» / «غیرفعال», plus the attention pill «حالت آزمایشی» when Sandbox is on.
  - Meta: «کد: `<bdi>zarinpal</bdi>` · آخرین تراکنش ۲ ساعت پیش».
  - Overflow: «راهنمای درگاه» (external docs) and «کپی نشانی بازگشت».
  - Primary: «ذخیره».
- **Cards:**
  1. «وضعیت»: `SettingRow` «فعال» and `SettingRow` «حالت آزمایشی (Sandbox)», both form state.
  2. «اتصال»: the credential fields, plus «نشانی بازگشت (Callback)» as a read-only `CopyField`.
  3. «نمایش در صفحهٔ پرداخت»: title and description, fa/en.
  4. «تراکنش‌های اخیر»: the last 10 payment attempts (status pill, amount, order link, time).
- `loading.tsx` renders `RecordPageSkeleton({ archetype: "single" })`.
- **Deferred:** «آزمایش اتصال». The adapters report `inquiry: false`, so there is nothing honest to call yet.

#### Shipping (`/shipping/zones`, `/shipping/methods`)

- **Zone:** a record dialog (`md`) with name and regions. A row click opens it.
- **Zone methods dialog:** stays a dialog. Methods are drag-ordered, and each row opens the method sheet.
- **Shipping method:** the 960px dialog becomes a **record sheet (640)**. Its sections are «نوع», «شرکت حمل» (a `ProviderLogo` grid), «عنوان» fa/en, «هزینه» and «زمان تحویل و بازه‌ها», with a sticky footer.
- Weekday chips use `Toggle` (`aria-pressed`, `bg-selected`). A row click opens the sheet.

#### Tax (`/tax/classes`, `/tax/rates`)

- Record dialogs (`md`). A row click opens them. Rates keep drag order.

#### Settings (`/settings/[group]`) and profile (`/profile`)

- `SettingsSaveScope` becomes a thin alias of `RecordFormScope`. This adds the sticky dirty header and the leave guard.
- Label the 7 general-settings inputs (store address 1 and 2, city, postcode, thousands separator, decimal separator, and the seventh found by the audit's probe).
- Profile keeps one header Save; «تغییر رمز» stays a `secondary` card action.

---

## 5. Building it

### 5.1 Shared components (foundation, landed before the four tracks)

Everything lives in `apps/admin/src/components/record/`, with one `index.ts`. The admin only; panel-kit is untouched.

| Component / hook | File | Props / API | Reuses |
|---|---|---|---|
| `RecordPage` | `record-page.tsx` | `archetype: "split" \| "single"`, `header: RecordHeaderProps`, `banner?`, `lead?`, `main`, `aside?` | `PageHeader` |
| layout constants | `record-layout.ts` | `RECORD_WIDTH`, `RECORD_GRID`, `RECORD_ASIDE`, `RECORD_MAIN` (class strings) | — |
| `RecordHeader` | `record-header.tsx` | `PageHeaderProps` + `sticky` (default true); reads `RecordFormScope` for the dirty note and Discard | `PageHeader` |
| `RecordFormScope`, `useRecordForm` | `record-form.tsx` | `useRecordForm({ form, onSubmit, onInvalid?, fieldOrder? })` → `{ formId, dirtyCount, isSaving, discard }`; `RecordSaveButton({ label?, disabledReason? })`, `RecordDiscardButton`, `UnsavedNote` | generalised from `views/settings/settings-save.tsx` (which becomes an alias) |
| `LeaveGuard`, `useLeaveGuard` | `leave-guard.tsx` | `<LeaveGuard when />`; `useLeaveGuard().confirm(): Promise<boolean>`; `ConfirmLeaveDialog` | panel-kit `ConfirmDialog`; replaces `views/products/detail/navigation-guard.tsx` |
| `RecordCard` | `record-card.tsx` | `title`, `description?`, `action?`, `footer?`, `id?`, `children` | panel-kit `Card`; replaces `SectionCard` on detail pages |
| `Disclosure` | `disclosure.tsx` | `label`, `summary?`, `defaultOpen?`, `children`; auto-opens when it holds an invalid field | Base UI `Collapsible` |
| `Field`, `FieldGrid` | `field.tsx` | `Field({ label, htmlFor, required?, hint?, error?, span? })`; `FieldGrid({ cols?: 1 \| 2 \| 3 })` | moved from `views/products/detail/form-primitives.tsx` |
| `SettingRow` | `setting-row.tsx` | `control`, `label`, `hint?`, `htmlFor` | — |
| `KeyValueList`, `KeyValue` | `key-value-list.tsx` | `KeyValue({ label, value, copy?: string })` | `InfoRow` becomes a wrapper |
| `CopyField`, `CopyButton` | `copy-field.tsx` | `value`, `label`, `dir?` | `useCopyToClipboard` |
| `RecordStats` | `record-stats.tsx` | `items: { label, value, context, tone?, href? }[]`, `isLoading` | — |
| `NextStepCallout` | `next-step.tsx` | `tone`, `title`, `body?`, `action?` (one secondary) | §6.7 callout |
| `ActivityFeed`, `ActivityComposer` | `activity-feed.tsx` | `items: ActivityItem[]`, `isLoading`, `composer?: { segments?, onSubmit }`, `filters?`, `initialCount = 10` | patterns from the customer `timeline-card.tsx` |
| `RecordNotFound`, `RecordLoadError`, `RecordBanner` | `record-states.tsx` | `resource`, `backHref`; `onRetry`; `tone`, `children`, `action?` | panel-kit `EmptyState`, `QueryErrorState` |
| `RecordPageSkeleton` | `record-skeleton.tsx` | `archetype`, `mainCards?`, `asideCards?` | `DetailPageSkeleton` becomes its alias |
| `ConflictDialog` | `conflict-dialog.tsx` | moved from the product detail | — |
| `TaxonomyField` | `components/business/taxonomy-field` | `source`, `label`, `value`, `onChange`, `mode?`, `linkToSheet?`, `creatable?` (`CategoryField` / `BrandField` / `TagField` bind the source) | Base UI Combobox; replaced `ChipsCombobox` |

**Foundation also:**

- adds the `RecordPage` message namespace (en + fa) and ships it through `ADMIN_SHELL_MESSAGES`;
- adds `views/record-pages.test.ts`, which asserts that every `[id]` and `new` view in the inventory renders through `RecordPage` or a record sheet or dialog (modelled on `views/fill-pages.test.ts`);
- rewrites `components/sections/DETAIL_PAGE.md` as a pointer to this spec;
- deletes `DetailPageShell` once the last caller moves.

**Track order:**

1. Foundation (one agent).
2. Then, in parallel worktrees: Product (§2), Order (§3), Half A (§4.A), Half B (§4.B).

Each track adds message keys only under its own namespaces. Shared files (`fa.json`, `en.json`, `client-namespaces.ts`) are merged serially at integration.

### 5.2 API and SDK additions

| Addition | Track | Detail |
|---|---|---|
| `GET admin/products/:id/performance?days=30` | Product | `{ units, revenue_minor, orders }`, reusing the `reports_controller` productsTable SQL filtered to one product (variations rolled up). |
| Admin product payload exposes `on_sale`, `effective_price`, `inventory.{total,low_stock}`, `review_count`, `rating_average` in the SDK types | Product | The fields exist on the API; map them in `lib/types` and the product mapper. |
| Order COD ship-before-paid, transition guards, item-edit guard + history row, `mark-paid` `reference`/`paid_at`, actor on history and notes, `variant_label` + `attributes_snapshot`, customer-stats counts, draft payment status | Order | §3.6. Japa tests per item. |
| Admin `AdminOrder` maps `customer_note`, `shippingLines`, `couponLines`, `feeLines` on the detail page | Order | SDK types already carry them. |
| Message deliveries filtered by `entity_kind=order&entity_id` in the order feed | Order | The endpoint exists; add the SDK query hook. |
| Coupon redemptions add `order_number`, `discount_minor`, `order_total_minor`; coupon show adds `discount_total_minor`, `revenue_minor`, `last_redeemed_at` | Half A | `coupon_redemption_transformer.ts`, `coupons_controller.ts`. |
| Media show adds `uploaded_by: { id, name }` | Half A | `media_transformer.ts`. |
| Customer detail adds `addresses[]`; `customers/:id/stats` returns `orders_count`, `paid_orders_count`, `total_spent_minor`, `average_order_minor`, `first_order_at`, `last_order_at` | Half B | `addresses` is already preloaded for `addresses_count`. |
| Return show adds `reviewed_by: { id, name }` | Half B | `returns_controller.ts`. |
| Payment attempts accept `filter[]=gateway_code:eq:<code>` | Half B | The admin payment-attempts table view. |

No new dependencies, no schema migrations, and no console changes. Product meta-title/description overrides are explicitly deferred (§2.6).

### 5.3 Test plan

**Unit (vitest, `apps/admin`):**

- `useRecordForm`: dirty count, discard, ⌘S only when dirty, and `onInvalid` (opens the `Disclosure`, focuses the field, toasts the count).
- `LeaveGuard`: internal link capture, external links ignored, the popstate sentinel, `beforeunload` only while dirty.
- `RecordPage`: below `xl` the lead renders first, and the aside becomes `contents`.
- `ActivityFeed`: the stable tiebreak sort, day grouping, unknown-code fallback, and the reason-map coverage (every code the API emits is mapped; the list is checked against `apps/api` constants).
- `orderActions` and `orderNextStep`: one case per row of §3.1, including that drafts never get mark-paid and that paid orders never get a pure cancel.
- Product:
  - the save sequencer (PATCH → batch → inventory, and stop-on-failure);
  - typing a version price makes **no** request until Save;
  - the sale-schedule sentence (both, start only, end only, expired);
  - variant labels;
  - the zod → i18n mapping (no raw keys).
- Coupon: `coupon-dates.ts` (Tehran end of day, the 20:30 UTC edge, an unchanged date not sent), `couponSummary`.
- Component tests:
  - `RefundDialog` caps at the refundable amount and sends explicit lines and amount;
  - `ShipOrderDialog` defaults the carrier and sends notify;
  - the new-order primary stays disabled with a reason;
  - the return refund confirms before it runs.

**API (Japa, on the CI Postgres container with a throwaway database):**

- COD on_hold ship records the shipment and emits a notification; mark-paid afterwards reaches completed.
- The transition guards (`E_ORDER_USE_MARK_PAID`, `E_ORDER_USE_REFUND`, `E_ORDER_REFUND_FIRST`).
- The item-edit guard and the `order.items_edited` history row.
- `mark-paid` reference.
- History and notes carry the actor.
- `variant_label` for new and old orders.
- Customer-stats counts.
- Product performance.
- Coupon redemption fields.
- Media `uploaded_by`; return `reviewed_by`.
- The payment-attempts gateway filter.

**End to end (Playwright, read-only against a dev server; mutations only against a private API copy):** `tests/e2e/detail-pages.spec.ts` visits every route in §4.A, §4.B, §2 and §3 at 1920, 1440 and 390 in fa, and asserts:

- exactly one enabled-or-disabled primary, with the §7.2 audit silent;
- the back arrow, and at most two badges;
- no horizontal overflow (`scrollWidth <= clientWidth` on `main`);
- the aside is sticky at 1920;
- no raw i18n keys (`/\b[a-z]+(_[a-z]+)+\b/` in visible Persian text) and no Latin digits outside `<bdi>`;
- every input is labelled.

It saves screenshots to the scratchpad `detail-pages/after/` for the owner's before/after review.

**Manual, per route:** light and dark in fa at 1920, 1440 and 390. Every acceptance line of design-system §8 still applies.
