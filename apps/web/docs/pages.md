# Pages — implementation spec (v1)

Status: **decided**. Owner-facing defaults that could reasonably change are marked **[default — owner may override]**; everything else is final for v1. Read with [`composer.md`](composer.md) and [`performance.md`](performance.md).

Pages are merchant-made content pages (About, Contact, FAQ, Terms, Privacy, Returns, Shipping, campaign landings, anything): a first-class, tenant-scoped entity with its own URL, title, SEO, status and history, whose **body is composed in the Composer**. The home page stays the Composer's `home` design; Pages never replace it.

---

## 1. Product scope

### Must (v1 ships with these)

1. `shop_pages` entity with title (fa required, en optional), one slug per page (Latin or Persian), SEO title/description per locale, `noindex`, status `draft | published`, soft trash.
2. Per-page Composer body: own draft, own revision/hash, own **per-page publish**, append-only version history, restore.
3. Public route `/pages/{slug}` (`/en/pages/{slug}`) in **both** route trees; cached per shop; unknown slugs 404 without touching shared Redis; old slugs **301** to the current slug; `/pages/{id}` 301s to the current slug.
4. New link kind `shop_page` in `@calibra/links` (id-based, rename-safe) with picker search in admin + Composer.
5. New content sections: `page_heading`, `rich_text` (structured, no HTML), `faq`, `contact_details`, `spacer`; reuse of a curated set of existing bazaar sections.
6. Starter presets (fa + en): Blank, About, Contact, FAQ, Terms, Privacy, Returns, Shipping, Landing.
7. Admin: sidebar entry, fill-height list (status tabs, search), create flow (preset → title → slug), settings page (title, slug, SEO, noindex, visibility), "Edit in Composer" launch.
8. Composer: page switcher lists custom pages, editing a page document alongside the site design, per-page publish / discard / versions, page hints (empty, placeholders left, missing SEO description, legal review).
9. Metadata: title/description defaults, self-canonical, hreflang, `noindex`; `/sitemap.xml` (home + published indexable pages) and `/robots.txt`.
10. Publish rules: a page cannot be published while empty, while it contains preset placeholders, or without a fa title.

### Should (build in v1 after the Musts, in this order)

1. Duplicate page. 2. Trash tab with Restore + Delete permanently. 3. "Create recommended pages" bundle (About, Contact, Terms, Privacy, Returns, Shipping as drafts). 4. OG image. 5. JSON-LD (`BreadcrumbList`, `FAQPage`, `ContactPage`). 6. "Linked from" references + warning before trash/unpublish. 7. Composer hints that rebind legacy `path` links (`/about`, `/faq`) to page links and that flag a published legal page not linked from the footer. 8. Create page from the editor. 9. Scheduled publish. 10. `postal_code` on the footer contact block (eNamad).

### Later (explicit non-goals for v1)

Page hierarchy / nested URLs, private / password / members-only pages, scheduled unpublish / expiry, live-linked shared templates and synced sections, metaobject-style dynamic pages, root-level short URLs (`/about`), contact form + inbox, custom HTML/CSS/embeds (iframes), generic URL-redirect manager, per-plan page limits, trash auto-purge, catalog entries in the sitemap, per-locale slugs, a "front page = a page" setting, Meilisearch indexing of pages, Composer editing of page bodies on non-composable templates.

---

## 2. Data model (API, Postgres)

One migration: `apps/api/database/migrations/1750032000000_create_shop_pages_tables.ts`. All four tables carry `tenant_id` with the GUC default and the **same ENABLE + FORCE RLS loop and `tenant_isolation` policy** as `1750014000000_create_composer_tables.ts` (`PREDICATE` copied verbatim). `rls_isolation.spec.ts` then covers them automatically.

Names use the `shop_page` prefix: `page` is already the link kind for built-in pages and a Composer concept.

### 2.1 `shop_pages`

| column | type | notes |
|---|---|---|
| `id` | bigint identity PK | |
| `tenant_id` | bigint not null | GUC default, FK `tenants` cascade |
| `slug` | varchar(160) not null | current slug, stored **decoded, NFC, normalized** (§2.5). Mirrors the `is current` row of `shop_page_slugs` |
| `status` | varchar(16) not null default `'draft'` | check `in ('draft','published')` |
| `template_key` | varchar(32) not null | template the body was composed for (`bazaar`) |
| `preset` | varchar(32) null | preset it was created from (drives the `legal_review` hint) |
| `noindex` | boolean not null default false | |
| `og_image_id` | bigint null | FK `media(id)` on delete set null (Should) |
| `draft` | jsonb not null | the page document (§4.1) |
| `draft_revision` | integer not null default 1 | optimistic concurrency (409 `E_COMPOSER_STALE`) |
| `draft_hash` | char(64) not null | `documentHash(draft)` |
| `published_version_id` | bigint null | FK `shop_page_versions(id)` on delete set null, added after that table exists |
| `published_at` | timestamptz null | time of the live version (sitemap `lastmod`, "last updated") |
| `scheduled_publish_at` | timestamptz null | Should (§6.6) |
| `scheduled_document` | jsonb null | snapshot taken when scheduling |
| `scheduled_by` | bigint null | user id |
| `deleted_at` | timestamptz null | trash |
| `created_by`, `updated_by` | bigint null | user ids |
| `created_at`, `updated_at` | timestamptz | |

Constraints / indexes: `unique (tenant_id, slug)`; index `(tenant_id, deleted_at, status, updated_at desc)`; partial index `(scheduled_publish_at) where scheduled_publish_at is not null`.

Visible to shoppers **iff** `status = 'published' AND published_version_id IS NOT NULL AND deleted_at IS NULL`.

### 2.2 `shop_page_translations`

`(id, tenant_id, page_id FK cascade, locale varchar(5) check in ('fa','en'), title varchar(120) not null, seo_title varchar(120) null, seo_description varchar(320) null, created_at, updated_at)`, `unique (page_id, locale)`. A `fa` row always exists (service rule). A page "has en" when its `en` row has a non-empty title.

### 2.3 `shop_page_slugs` (current + old slugs → redirects)

`(id, tenant_id, page_id FK cascade, slug varchar(160) not null, created_at)`, **`unique (tenant_id, slug)`**, index `(page_id)`.

- Every slug a page has ever had, **including the current one**, is a row. The unique index makes slugs unique per tenant across live, trashed and historical pages, enforced by the database.
- A redirect maps `old slug → page id`, never slug → slug, so chains and loops cannot exist; renaming back to an old slug of the same page just reuses its row.
- Another page cannot take a slug held in history. History is capped at **10 old slugs per page**; renaming past the cap deletes the oldest old row (which frees it).
- Permanent delete cascades and frees every slug of the page. Trash frees nothing.

### 2.4 `shop_page_versions`

`(id, tenant_id, page_id FK cascade, number integer not null, document jsonb not null, document_hash char(64) not null, source varchar(16) check in ('publish','restore','schedule'), restored_from_id bigint null, note varchar(200) null, published_by bigint null, created_at)`, `unique (page_id, number)`. Append-only, same semantics as `storefront_design_versions`. Only the **body** is versioned; meta (title, slug, SEO) is not.

### 2.5 Slug rules (shared code in `@calibra/links`, §5)

`normalizePageSlug(input)`:
1. NFC. Arabic ي/ك → Persian ی/ک. Drop harakat (U+064B–U+065F, U+0670) and tatweel (U+0640).
2. Persian / Arabic-Indic digits → ASCII.
3. Latin → lowercase.
4. ZWNJ (U+200C), whitespace and any character outside `[a-z0-9]` / Arabic-script letters → `-`. Collapse runs of `-` and trim leading/trailing `-`.
5. Truncate to 80 characters at a `-` boundary when possible.

`isValidPageSlug(slug)`: matches `^[a-z0-9\p{Script=Arabic}]+(?:-[a-z0-9\p{Script=Arabic}]+)*$` (u flag) after normalization; 1–80 characters; **must contain at least one letter**, because all-digit paths are reserved for the `/pages/{id}` stable URL; not in `RESERVED_PAGE_SLUGS = ["__shell__", "new", "index"]`. The `/pages/` prefix removes every collision with system routes, so the denylist stays that small.

Auto-slug from the title: `normalizePageSlug(title.en)` when an en title exists, else `normalizePageSlug(title.fa)` (a Persian slug). Presets carry short Latin slugs (`about`, `contact`, `faq`, `terms`, `privacy`, `returns`, `shipping`). On a taken slug, append `-2`, `-3`, … (`nextFreeSlug`).

### 2.6 Lifecycle

```
create (preset) ──► draft ──publish (Composer)──► published ◄──► draft (admin "Visible" off: unpublish)
                       │                              │
                       └──────── trash ───────────────┴──► trashed (deleted_at) ──restore──► previous status
                                                               └── delete permanently ──► gone (slugs freed)
```

- **Status** (visibility) and **has unpublished changes** (`draft_hash ≠ published version hash`) are independent. The Composer publishes the body. The admin toggles visibility.
- Admin "Visible on store" ON requires `published_version_id`, otherwise 409 `E_PAGE_NEVER_PUBLISHED`.
- The first Composer publish of a draft page sets `status = 'published'`.
- Unpublishing keeps the versions, and turning visibility back on serves the last version.
- "Scheduled" is a derived display status: `scheduled_publish_at` is set.
- Trashed pages return 404 (not 410), are hidden from the Composer list and the link picker, and links to them degrade (§5.3).
- **Duplicate** (Should): copies the **current draft** with fresh section ids, title `"{title} (کپی)"` / `"{title} (copy)"`, slug `nextFreeSlug(slug)`, SEO title/description cleared, `noindex` copied, status draft, no versions.
- **Limit**: max **200 pages per shop**, trashed included (`MAX_SHOP_PAGES`), 422 `E_PAGES_LIMIT`. **[default — owner may override]** A per-plan limit is Later.

---

## 3. Where the body lives: one document per page

**Decision: option C from the codemap.** The page row holds its own draft, and `shop_page_versions` holds its snapshots. Pages do **not** go into `storefront_designs`.

Why not dynamic keys inside the one design document:
- Publish would become all-or-nothing: publishing the FAQ would also ship half-finished theme edits.
- Pages would share the 256 KB budget and the 300 KB autosave body.
- Every shopper request would download every page's body, because `resolveDesign` runs on every page.
- One `design` tag would bust everything.
- Per-page status, scheduling, trash and history would duplicate the document's own state.

Why C rather than a generalized `storefront_designs.document_key`: the entity owns its body, so deleting the page cascades its history, and queries stay simple.

Consequences:
- Theme and the site scope (footer) come from the **main design** at render time. A page shows the footer by listing the site `FOOTER_ZONE` like every other page.
- One editor **lock** per tenant × template (unchanged). Every page write calls `requireLock(ctx, template)`. Admin meta edits (title, slug, SEO, visibility) do not touch the body and need no lock.
- Section ids must be unique within the page **and** against the main design's site section ids, because the editor merges them in one view. The API validates the page against the current main draft's site ids. A collision returns 422 `E_COMPOSER_INVALID` with issue `duplicate_id`, and the editor regenerates the id.

---

## 4. Composer package (`@calibra/composer`)

### 4.1 Page document

```ts
/** core/page.ts */
export const CONTENT_PAGE = "content";
export const PAGE_DOCUMENT_SCHEMA = 1;
export interface PageDocument {
    schema: 1;
    template: string;            // "bazaar"
    page: PageComposition;       // zones: { main: SectionInstance[] }, settings: {}
}
export function defaultPageDocument(manifest: TemplateManifest): PageDocument;
export function validatePageDocument(raw: unknown, manifest: TemplateManifest, opts?: { reservedIds?: ReadonlySet<string> }): ValidationResult<PageDocument>;            // sync
export function validatePageDesign(raw: unknown, manifest: TemplateManifest, refs: RefResolver, opts?): Promise<ValidationResult<PageDocument>>; // async refs (media, collections, categories, links)
export function normalizePageDocument(raw: unknown, manifest: TemplateManifest): PageDocument; // read path, never throws, no clock
export function publishIssues(doc: PageDocument, manifest: TemplateManifest): Issue[];      // page_empty, placeholder_left
export function pageExcerpt(doc: PageDocument, locale: TextLocale, max = 155): string;       // first heading intro / rich_text paragraph text
export function faqEntries(doc: PageDocument, locale: TextLocale): { q: string; a: string }[]; // JSON-LD
export function withPageComposition(design: DesignDocument, page: PageComposition): DesignDocument; // pages[CONTENT_PAGE] = page (editor + render)
export function splitPageComposition(design: DesignDocument): { design: DesignDocument; page: PageComposition | null };
```

- `validatePageDocument` wraps the existing `walkScope` with `ScopeSpec { key: "content", path: ["page"], zones, settings, maxSections }`. Limits for page documents are `manifest.contentPage.limits`.
- `walk()` for the **main** document gains issue `content_page_in_design` when `pages.content` is present, so a merged editor document can never be stored as the main design.

### 4.2 Manifest

```ts
interface TemplateManifest {
    contentPage?: ContentPageDefinition;   // absent ⇒ template has no composable content pages
}
interface ContentPageDefinition extends PageDefinition {   // key === CONTENT_PAGE, sample: "content"
    limits: { maxSectionsPerPage: 40; maxDocumentBytes: 196_608 };
    presets: PagePreset[];
}
interface PagePreset {
    key: "blank" | "about" | "contact" | "faq" | "terms" | "privacy" | "returns" | "shipping" | "landing";
    slug: string;                                  // "about" …; "" for blank/landing (slug from title)
    title: LocalizedText;                          // fa + en
    legal: boolean;                                // terms, privacy, returns, shipping
    recommended: boolean;                          // part of the "recommended pages" bundle
    composition(): PageComposition;                // fresh ids on every call
}
```

- `PageDefinition.sample` gains `"content"`.
- `pageDefinitionOf(manifest, key)` returns `manifest.contentPage` for `CONTENT_PAGE`, so `applyCommand`, `canApply`, `findSection`, `pageView` and hints work unchanged on a merged document.
- `defaultDesign`, `walk` and `upgradeDocument` keep iterating `manifest.pages` only, so fixed pages are untouched. **The design schema stays 2, and no design data migration is needed.**
- Bazaar content page zones, in order:
  1. `main`: `locked: false`, `min: 0`, accepts §4.3.
  2. The site `FOOTER_ZONE` (`site: true`), via the existing `withFooter`.
- Page settings: none in v1.
- Page hints: `empty_page` (warning), `legal_review` (info, editor-only disclaimer when the page's preset is legal), `missing_seo_description` (info).
- `PageHintContext` gains optional `contentPage?: { title: LocalizedText; seoDescription: LocalizedText; preset: string | null; status }`.

### 4.3 Sections on content pages

**New** (`templates/bazaar/content.ts`, group `content` unless noted):

| type | settings | notes |
|---|---|---|
| `page_heading` | `title` text (empty ⇒ the page title), `intro` textarea (≤400), `align` segmented start/center, `show_updated` toggle ("Last updated {date}" from `published_at`, Jalali in fa) | `maxPerPage: 1` |
| `rich_text` | `body` **rich_text** field, `toc` toggle (auto table of contents from h2), `width` (the existing width field) | workhorse for policies |
| `faq` | `title` text, `items` **faq_items** field (≤40), `open_first` toggle | emits `FAQPage` JSON-LD (Should) |
| `contact_details` | `title` text, toggles `show_phones` / `show_email` / `show_address` / `show_hours` / `show_social`, `note` textarea (complaints route, anti-phishing line), `map_link` link, `map_image` image | **reads the site `footer_contact` + `footer_social` settings** from the resolved design: one source of truth for the business identity. No iframes. Group `trust`. `maxPerPage: 1` |
| `spacer` | `size` segmented sm/md/lg, `line` toggle | group `content` |

**Reused** (add `"content"` to `pages[]` and the `main` zone's `accepts`): `image_banner`, `story` (image + text), `cat_text` (title + body + CTA), `collection_rail`, `category_rail`, `category_spotlight`, `service_badges`, `trust_strip`, `brands`, `deals_rail`, `newest_rail`, `best_sellers`, `top_rated`.

Before listing `cat_text`, STOREFRONT verifies its renderer reads no category context. If it does, drop it from the list. That is a one-line manifest change in CORE.

**Not allowed**:
- `hero`, `promo_tiles`, `banner_pair`: legacy placements.
- `pdp_*`, `cat_*` landing built-ins: they need a product or category.
- Footer blocks: site-only.

### 4.4 New field kinds (`core/fields.ts`, `core/rich.ts`)

```ts
interface RichTextField extends FieldBase { kind: "rich_text"; maxBlocks: number /*200*/; maxChars: number /*20_000 per locale*/ }
interface FaqItemsField extends FieldBase { kind: "faq_items"; max: number /*40*/ }

type RichMark = "b" | "i";
interface RichRun { text: string; marks?: RichMark[]; link?: LinkValue }
type RichBlock =
    | { t: "h2" | "h3"; text: string }
    | { t: "p" | "quote"; runs: RichRun[] }
    | { t: "ul" | "ol"; items: RichRun[][] };
interface RichDoc { v: 1; blocks: RichBlock[] }
type LocalizedRich = Partial<Record<TextLocale, RichDoc>>;   // stored value of a rich_text field
interface FaqItem { id: string; q: LocalizedText /*≤200*/; a: LocalizedText /*≤2000, multi-line plain*/ }
```

- **No markup is ever stored.** Every `text` goes through `checkPlainText`.
- Links are ordinary `LinkValue`s, validated and resolved like any link field: their refs join `refs.links`, and they are rename-safe.
- Heading anchors are derived at render (`h-{index}`), never stored.
- Exports:
  - `richPlainText(doc)`: for excerpts and search.
  - `richFromProseMirror(json)` / `richToProseMirror(doc)`: pure JSON converters for the editor (no tiptap import), with round-trip tests.
- New issue codes:
  - `rich_text_invalid`, `rich_text_too_long`, `faq_too_many`, `faq_item_invalid`: validation.
  - `page_empty`, `placeholder_left`: publish only.
  - `content_page_in_design`.
  - `duplicate_id` already exists.
- Localized-field abstraction (`core/i18n.ts`, from `feat/composer-i18n-fields`): CORE registers `rich_text` (one entry per locale, whole document) and `faq_items` (per-item q/a) with `translatableTexts` / `missingLocales` **if that branch has landed in the CORE base**. Otherwise it leaves a `TODO(pages)` and STOREFRONT wires it on rebase.
- The FAQ list-row UI reuses that branch's list-row component.

### 4.5 Placeholders (eNamad: nothing fake may ship)

- Preset copy marks text the merchant must replace with `⟦…⟧` (U+27E6/U+27E7), e.g. `⟦نام فروشگاه⟧`.
- `publishIssues` returns `placeholder_left` (with the section path) while any text in the page contains `⟦`. **Publishing is refused**, so placeholders never reach shoppers.
- The editor hint `placeholder_left` (warning, `open_field` action) lists each one.
- Guidance and legal disclaimers are hints, never stored text.

### 4.6 Presets (fa + en copy, `templates/bazaar/content-presets.ts`)

| key | slug | sections |
|---|---|---|
| blank | from title | `page_heading` |
| about | `about` | `page_heading`, `story` (our story), `rich_text` (what we sell / for whom), `service_badges` (why us: original goods, 7-working-day return, fast shipping, support), `contact_details` (identity), `cat_text` (CTA to catalog) |
| contact | `contact` | `page_heading`, `contact_details` (hours, note with complaints route + anti-phishing line), `faq` (3 short items: order tracking, returns, complaints) |
| faq | `faq` | `page_heading`, then `faq` ×5 grouped by lifecycle (ordering & account, payment, shipping, returns & warranty, authenticity) |
| terms | `terms` | `page_heading` (`show_updated`), `rich_text` (`toc` on) with the outline from research §7.4 (definitions, acceptance, orders & stock & price changes, prices & costs in toman, payment, shipping, cancellation & returns ≥ 7 working days, warranty, IP, liability, complaints: shop → eNamad → Ecunion → Consumer Protection Org → courts, changes) |
| privacy | `privacy` | `page_heading` (`show_updated`), `rich_text` (`toc`) |
| returns | `returns` | `page_heading` (`show_updated`), `rich_text` (`toc`): window "حداقل ۷ روز کاری", how to request, conditions, legal exceptions only, wrong/defective item (shop pays), refund method & timing |
| shipping | `shipping` | `page_heading`, `rich_text` (methods, costs, times, tracking, delivery checks), `service_badges` |
| landing | from title | `image_banner`, `collection_rail`, `deals_rail`, `faq`, `cat_text` |

- Recommended bundle: about, contact, terms, privacy, returns, shipping.
- Copy lives in the package as data, because it becomes the merchant's stored content.
- Legal copy is structure plus `⟦…⟧` blanks, never finished legal text.

---

## 5. Links (`@calibra/links` + API `services/links`)

### 5.1 Kind

- `LinkKindMap.shop_page: { id: number }`, added to `ENTITY_KINDS`, with a `linkKey` case (`refKey("shop_page", id)`).
- Registry entry in the existing `pages` group:

```ts
shop_page: entityDefinition("shop_page", {
    group: "pages", icon: "file-text",
    url: (slug) => `/pages/${encodePageSlug(slug)}`,
    stable: (id) => `/pages/${id}`,
    fromPath: (p) => { const v = segmentAfter(p, "pages"); return v ? idOrLookup("shop_page", decodePageSlug(v)) : null; },
})
```

- `TEMPLATE_PROFILES`: both templates serve `/pages/{slug}`.
- Exports from `src/page-slug.ts`: `normalizePageSlug`, `isValidPageSlug`, `nextFreeSlug`, `encodePageSlug` (`encodeURIComponent` per segment), `decodePageSlug` (decode + normalize, never throws), `PAGE_SLUG_MAX = 80`, `RESERVED_PAGE_SLUGS`, `PAGES_SEGMENT = "pages"`. The API (VineJS rule), admin (live form feedback) and web (route lookup) all use these.

### 5.2 Server (`app/services/links/link_kinds.ts`)

`SERVER_LINK_KINDS.shop_page`:
- `search`: `tokenClauses` + `foldSql` over the translation titles + slug; trashed pages excluded.
- `suggest`: the 8 most recently updated pages.
- `resolve`: `published` = visible per §2.1; label = title in the locale.
- `lookup`: slug or old slug → id.
- `SUGGEST_LIMITS.shop_page = 8`.

`linkStates` gives `link_unpublished` for drafts and `link_not_found` for trashed or missing pages, so Composer validation and hints work as for other kinds.

### 5.3 Rendering and degradation

- `resolveHref` builds `/pages/{slug}` from `refs.links` (cached in the published design / page payload).
- A link to a page that is not visible renders **its label without an href** in footers and menus. It is never a link to a 404.
- Any slug, title, visibility or trash change calls `CacheInvalidation.pagesChanged`, which also busts `storefrontDesign` (the `collectionsChanged` pattern), so cached footer links never serve a stale slug.

### 5.4 Wiring

- **Footer, header menus, banners**: already use link fields, so the picker's new "Pages" results make them page-capable with no per-surface work.
- Picker copy: web `messages/composer/{fa,en}/links.json` `kinds.shop_page`; admin `LinkPicker.kinds.shop_page`. Icon maps in both `describe` modules gain `file-text`.
- **Legacy links** (Should, hint-based, no data rewrite): the Composer hint `path_link_to_page` fires on a link field holding a `path` link whose href is `/pages/{slug}`, `/{slug}` or a preset slug (`/about`, `/faq`) that matches an existing page. Its action rebinds the link to `{kind:"shop_page", id}`.
- Hint `legal_page_not_linked` (Should): a published legal or contact page that no site-scope link points at gets a hint on `footer_links`. It is computed client-side from the main document.
- "Create page '{query}'" inside the picker is Later.

---

## 6. API (`apps/api`)

### 6.1 Models and services

- Models: `ShopPage`, `ShopPageTranslation`, `ShopPageSlug`, `ShopPageVersion`, tenant-scoped through `start/tenant_scope`.
- `app/services/pages/page_service.ts`:
  - `create(preset, title, slug?)`
  - `update(meta)`, with no-op detection: same values → 200 with no audit and no bust
  - `rename(slug)`: slug rows + history cap, inside a `FOR UPDATE` on the page row
  - `setStatus`, `trash`, `restore`, `destroy`, `duplicate`, `createRecommended`
  - `references` (Should)
- `app/services/pages/page_design_service.ts` mirrors `design_service.ts`: `loadPageDraft(…, lock)`, `assertRevision`, `validateSubmitted` (413 `E_COMPOSER_TOO_LARGE` / 422 `E_COMPOSER_INVALID`, with `reservedIds` = site ids of the main draft), `writeDraft` (same hash is a no-op), `publishPage` (refuses on `publishIssues` with 422 `E_PAGE_NOT_PUBLISHABLE` and `{ issues }`, and on an empty fa title with 422 `E_PAGE_TITLE_REQUIRED`; same hash as the live version is a no-op; new version; first publish sets status published; bust), `discard`, `restoreVersion` (same semantics as `versions_controller.restore`).
- Page creation requires a composable template (`composableTemplate`) → 409 `E_COMPOSER_NOT_COMPOSABLE`. Reading, meta edits, visibility, trash, restore and delete work on any template.
- **Published read** `app/services/pages/published_pages.ts`:
  - `loadPageIndex(tenant)`: cache key `CacheKeys.storefront.pageIndex`, tag `CacheTags.storefrontPages`, ttl 30m, grace 24h.
  - `loadPublishedPage(tenant, id)`: tag `CacheTags.storefrontPage(id)` + `storefrontPages`. Applies slide schedules (factor `applySchedules` to accept a `PageComposition`).
  - Refs are resolved with `resolveRefs`.

### 6.2 Routes

Admin (`start/routes/admin_pages.ts`, owner auth + CSRF, `admin.v1.yaml` tag `Pages`):

| method + path | body / query | response |
|---|---|---|
| `GET /api/v1/admin/pages` | TableView: `q`, `status=all\|published\|draft\|trash`, `sort=updated_at\|title`, `dir`, `page`, `per_page` | `Paginated<AdminPageSummary>` + `meta.counts {all,published,draft,trash}` |
| `GET /api/v1/admin/pages/presets` | | `Resource<AdminPagePreset[]>` |
| `GET /api/v1/admin/pages/slug-check` | `slug`, `page_id?` | `Resource<PageSlugCheck>` |
| `POST /api/v1/admin/pages` | `AdminPageCreate {preset, title:{fa,en?}, slug?}` | 201 `Resource<AdminPage>` |
| `POST /api/v1/admin/pages/recommended` (Should) | | `Resource<{created: AdminPageSummary[]; skipped: string[]}>` |
| `GET /api/v1/admin/pages/{id}` | | `Resource<AdminPage>` |
| `PATCH /api/v1/admin/pages/{id}` | `AdminPageUpdate {title?, slug?, seo?:{fa?,en?:{title?,description?}}, noindex?, og_image_id?}` | `Resource<AdminPage>` |
| `POST /api/v1/admin/pages/{id}/visibility` | `{visible: boolean}` | `Resource<AdminPage>` (same value = no-op) |
| `POST /api/v1/admin/pages/{id}/duplicate` (Should) | | 201 `Resource<AdminPage>` |
| `DELETE /api/v1/admin/pages/{id}` | | 204 (trash) |
| `POST /api/v1/admin/pages/{id}/restore` (Should) | | `Resource<AdminPage>` |
| `DELETE /api/v1/admin/pages/{id}/permanent` (Should) | | 204 (only when trashed, else 409 `E_PAGE_NOT_TRASHED`) |
| `GET /api/v1/admin/pages/{id}/references` (Should) | | `Resource<PageReference[]>` |
| `POST /api/v1/admin/composer/handoff` | `page` also accepts `^page:\d{1,18}$` (must exist, not trashed) | unchanged |

Composer (`start/routes/composer.ts`, `middleware.composerSession()`, `storefront.v1.yaml` like the other composer paths; writes use `composerWriteLimiter`, publish uses `composerPublishLimiter`):

| method + path | body | response |
|---|---|---|
| `GET /api/v1/composer/pages` | | `Resource<ComposerPageSummary[]>` (not trashed) |
| `POST /api/v1/composer/pages` (Should) | `{preset, title}` | 201 `Resource<ComposerPageSummary>` (lock required) |
| `GET /api/v1/composer/pages/{id}/design` | | `Resource<ComposerPageDraft>` |
| `PUT /api/v1/composer/pages/{id}/design` | `{document: PageDocument, revision}` | `Resource<{revision, hash, has_unpublished}>` |
| `POST /api/v1/composer/pages/{id}/design/discard` | `{revision}` | `Resource<ComposerPageDraft>` |
| `POST /api/v1/composer/pages/{id}/publish` | `{revision, note?, design_revision?, publish_at?}` | `Resource<ComposerPagePublishResult>` |
| `DELETE /api/v1/composer/pages/{id}/schedule` (Should) | | 204 |
| `GET /api/v1/composer/pages/{id}/versions` | TableView | `Paginated<ComposerPageVersionSummary>` |
| `GET /api/v1/composer/pages/{id}/versions/{vid}` | | `Resource<ComposerPageVersion>` |
| `POST /api/v1/composer/pages/{id}/versions/{vid}/restore` | `{revision}` | `Resource<ComposerPageDraft>` |

`publish` with `design_revision` publishes the main design draft **and** the page **in one transaction**, which is how the editor ships a page and its footer/theme changes together. With `publish_at` (Should) it stores `scheduled_publish_at` + `scheduled_document` instead of publishing.

Storefront (public, `storefront.v1.yaml`; both added to `LAZY_TENANT_PATHS`):

| method + path | response |
|---|---|
| `GET /api/v1/storefront/pages` | `Resource<StorefrontPageIndex>` |
| `GET /api/v1/storefront/pages/{id}` | `Resource<StorefrontPage>`; 404 when not visible |

### 6.3 Schemas (named components; these names are the SDK contract)

```yaml
LocalizedString: { fa: string, en?: string|null }
AdminPageSummary: { id, slug, url_path /* "/pages/<encoded>" */, title: LocalizedString, status: draft|published, display_status: draft|published|scheduled|trashed, has_unpublished_changes: boolean, noindex, template_key, preset|null, published_at|null, scheduled_publish_at|null, updated_at, deleted_at|null }
AdminPage: AdminPageSummary + { seo: { fa: {title|null, description|null}, en: {…} }, og_image: MediaRef|null, old_slugs: string[], composable: boolean, limits: { max_pages: 200, used: int } }
AdminPagePreset: { key, slug, title: LocalizedString, legal: boolean, recommended: boolean, exists: boolean /* a page with that preset slug exists */ }
AdminPageCreate / AdminPageUpdate: as in the route table
PageSlugCheck: { slug /* normalized */, available: boolean, reason: null|invalid|reserved|taken|history }
PageReference: { surface: design_site|design_page|shop_page, key /* "footer_links" | page key | page id */, section_id|null, label: LocalizedString }
ComposerPageSummary: { id, slug, title: LocalizedString, status, has_unpublished_changes, scheduled_publish_at|null, updated_at }
ComposerPageDraft: { page: ComposerPageSummary & { preset, seo, published_at }, document: PageDocument, revision, hash, published_version_id|null }
ComposerPagePublishResult: { page: ComposerPageSummary, version: ComposerPageVersionSummary|null, design_version_id|null }
ComposerPageVersionSummary / ComposerPageVersion: mirror ComposerDesignVersion* with page_id
PageDocument: { schema: 1, template, page: ComposerPageComposition }   # reuses the existing composition schema
StorefrontPageIndex: { base_url /* shop primary origin */, pages: [{ id, slug, title: LocalizedString, has_en, noindex, published_at }], redirects: { [old_slug]: id } }
StorefrontPage: { id, slug, title: LocalizedString, seo: {fa,en}, noindex, has_en, og_image: MediaRef|null, published_at, document: PageDocument, refs: ComposerRefs }
```

Error codes:
- `E_PAGES_LIMIT` (422), `E_PAGE_SLUG_INVALID` / `E_PAGE_SLUG_TAKEN` (422, VineJS rule errors on `slug`)
- `E_PAGE_NEVER_PUBLISHED` (409), `E_PAGE_NOT_TRASHED` (409)
- `E_PAGE_NOT_PUBLISHABLE` (422 + `issues`), `E_PAGE_TITLE_REQUIRED` (422)
- Plus the existing `E_COMPOSER_*`

Messages go in `resources/lang/{en,fa}/messages.json` under `pages.*`.

### 6.4 Audit

- Admin, through `recordAudit`, `entity_kind: "shop_page"`: `pages.create`, `pages.update`, `pages.rename` (old → new slug), `pages.visibility`, `pages.duplicate`, `pages.trash`, `pages.restore`, `pages.delete`, `pages.create_recommended`.
- Composer, through `auditComposer`, `entity_kind: "shop_page"`: `composer.page.save` (not per autosave: same coalescing as design saves), `composer.page.discard`, `composer.page.publish`, `composer.page.restore`, `composer.page.schedule`, `composer.page.create`.

### 6.5 Cache invalidation

- `CacheTags.storefrontPages(tenant)`, `CacheTags.storefrontPage(tenant, id)`.
- `storefront_revalidate/tags.ts`: kinds `pages` and scoped `page:{id}`.
- `everyStorefrontTag` includes `pages`.
- `CacheInvalidation.pagePublished(tenant, id)`: busts `page:{id}` and `pages` (the index carries `published_at`, which feeds `lastmod`).
- `CacheInvalidation.pagesChanged(tenant, ids)` (meta, slug, visibility, trash, restore, delete, noindex): busts `pages`, each `page:{id}`, and `design` (cached `refs.links`).
- A combined publish also calls `designPublished`.
- All busts happen after commit (`bustAfterCommit`).

### 6.6 Scheduled publish (Should)

- New `PagesPublishJob`, registered in `start/schedules.ts` every minute (`pages-publish`).
- It publishes every page whose `scheduled_publish_at <= now()` from `scheduled_document` (version `source: 'schedule'`), then clears the schedule and busts.
- A tenant-less scan through a definer function, like other control-plane jobs, setting `app.current_tenant` per page.
- Scheduling never needs the lock at run time.

---

## 7. Storefront (`apps/web`)

### 7.1 Routes

- Bazaar: `app/bazaar/[tenant]/[locale]/(shop)/pages/[slug]/{layout,page,loading}.tsx`. The layout's `generateStaticParams → [{ slug: "__shell__" }]`, as in `collections`.
- Default: `app/[locale]/pages/[slug]/page.tsx`, which satisfies `route-parity.test.ts`.
- `pages` is now a real route folder in both trees, so `[...rest]` never sees `/pages/*`.

Page flow (shared helper `lib/content-page/resolve.ts`):
1. `slug = decodePageSlug(params.slug)`.
2. Frame mode (editor context): if `slug` is all digits, load the **draft** by id through `apiEditor` with no-store, render it whatever its status, and skip steps 3–5.
3. `index = await pageIndex(tenant)`. This is cached (`'use cache: remote'`, `cacheLife("shop")`, tags `tagsFor(slug, tenantTag(slug,"pages"))`), bounded (≤ 200 pages + ≤ 2,000 redirects), and is the **only** lookup for unknown slugs.
4. Slug resolution:
   - Current slug → render.
   - Old slug in `redirects`, all-digit id, or a non-canonical encoding of a known slug → `permanentRedirect` to the current localized URL.
   - Anything else → `notFound()`, with **no further fetch and nothing written to Redis**.
5. `page = await publishedPage(tenant, locale, id)`, tags `pages` + `page:{id}`, keyed like `publishedDesign`.
6. Bazaar renders `withPageComposition(publishedDesign, page.document.page)` as the `ResolvedDesign`, then `<Zone page="content" zone="main" …>`. The site footer comes from the layout's `SiteFooter` as on every page.

Lint (`calibra/public-loader-shape`, `calibra/no-request-api-in-cache`) applies to both loaders. Add tag kinds `pages` (`TagKind`) and `page` (`ScopedTagKind`) in `lib/data/public/tags.ts`, plus webhook acceptance.

### 7.2 Metadata, SEO and structured data

`generateMetadata`:
- Title: `seo.title[locale] || "{title} | {shop name}"`.
- Description: `seo.description[locale] || pageExcerpt(doc, locale)`.
- Canonical: self (fa: `/pages/{slug}`; en: `/en/pages/{slug}` when `has_en`, **else canonical → fa URL**).
- `alternates.languages`: fa always; en only when `has_en`.
- `robots: { index: false }` when `noindex`.
- `openGraph.images`: OG image → shop logo (Should).
- en falls back to fa content per the `setting` fallback rule and never 404s.

JSON-LD (Should), from a small `components/seo/json-ld.tsx`:
- `BreadcrumbList` (Home › title) on every page.
- `FAQPage` when `faqEntries` is non-empty.
- `ContactPage` + `Organization.contactPoint` when `contact_details` is present.

Sitemap and robots:
- The proxy matcher additionally admits exactly `/sitemap.xml` and `/robots.txt` and rewrites them to the internal `/_seo/{tenant}/sitemap.xml` and `/_seo/{tenant}/robots.txt` route handlers (template-neutral).
- `_seo` is added to `RESERVED_SEGMENTS`.
- Sitemap: home (fa, plus en) and each published, non-noindex page (fa URL, plus en when `has_en`) with `lastmod = published_at`, absolute on `index.base_url`. Cached with tags `pages` + root.
- robots: `Allow: /`; `Disallow: /cart /checkout /account /login /search /__editor /api /_seo`; `Sitemap: {base_url}/sitemap.xml`.
- `proxy-matcher.test.ts` pins both paths.
- Catalog URLs in the sitemap are Later.

### 7.3 Renderers

- Bazaar: `templates/bazaar/composer/content/sections.tsx` for `page_heading`, `rich_text` (TOC, reading width), `faq`, `contact_details`, `spacer`. Register them in `registry.ts` and add `"content"` to `RENDERED_PAGES` in `registry-pages.ts`, so `registry.test.ts` checks manifest parity.
  - FAQ uses a **Base UI Accordion**. Storefront rule: the bazaar `ui/` wrapper, not shadcn.
  - `rich_text` renders through a template-neutral `lib/content/rich-text.tsx` (`RichDoc → React`, links via `resolveHref`, no `dangerouslySetInnerHTML`).
- Default template: `components/content-page/*` renders `page_heading`, `rich_text`, `faq`, `story`, `cat_text`, `spacer` in pure Tailwind (no Base UI in the default tree: the FAQ is native `<details>`) and **skips** other types. `contact_details` renders only when the shop has a published site design with contact data. This keeps pages working on a shop that moved from bazaar to default.
- Storefront is light-only. RTL uses logical utilities. Digits are localized in fa.
- Shop copy namespaces: `messages/bazaar/{fa,en}/pages.json` (`Pages.updated`, `Pages.toc`, `Pages.faq`, `Pages.contact.*`, `Pages.breadcrumbHome`) and `messages/{fa,en}.json` `ContentPage.*` for the default tree.

### 7.4 Editor integration (`apps/web/src/composer`)

Keep edits to `canvas.tsx`, `frame-bridge.ts`, `section-toolbar.tsx`, `shortcuts/*`, `bazaar/shell/footer.tsx` and `lib/footer.ts` at zero or a minimum (other branches). New code goes in new files.

- **Entry**: `/__editor/start` and `/__editor` accept `page=home|product|listing|page:<id>` (shared `isEditorPage` in `composer/runtime/editor-page.ts` replaces the two `PAGES` arrays).
- **BFF** (`runtime/bff.ts`): add every §6.2 composer pages route. Page `PUT` limit `PAGE_JSON_LIMIT = 220 KB`. Publish/discard/restore 4 KB. Create 2 KB.
- **Page target** (new `state/page-target.ts`):
  - The store gains `pageTarget: { id, revision, hash, hasUnpublished, meta } | null`.
  - When a custom page is open, `doc = withPageComposition(mainDoc, pageDoc.page)` and `page = "content"`, so commands, outline, `frameDelta` and hints run unchanged.
  - The autosaver splits with `splitPageComposition`. It PUTs the page when its composition changed and the main design when theme, site or fixed pages changed. Each part has its own revision and 409 handling.
- **Page switcher** (`shell.tsx` select):
  - Group "Store pages": home, product, listing.
  - Group "Your pages": `GET pages`, each with status dot and unpublished-changes dot.
  - Item "New page…" (Should): a Base UI Dialog with preset + title that calls `POST pages` and switches to the new page.
  - Switching flushes pending saves first and updates `?page=` with `history.replaceState`.
  - Pages show in the switcher only on a composable template.
- **Canvas URL**:
  - Custom page: `/pages/{id}?_cmp=frame` (with the `/en` prefix in en). It is id-based, so renames and draft status don't matter.
  - The frame agent mounts with `page="content"`.
- **Publish UI**:
  - On a custom page the button reads "Publish page".
  - The dialog lists "This page", plus "Site-wide changes (theme, footer)" as a pre-checked checkbox when the main draft has unpublished changes. When checked, the publish sends `design_revision` and both ship atomically.
  - `publishIssues` / `E_PAGE_NOT_PUBLISHABLE` issues are shown as jump-to links.
  - "Publish later" with a Jalali date-time (Should).
- **Versions / history / discard** are scoped to the current target (`versions-ui` takes a `target` prop). Version preview of a page uses `/pages/{id}?_cmp=frame&_cmpv={vid}&_cmpt=page`.
- **Hints** (`editor/hints-ui/collect.ts` passes `contentPage` meta): `empty_page`, `placeholder_left`, `legal_review`, `missing_seo_description` (action: open the admin page settings in a new tab), `path_link_to_page` and `legal_page_not_linked` (Should).
- **Field editors**:
  - `fields/rich-text/` uses **tiptap** (StarterKit limited to h2/h3/p/ul/ol/blockquote/bold/italic + Link with the shared link picker), converted with `richFrom/ToProseMirror`. It is loaded only in the editor chunk; `composer-bundle-check.mjs` guards shopper bundles.
  - `fields/faq-items/` uses the list-row UI from `feat/composer-i18n-fields`, with drag-and-drop reorder.
  - `contact_details` shows a "Edit contact info in the footer" action that selects `footer_contact`.
- **Lock**: unchanged soft lock. The page routes enforce the same lock, and the takeover flow is identical.
- Editor copy: `messages/composer/{fa,en}/sections-content.json` (`composer.sections.{page_heading,rich_text,faq,contact_details,spacer}.*`, `composer.fields.*`) and `editor.json` `composer.pages.*` (switcher groups, new page dialog, publish page, schedule) plus the hint messages.

**New dependency [default — owner may override]**: `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link`, `@tiptap/extension-placeholder` in `apps/web`. They are already in the pnpm catalog and used by `apps/admin`'s rich-text editor, so there is no new package in the repo. Justification: a robust bidi rich-text editing surface that Base UI lacks, confined to the editor chunk. If the owner refuses, the fallback is a block-list editor (one row per block: type select + textarea, bold/italic/links per run omitted).

---

## 8. Admin (`apps/admin`)

- **Sidebar**: new group `onlineStore` (fa «فروشگاه آنلاین», en "Online store") with "Pages" → `/pages`. This extends the `titleKey` union. Copy: `Nav.onlineStore`, `Nav.pages`.
- **List** `app/[locale]/(authenticated)/pages/page.tsx` → `views/pages/list/{pages-list,columns,status-tabs}.tsx`:
  - Coupons pattern: `FillPage` with `DataTable` as a direct child, `useListQuery` TableView, `CountTabs` (All / Published / Drafts / Trash).
  - Columns: title + muted `/pages/{slug}` (`<bdi>`, LTR-safe), status pill (Published / Draft / Scheduled, plus an "Unpublished changes" dot), updated (Jalali in fa).
  - Row actions: Edit in Composer, Settings, View on store (when visible), Duplicate, Move to trash. In the Trash tab: Restore, Delete permanently (`ConfirmDialog`).
  - No ordering column: lists have no manual order.
  - Empty state: "New page" + "Create recommended pages".
  - Non-composable template: a notice explaining Pages are designed in the Composer and need the bazaar template. Existing pages stay listed and manageable; create is disabled.
- **Create** `pages/new`:
  1. Preset gallery: Base UI radio cards from `GET presets`, marking presets that already exist.
  2. Title fa (required) / en.
  3. Slug auto-filled with `normalizePageSlug`, editable, live URL preview and debounced `slug-check`.
  4. Buttons: "Create" (→ settings) and "Create and design", which submits the launch form with `page=page:{id}` to `_blank`.
- **Settings** `pages/[id]` → `views/pages/detail/page-settings.tsx`:
  - Cards: General (titles; slug with the rename notice "The old address will redirect automatically" and the `old_slugs` list), SEO (per-locale title/description with soft counters: title warns > 60; description warns < 70 or > 160; never blocks), a Google-style snippet preview, noindex switch, OG image via the media picker (Should), Visibility, Linked from (Should).
  - Visibility: "Visible on store" switch with `useSettleMutation`, disabled with an explanation when never published.
  - Saving: a discrete Save (react-hook-form). The visibility switch is the only settle-then-persist control.
  - Header actions: Edit in Composer, View, Duplicate, Trash. Trash and unpublish show `references` warnings (Should).
- **Composer launch**: `components/composer/customize-shop.tsx` `DESIGN_PAGES` and `app/api/composer/launch/route.ts` `PAGES` accept `page:<id>` through the shared `isLaunchPage`.
- Data hooks: `lib/queries/pages.ts` (`usePagesList`, `usePage`, `usePagePresets`, `useSlugCheck`, `useCreatePage`, `useUpdatePage`, `usePageVisibility`, `useDuplicatePage`, `useTrashPage`, `useRestorePage`, `useDeletePage`, `useCreateRecommended`, `usePageReferences`), all through `apiGet` / `apiMutate` typed by the SDK admin schemas.
- Copy namespace: `messages/{fa,en}.json` `Pages.*`. Tech terms stay English (`SEO`, `URL`, `slug` shown as «نشانی (slug)»).
- Base UI first, panel-kit primitives, dense design.

---

## 9. Migration plan

1. `1750032000000_create_shop_pages_tables.ts`: tables §2, FKs, indexes, RLS loop. `down()` drops in reverse order.
2. No change to `storefront_designs`, and the design schema stays 2.
3. `composer_handoff_tokens.page varchar(24)` already fits `page:` + 18 digits, so no widening is needed.
4. Existing footer `path` links (`/about`, `/faq`) stay as they are and are fixed through the `path_link_to_page` hint. There is no silent data rewrite.
5. OpenAPI (`admin.v1.yaml`, `storefront.v1.yaml` + `paths/pages/*`, `paths/composer/pages*`, schemas) → `node ace check:api-docs` → `pnpm --filter @calibra/sdk codegen`.

---

## 10. Test plan

- **API Japa**:
  - `tests/functional/pages/admin_pages.spec.ts`: CRUD, no-op PATCH (no audit), slug normalization (Arabic ي, ZWNJ, digits), invalid / reserved / numeric slugs, taken + history conflict, rename history cap, rename-back, the 200 limit, visibility 409, trash, restore, permanent delete frees slugs, duplicate, recommended bundle idempotence, non-composable 409, audit rows.
  - `tests/functional/composer/pages.spec.ts`: lock required, stale revision 409, too-large 413, invalid 422, `duplicate_id` against site ids, same-hash save no-op, publish refuses empty / placeholder / no fa title, first publish sets status, combined publish is atomic (failure rolls both back), versions + restore, handoff `page:<id>` (foreign tenant id rejected), schedule (Should).
  - `tests/functional/storefront/pages.spec.ts`: index + page cold miss, warm hit, bust after publish / rename / visibility / trash, design bust on rename, 404 for draft / trashed / foreign tenant, `assertAgainstApiSpec()`, and lazy-tenant hit/miss in `listing_performance.spec.ts`.
  - The RLS guard covers the new tables automatically. Links: `links.spec.ts` gets `shop_page` search, suggest, resolve and lookup. Revalidate unit tests cover the `pages` and `page:{id}` kinds.
- **Composer (vitest)**:
  - `core/page.test.ts`: validate, normalize, `publishIssues`, `pageExcerpt`, `faqEntries`, with/split round-trip, `content_page_in_design`.
  - `core/rich.test.ts`: plain-text enforcement, limits, ProseMirror round-trip, links.
  - `templates/bazaar/content.test.ts`: every preset validates, every preset with `⟦` is unpublishable, no `hero` on content.
- **Links**: `page-slug.test.ts` (normalize / valid / nextFree / encode-decode) and resolve / parse tests for `shop_page`.
- **Web**:
  - `registry.test.ts` (content renderers), `route-parity.test.ts`, `proxy-matcher.test.ts` (sitemap / robots)
  - `lib/content-page/resolve.test.ts`: current / old / id / unknown / non-canonical slug
  - `revalidate.test.ts`, `bff.test.ts` (new routes and limits), `rich-text` renderer test (no HTML injection), sitemap builder test
- **Admin**: `fill-pages.test.ts` picks up the list. Add slug-field and launch-page validator tests.
- **Probes**:
  - `cache-probe.mjs`: `/pages/<slug>` hit / miss / bust; unknown slug never reaches Redis.
  - `shell-probe.mjs`: page publish cross-instance bust; rename busts footer link.
  - `composer-flow.mjs`: admin → create → design → publish → shopper.
  - `composer-editor.mjs`: switcher lists custom pages.
  - `composer-bundle-check.mjs`: no tiptap or editor bytes on `/pages/*`.

---

## 11. Work breakdown: three build workstreams

Merge order: **CORE first** (branch `feat/pages-core`). ADMIN (`feat/pages-admin`) and STOREFRONT+EDITOR (`feat/pages-web`) branch from CORE's **contracts commit** and run in parallel. All three are rebased onto `integration/dashboard`.

### CORE: `apps/api`, `packages/composer`, `packages/links`, `packages/sdk`

**C1 (contracts commit, land first):**
- links: `shop_page` kind type, registry entry, `page-slug.ts` exports (§5).
- composer: `core/page.ts` types and function signatures, field kinds `rich_text` / `faq_items` + `RichDoc` types, `ContentPageDefinition` / `PagePreset`, `CONTENT_PAGE`, the bazaar `contentPage` manifest with new section **definitions** (settings, limits, message keys), widened `pages` on reused sections, presets.
- api: migration, OpenAPI for every §6.2 route and §6.3 schema, SDK codegen.

Behaviour may be stubbed in C1. Signatures, schemas and message keys may not change afterwards without notice to the other two streams.

**C2:** all API behaviour (§6), validators, link kind server side, cache tags + revalidation kinds (API side), scheduled job (Should), footer `postal_code` (Should, additive setting in `bazaar/footer.ts` only), and the Japa / vitest suites. CORE also adds the API-side tag kinds to the web `tags.ts` constants. This is a two-line pure change, so STOREFRONT's webhook acceptance tests compile.

### ADMIN: `apps/admin`

Everything in §8 against the SDK admin schemas `AdminPageSummary`, `AdminPage`, `AdminPagePreset`, `AdminPageCreate`, `AdminPageUpdate`, `PageSlugCheck`, `PageReference`; `normalizePageSlug` / `isValidPageSlug` / `encodePageSlug` from `@calibra/links`; handoff `page:<id>`; namespaces `Nav.onlineStore`, `Nav.pages`, `Pages.*`, `LinkPicker.kinds.shop_page`.

ADMIN does not touch `apps/web`, the API or any package.

### STOREFRONT + EDITOR: `apps/web`

Everything in §7 against:
- SDK storefront schemas `StorefrontPageIndex`, `StorefrontPage`, `ComposerPageSummary`, `ComposerPageDraft`, `ComposerPagePublishResult`, `ComposerPageVersion*`, `PageDocument`
- package exports `CONTENT_PAGE`, `withPageComposition`, `splitPageComposition`, `normalizePageDocument`, `publishIssues`, `pageExcerpt`, `faqEntries`, `richPlainText`, `richFromProseMirror`, `richToProseMirror`, the `RichDoc` / `FaqItem` types, `decodePageSlug` / `encodePageSlug`
- web tag kinds `pages` / `page`
- namespaces `messages/composer/*/sections-content.json`, `editor.json composer.pages.*`, `links.json kinds.shop_page`, `messages/bazaar/*/pages.json`, `ContentPage.*`

STOREFRONT does not touch the API or packages. A needed contract change goes back to CORE.

### Docs each stream updates

CORE: `packages/composer/AGENTS.md`, `packages/links/AGENTS.md` (the new kind), `apps/api/AGENTS.md` (pages tables, routes, tags). ADMIN: `apps/admin/AGENTS.md` (Pages surface). STOREFRONT: `apps/web/AGENTS.md` (route, cache, the "No shop pages yet" gap removed), `docs/composer.md` (content page kind, page target), `docs/performance.md` §8.5 (tags `pages`, `page:{id}`), and this file's status.

### Shared done-gate (each stream)

`pnpm run lint && pnpm run format && pnpm run typecheck`, unit tests for web / admin / platform / composer / lint / links, `pnpm run build`, Japa, `node ace check:api-docs`, `pnpm --filter @calibra/sdk codegen:check`.
