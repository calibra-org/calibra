# Pages: implementation spec (v1, revision 2)

Status: **decided; built** (CORE on `feat/pages-core`, ADMIN on `feat/pages-admin`, STOREFRONT + EDITOR on `feat/pages-web`). Storefront deviations: the `rich_text` field is written in place on the canvas with tiptap (approved; `composer.md` "Rich text, written in place"), and the model gained a section divider (`{ t: "hr" }`); JSON-LD lives in `components/seo/json-ld.ts` (written without JSX so its escaping is unit-tested); the SEO handlers are `app/internal/seo/[tenant]/{sitemap,robots}/route.ts`; the "Open in admin" action of the trashed-page notice is left out (the editor does not know the admin origin). Defaults the owner could reasonably change are marked **[default, owner may override]**. Open product questions for the owner are marked **[owner decision]**. Everything else is final for v1. Read this with [`composer.md`](composer.md) and [`performance.md`](performance.md). The review log at the end records every finding from the adversarial review and whether it was accepted.

Pages are content pages that merchants make themselves: About, Contact, FAQ, Terms, Privacy, Returns, Shipping, campaign landing pages, and anything else. A page is a first-class, tenant-scoped entity with its own URL, title, SEO, visibility and history. Its **body is composed in the Composer**. The home page stays the Composer's `home` design, and Pages never replace it.

---

## 1. Product scope

### Must (v1 ships with these)

1. A `shop_pages` entity with:
   - a title (fa required, en optional);
   - one slug per page (Latin or Persian);
   - an SEO title and description per locale;
   - `noindex`;
   - a `visible` flag, plus a derived display status (§2.6);
   - soft trash.
2. A Composer body per page, with its own draft, its own revision and hash, its own **per-page publish**, an append-only version history, and restore.
3. A public route `/pages/{slug}` (`/en/pages/{slug}`) in **both** route trees. Slug resolution happens **in the proxy**, before any render or cache (§7.1):
   - Old slugs and `/pages/{id}` get a real `301` with a bounded `Cache-Control` and point at the current slug.
   - Unknown slugs get a real `404` and nothing reaches the shared cache.
4. A new link kind `shop_page` in `@calibra/links`. It is id-based, so it survives renames, and the picker can search it in the admin and in the Composer.
5. New content sections: `page_heading`, `rich_text` (structured, no HTML), `faq`, `contact_details` and `spacer`. A curated set of existing bazaar sections can be reused.
6. Starter presets: Blank, About, Contact, FAQ, Terms, Privacy, Returns, Shipping and Landing. fa copy is always seeded; en copy is seeded only when the owner gives an en title.
7. Admin:
   - a sidebar entry;
   - a fill-height list with status tabs and search;
   - a create flow (preset → title → slug);
   - a settings page (title, slug, SEO, noindex, visibility);
   - an "Edit in Composer" launch;
   - Trash with Restore and Delete permanently;
   - a "Linked from" list.
8. Composer:
   - The page switcher lists custom pages, with search.
   - The editor edits a page document alongside the site design.
   - Publish, discard and versions work per page.
   - Page hints: empty page, placeholders left, missing SEO description, legal review.
9. Metadata: title and description defaults, a self-canonical, hreflang and `noindex`. `/sitemap.xml` lists the home page plus published, indexable pages. `/robots.txt` is served too.
10. Publish rules. A page cannot be published:
    - while it is empty;
    - while it contains preset placeholders in a locale it has a title in;
    - without a fa title.
11. Referential safety:
    - Trashing a linked page never breaks a save anywhere. Its links render hidden and the editor warns.
    - A page that is still linked cannot be deleted permanently.

### Should (build these in v1 after the Musts, in this order)

1. Duplicate page.
2. A "Create recommended pages" bundle (About, Contact, Terms, Privacy, Returns and Shipping, created as drafts).
3. OG image.
4. JSON-LD (`BreadcrumbList`, `FAQPage`, `ContactPage`).
5. A warning that lists references before trash or hide.
6. Composer hints:
   - one that rebinds legacy `path` links (`/about`, `/faq`) to page links;
   - one that flags a published legal or contact page the footer does not link to.
7. Create a page from the editor.
8. Scheduled publish.

### Later (explicit non-goals for v1)

- **Header navigation menus.** The bazaar `header` is a locked zone, and no menu model exists in the API or the composer. In v1 the footer is how owners link to pages. The `legal_page_not_linked` hint and the admin's "Add it to your footer" tip after the first publish (§8) make that path obvious. A site-scope header-links section or a menu model is the first item after v1.
- Page hierarchy and nested URLs.
- Private, password-protected or members-only pages.
- Scheduled unpublish and expiry.
- Live-linked shared templates and synced sections.
- Metaobject-style dynamic pages.
- Short URLs at the root (`/about`).
- A contact form with an inbox.
- Custom HTML, CSS and embeds (iframes).
- A generic URL-redirect manager.
- Page limits per plan.
- Automatic purge of the trash.
- Catalog entries in the sitemap.
- Slugs per locale.
- A "front page = a page" setting.
- Meilisearch indexing of pages.
- Composer editing of page bodies on templates that cannot be composed (see §1.1).

### 1.1 Default-template shops **[owner decision]**

Aurora, mehr and kasra use the `default` template, which cannot be composed. In v1 they **cannot create pages**, and that includes the About, Contact and Terms pages eNamad expects. The admin shows a notice that explains this (§8).

- Pages created while a shop was on bazaar keep rendering after the shop switches to default (§7.3).
- The alternative the owner may choose is a text-only body, edited in the admin with the same `rich_text` and `faq_items` data and rendered by the default tree's renderers. That alternative is **not built** unless the owner asks for it. The data model already allows it, because `template_key` is per page.

---

## 2. Data model (API, Postgres)

There is one migration, `apps/api/database/migrations/1750032000000_create_shop_pages_tables.ts`. All four tables:

- carry `tenant_id` with the GUC default;
- use the **same ENABLE + FORCE RLS loop and `tenant_isolation` policy** as `1750014000000_create_composer_tables.ts`, with `PREDICATE` copied verbatim. `rls_isolation.spec.ts` then covers them automatically.

The names use the `shop_page` prefix, because `page` is already the link kind for built-in pages and a Composer concept.

**Cross-tenant foreign keys.** Postgres checks foreign keys without RLS, so a bare FK would accept another shop's id. Two rules follow:

- Every child table references its page through a **composite** FK: `(tenant_id, page_id) → shop_pages(tenant_id, id)`. To make that possible, `shop_pages` has `unique (tenant_id, id)`.
- Any id a client sends (`og_image_id`, link ids inside documents) is resolved through an RLS-scoped lookup before it is written: `RefResolver.media`, and `Media.query()` under the tenant scope. An id from another tenant gets 422 `E_PAGE_MEDIA_NOT_FOUND`.

### 2.1 `shop_pages`

| column | type | notes |
|---|---|---|
| `id` | bigint identity PK | |
| `tenant_id` | bigint not null | GUC default, FK `tenants`, cascade |
| `slug` | varchar(160) not null | The current slug, stored **decoded and normalized** (§2.5). Mirrors the current row in `shop_page_slugs`. |
| `visible` | boolean not null default false | The owner's "Visible on store" choice |
| `template_key` | varchar(32) not null | The template the body was composed for (`bazaar`) |
| `preset` | varchar(32) null | The preset the page was created from. Drives the `legal_review` hint. |
| `noindex` | boolean not null default false | |
| `og_image_id` | bigint null | FK `media(id)` on delete set null (Should). Validated through a scoped lookup. |
| `draft` | jsonb not null | The page document (§4.1) |
| `draft_revision` | integer not null default 1 | Optimistic concurrency (409 `E_COMPOSER_STALE`) |
| `draft_hash` | char(64) not null | `documentHash(draft)` |
| `published_version_id` | bigint null | FK `shop_page_versions(id)` on delete set null, added once that table exists |
| `published_at` | timestamptz null | When the live version was published (sitemap `lastmod`, "last updated") |
| `scheduled_publish_at` | timestamptz null | Should (§6.6) |
| `scheduled_document` | jsonb null | Snapshot taken when the publish is scheduled. **Admin and composer only, never in a public payload.** |
| `scheduled_by` | bigint null | user id |
| `deleted_at` | timestamptz null | trash |
| `created_by`, `updated_by` | bigint null | user ids |
| `created_at`, `updated_at` | timestamptz | |

Constraints and indexes:
- `unique (tenant_id, slug)`
- `unique (tenant_id, id)`
- index `(tenant_id, deleted_at, updated_at desc)`
- partial index `(scheduled_publish_at) where scheduled_publish_at is not null`

A page is **live** (visible to shoppers) **iff** `visible AND published_version_id IS NOT NULL AND deleted_at IS NULL`.

### 2.2 `shop_page_translations`

Columns: `(id, tenant_id, page_id, locale varchar(5) check in ('fa','en'), title varchar(120) not null, seo_title varchar(120) null, seo_description varchar(320) null, created_at, updated_at)`.

- `unique (page_id, locale)`, and the composite FK on `(tenant_id, page_id)` with cascade.
- A `fa` row always exists (a service rule).
- A page "has en" when its `en` row has a title that is not empty.

### 2.3 `shop_page_slugs` (current and old slugs, which drive redirects)

Columns: `(id, tenant_id, page_id, slug varchar(160) not null, created_at)`.

- **`unique (tenant_id, slug)`**, index `(page_id)`, and the composite FK with cascade.
- Every slug a page has ever had, **including the current one**, is a row. The unique index makes slugs unique per tenant across live, trashed and historical pages, and the database enforces it.
- A redirect maps an `old slug → page id`, never slug → slug, so the server can never produce chains or loops. Renaming back to an old slug of the same page reuses its row.
- Browsers cache a 301 forever unless told otherwise, so every slug redirect carries `Cache-Control: public, max-age=86400` (§7.1). A visitor who saw `about → company` and then `company → about` loops for at most one day, not forever.
- No other page can take a slug that is held in history. History is capped at **10 old slugs per page**. Renaming past the cap deletes the oldest old row, which frees that slug.
- Permanent delete cascades and frees every slug of the page. Trash frees nothing.
- **Races.** Two concurrent creates or renames to the same slug both pass the pre-check. The service catches the unique violation (`23505` on either unique index) and maps it to 422 `E_PAGE_SLUG_TAKEN`, never a 500.

### 2.4 `shop_page_versions`

Columns: `(id, tenant_id, page_id, number integer not null, document jsonb not null, document_hash char(64) not null, source varchar(16) check in ('publish','restore','schedule'), restored_from_id bigint null, note varchar(200) null, published_by bigint null, created_at)`.

- `unique (page_id, number)`, and the composite FK with cascade.
- Append-only, with the same semantics as `storefront_design_versions`.
- Only the **body** is versioned. Meta (title, slug, SEO) is not.

### 2.5 Slug rules (shared code in `@calibra/links`, §5)

`normalizePageSlug(input)`:
1. **NFKC**, which folds Arabic presentation forms (U+FB50–FDFF, U+FE70–FEFF) and full-width Latin into their base letters. Then Arabic ي/ك → Persian ی/ک. Then drop harakat (U+064B–U+065F, U+0670) and tatweel (U+0640).
2. Persian and Arabic-Indic digits → ASCII.
3. Latin → lowercase.
4. ZWNJ (U+200C), whitespace and any character outside `SLUG_CHAR` become `-`. This covers U+061C ALM, U+0600–0605, bidi controls and punctuation. Then collapse runs of `-` and trim leading and trailing `-`.
5. Truncate to 80 characters, at a `-` boundary when possible.

`SLUG_CHAR` is ASCII `a-z0-9` plus **Persian letters only**, listed as explicit code points rather than `\p{Script=Arabic}` (which matches ALM, format characters and presentation forms): U+0621–U+063A, U+0641–U+064A, U+067E, U+0686, U+0698, U+06A9, U+06AF, U+06CC, U+06C0. U+0643 and U+064A stay in the class for input but never survive step 1.

`isValidPageSlug(slug)` holds when all of these hold:
- `slug === normalizePageSlug(slug)`;
- it is 1–80 characters long;
- it **contains at least one letter**, because all-digit paths are reserved for the stable `/pages/{id}` URL;
- it is not in `RESERVED_PAGE_SLUGS = ["new", "index"]`. The `/pages/` prefix rules out collisions with system routes, so the denylist stays this small (the `__shell__` build placeholder never normalizes to a slug, and the route takes ids only).

Auto-slug from the title: `normalizePageSlug(title.en)` when an en title exists, else `normalizePageSlug(title.fa)`, which gives a Persian slug. Presets carry short Latin slugs (`about`, `contact`, `faq`, `terms`, `privacy`, `returns`, `shipping`). When a slug is taken, `nextFreeSlug(base, taken)` appends `-2`, `-3`, … and **first truncates `base`** so that the result stays ≤ 80 characters.

### 2.6 Lifecycle and display status

```
create (preset) ──► draft ──publish (Composer)──► published ◄──► hidden (admin "Visible" off)
                       │                              │              │
                       └──────── trash ───────────────┴──────────────┴──► trashed ──restore──► previous state
                                                                             └── delete permanently (only when unreferenced) ──► gone
```

`display_status` is derived in one helper. It is shown in the admin list, the switcher and the publish dialog:

| condition (first match wins) | display status | fa / en copy |
|---|---|---|
| `deleted_at` set | `trashed` | سطل زباله / Trash |
| `scheduled_publish_at` set | `scheduled` | زمان‌بندی‌شده / Scheduled |
| no `published_version_id` | `draft` | پیش‌نویس / Draft (never published) |
| `visible = false` | `hidden` | پنهان / Hidden |
| otherwise | `published` | منتشرشده / Published |

- Visibility and **has unpublished changes** (`draft_hash ≠ the live version's hash`) are independent. The Composer publishes the body, and the admin toggles visibility.
- Turning admin "Visible on store" on requires a `published_version_id`. Without one the API answers 409 `E_PAGE_NEVER_PUBLISHED`.
- The **first** Composer publish of a page sets `visible = true`.
- Publishing a `hidden` page leaves it hidden unless the request carries `show: true`. The editor's publish dialog says "This page is hidden on your store" and offers **"Publish and show"** as the primary action (§7.4).
- Hiding a page keeps its versions. Showing it again serves the last version.
- Trashed pages:
  - return 404 (not 410);
  - are hidden from the Composer list and from the picker's search;
  - resolve as **unpublished** links (§5.2), so saves never break.
- **Permanent delete** is allowed only when the page is trashed (409 `E_PAGE_NOT_TRASHED`) **and** nothing references it (409 `E_PAGE_REFERENCED` with `{ references }`). References are the main design's draft and published documents, plus every other page's draft and live version (§6.1 `references`).
- **Duplicate** (Should):
  - copies the **current draft** with fresh section ids;
  - sets the title to `"{title} (کپی)"` / `"{title} (copy)"` and the slug to `nextFreeSlug(slug)`;
  - clears the SEO title and description and copies `noindex`;
  - starts never published, with no versions.
- **Limit**: at most **200 pages per shop**, trashed ones included (`MAX_SHOP_PAGES`). Over the limit the API answers 422 `E_PAGES_LIMIT`. **[default, owner may override]** A limit per plan is Later.

---

## 3. Where the body lives: one document per page

**Decision: option C from the codemap.** The page row holds its own draft, and `shop_page_versions` holds its snapshots. Pages do **not** go into `storefront_designs`.

Reasons against dynamic keys inside the one design document:
- Publish would become all-or-nothing: publishing the FAQ would also ship half-finished theme edits.
- Pages would share the 256 KB budget and the 300 KB autosave body.
- Every shopper request would download the body of every page, because `resolveDesign` runs on every page.
- One `design` tag would bust everything.
- Status, scheduling, trash and history per page would duplicate the document's own state.

Why C rather than a generalized `storefront_designs.document_key`: the entity owns its body, so deleting the page cascades its history, and queries stay simple.

Consequences:
- Theme and the site scope (the footer) come from the **main design** at render time. A page shows the footer by listing the site `FOOTER_ZONE`, like every other page.
- There is one editor **lock** per tenant × template, as today. Every page write calls `requireLock(ctx, template)`. Admin meta edits (title, slug, SEO, visibility) do not touch the body and need no lock.
- Section ids must be unique within the page **and** against the main design's site section ids, because the editor merges them in one view. The API validates the page against the site ids of the current main draft. A collision returns 422 `E_COMPOSER_INVALID` with issue `duplicate_id`, and the editor regenerates the id.
- **Refs are merged too.** The render path and the editor build one `ResolvedDesign` whose `refs` are `mergeRefs(design.refs, page.refs)`: media, collections, categories and links keyed by `refKey`, with the page winning on conflict. `mergeRefs` is exported from `@calibra/composer`. Without the merge, page images and links would render empty.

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
export function validatePageDesign(raw: unknown, manifest: TemplateManifest, refs: RefResolver, opts?: { reservedIds?: ReadonlySet<string>; tolerateMissingLinks?: ReadonlySet<string> }): Promise<ValidationResult<PageDocument>>;
export function normalizePageDocument(raw: unknown, manifest: TemplateManifest): PageDocument; // read path, never throws, no clock
export function publishIssues(doc: PageDocument, manifest: TemplateManifest, locales: readonly TextLocale[]): Issue[];      // page_empty, placeholder_left (only in `locales`)
export function pageExcerpt(doc: PageDocument, locale: TextLocale, max = 155): string;
export function faqEntries(doc: PageDocument, locale: TextLocale): { q: string; a: string }[];
export function withPageComposition(design: DesignDocument, page: PageComposition): DesignDocument; // pages[CONTENT_PAGE] = page
export function splitPageComposition(design: DesignDocument): { design: DesignDocument; page: PageComposition | null };
export function mergeRefs(design: ResolvedRefs, page: ResolvedRefs): ResolvedRefs;
export function linkRefKeys(doc: DesignDocument | PageDocument): Set<string>;   // every link refKey in a document
export function hasScheduledSlides(doc: PageDocument): boolean;
```

- `validatePageDocument` wraps the existing `walkScope` with `ScopeSpec { key: "content", path: ["page"], zones, settings, maxSections }`. Page documents use the limits in `manifest.contentPage.limits`.
- `walk()` for the **main** document gains the issue `content_page_in_design` when `pages.content` is present, so a merged editor document can never be stored as the main design.
- **Missing links never block saves.** `validateDesign` and `validatePageDesign` take `tolerateMissingLinks`: refKeys already present in the **stored** draft. A `link_not_found` for one of them is downgraded to the warning `link_missing`. Only refs that are **new** in this write are errors. The API passes `linkRefKeys(storedDraft)` on every PUT, for both the main design and pages. In normal use this only matters after a race, because permanent delete refuses referenced pages and trashed pages resolve as unpublished (§5.2). It also covers any other entity kind deleted under a draft.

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
    composition(locales: readonly TextLocale[]): PageComposition;   // fresh ids every call; copy only for `locales`
}
```

- `PageDefinition.sample` gains `"content"`.
- `pageDefinitionOf(manifest, key)` returns `manifest.contentPage` for `CONTENT_PAGE`, so `applyCommand`, `canApply`, `findSection`, `pageView` and hints work unchanged on a merged document.
- **Limits per scope.** `core/ops.ts` `scopeMax` reads `pageLimits(manifest, page)`: `contentPage.limits.maxSectionsPerPage` (40) for `CONTENT_PAGE`, `manifest.limits.maxSectionsPerPage` (25) otherwise, and site limits for site zones. Every other place that reads `manifest.limits` goes through the same helper, so the editor and the API agree.
- `defaultDesign`, `walk` and `upgradeDocument` keep iterating over `manifest.pages` only, so fixed pages are untouched. **The design schema stays 2, and no design data migration is needed.**
- Bazaar content page zones, in order:
  1. `main`: `locked: false`, `min: 0`, accepts the sections in §4.3.
  2. The site `FOOTER_ZONE` (`site: true`), through the existing `withFooter`.
- Page settings: none in v1.
- Page hints:
  - `empty_page` (warning);
  - `legal_review` (info, an editor-only disclaimer when the page's preset is legal);
  - `missing_seo_description` (info).
- `PageHintContext` gains the optional `contentPage?: { title: LocalizedText; seoDescription: LocalizedText; preset: string | null; displayStatus }`.

### 4.3 Sections on content pages

**New** (`templates/bazaar/content.ts`, group `content` unless noted):

| type | settings | notes |
|---|---|---|
| `page_heading` | `title` text (empty ⇒ the page title), `intro` textarea (≤ 400, `maxNewlines: 4`), `align` segmented start/center, `show_updated` toggle ("Last updated {date}" from `published_at`, Jalali in fa) | `maxPerPage: 1` |
| `rich_text` | `body` **rich_text** field, `toc` toggle (an automatic table of contents from h2), `width` (the existing width field) | The workhorse for policies |
| `faq` | `title` text, `items` **faq_items** field (≤ 40), `open_first` toggle | Emits `FAQPage` JSON-LD (Should) |
| `contact_details` | `title` text; toggles `show_phones`, `show_email`, `show_address`, `show_hours`, `show_social`; `note` textarea (complaints route, anti-phishing line); `map_link` link; `map_image` image | See "one source of truth" below. No iframes. Group `trust`. `maxPerPage: 1` |
| `spacer` | `size` segmented sm/md/lg, `line` toggle | |

`contact_details` keeps one source of truth:
- Phones, email, hours and social come from the site `footer_contact` and `footer_social` settings of the resolved design.
- **The address and postcode come from the shop's General settings** `store_address` (`address_1`, `address_2`, `city`, `state`, `postcode`). The API exposes them on the page payload as `business_address` **only when the published body has a shown `contact_details` section with "Show address" on** (`pageShowsAddress`), so a page that does not show the address never publishes it; General settings writes bust `pagerefs` (§6.5).
- The footer gains no postcode setting. eNamad's postcode lives in General settings.

**Reused**: these sections add `"content"` to `pages[]` **and** `"main"` to `zones[]`, and the `main` zone lists them in `accepts`. `walkSection` checks `definition.zones`, so all three changes are needed:
- `image_banner`, `story` (image + text), `cat_text` (title + body + CTA);
- `collection_rail`, `category_rail`, `category_spotlight`;
- `service_badges`, `trust_strip`, `brands`;
- `deals_rail`, `newest_rail`, `best_sellers`, `top_rated`.

Notes on reuse:
- `cat_text` keeps its `listing` zones and adds `main`. Its renderer lives in `LISTING_RENDERERS`, so the content registry (§7.3) **spreads the needed entries from `LISTING_RENDERERS` and `BAZAAR_RENDERERS`**, not from one of them.
- Before C1 is tagged, CORE checks that the `cat_text` renderer reads no category context, and STOREFRONT confirms it in W1. If it does read category context, `cat_text` is dropped from the list and from the presets, and the About and Landing presets use `story` instead.
- Every preset is validated by a test (§10), so a section a preset uses but `main` does not accept fails CI.

**Not allowed**:
- `hero`, `promo_tiles`, `banner_pair`: legacy placements.
- `pdp_*` and the `cat_*` landing built-ins (other than `cat_text`): they need a product or a category.
- Footer blocks: they belong to the site scope only.

### 4.4 New field kinds (`core/fields.ts`, `core/rich.ts`)

```ts
interface RichTextField extends FieldBase { kind: "rich_text"; maxBlocks: number /*200*/; maxChars: number /*20_000 per locale*/ }
interface FaqItemsField extends FieldBase { kind: "faq_items"; max: number /*40*/; maxAnswerNewlines: number /*20*/ }

type RichMark = "b" | "i";
interface RichRun { text: string; marks?: RichMark[]; link?: LinkValue }
type RichBlock =
    | { t: "h2" | "h3"; text: string }
    | { t: "p" | "quote"; runs: RichRun[] }
    | { t: "ul" | "ol"; items: RichRun[][] };
interface RichDoc { v: 1; blocks: RichBlock[] }
type LocalizedRich = Partial<Record<TextLocale, RichDoc>>;   // stored value of a rich_text field
interface FaqItem { id: string; q: LocalizedText /*≤200, single line*/; a: LocalizedText /*≤2000, multi-line, ≤20 newlines*/ }
```

**No markup is ever stored.** Text is checked by **two** rules:
- Heading `text`, FAQ `q` and FAQ `a` go through `checkPlainText`. FAQ `a` is called with `{ multiline: true, maxNewlines: 20 }`, so a long answer is not refused after five lines.
- **Run text** goes through a new `checkRichRun` in `core/text.ts`. It refuses HTML-looking input (`<` followed by a letter, `/` or `!`), control characters and bidi controls, exactly like `checkPlainText`, but it **does not trim, collapse spaces or touch newlines**. The spaces at run edges are part of the text: `"Hello "` + bold `"world"` stays `"Hello world"`.
  - Newlines are refused inside runs (one paragraph is one block).
  - Empty runs are dropped, adjacent runs with the same marks and link are merged, and the block's leading and trailing whitespace is trimmed **at block level only**.
  - Length counts against `maxChars` per locale.

Other rules:
- Links are ordinary `LinkValue`s, validated and resolved like any link field. Their refs join `refs.links`, so they survive renames.
- Heading anchors are derived at render (`h-{index}`) and never stored.
- Exports:
  - `richPlainText(doc)` for excerpts and search;
  - `richFromProseMirror(json)` and `richToProseMirror(doc)`: pure JSON converters for the editor (no tiptap import), with round-trip tests that cover spaces at run edges.
- New issue codes:
  - validation: `rich_text_invalid`, `rich_text_too_long`, `faq_too_many`, `faq_item_invalid`;
  - publish only: `page_empty`, `placeholder_left`;
  - `content_page_in_design`;
  - the warning `link_missing`;
  - `duplicate_id` already exists.
- **Localized-field abstraction.** `core/i18n.ts` comes from `feat/composer-i18n-fields`.
  - If that branch has landed in CORE's base, CORE registers `rich_text` (one entry per locale, whole document) and `faq_items` (per item, q and a) with `translatableTexts` / `missingLocales`.
  - If not, CORE leaves a `TODO(pages)` with the exact registration, and STOREFRONT adds it when it rebases after the branch lands.

### 4.5 Placeholders (eNamad: nothing fake may ship)

- Preset copy marks text the merchant must replace with `⟦…⟧` (U+27E6/U+27E7), for example `⟦نام فروشگاه⟧`.
- `publishIssues(doc, manifest, locales)` returns `placeholder_left`, with the section path and the **locale**, while any text **in one of `locales`** contains `⟦`.
  - The API passes `fa` plus `en` **only when the page has an en title**.
  - An owner who works only in Persian is never blocked by English copy they cannot see. Presets seed en copy only when an en title is given at create, so in the normal case there is no en copy at all.
- **Publishing is refused** while `placeholder_left` remains, so placeholders never reach shoppers.
- The editor hint `placeholder_left` (warning, `open_field` action) lists each placeholder. The jump-link **switches the editor's text locale** to the issue's locale before it opens the field, which works with the one-language-at-a-time editor from `feat/composer-i18n-fields`.
- Guidance and legal disclaimers are hints, never stored text.

### 4.6 Presets (fa copy, plus en copy when there is an en title; `templates/bazaar/content-presets.ts`)

| key | slug | sections |
|---|---|---|
| blank | from title | `page_heading` |
| about | `about` | `page_heading`, `story` (our story), `rich_text` (what we sell and for whom), `service_badges` (why us: original goods, 7-working-day return, fast shipping, support), `contact_details` (identity), `cat_text` (CTA to the catalog) |
| contact | `contact` | `page_heading`, `contact_details` (hours; a note with the complaints route and an anti-phishing line), `faq` (3 short items: order tracking, returns, complaints) |
| faq | `faq` | `page_heading`, then `faq` ×5 grouped by stage (ordering & account, payment, shipping, returns & warranty, authenticity) |
| terms | `terms` | `page_heading` (`show_updated`), then `rich_text` (`toc` on) following the outline in research §7.4: definitions; acceptance; orders, stock and price changes; prices and costs in toman; payment; shipping; cancellation and returns (≥ 7 working days); warranty; IP; liability; complaints (shop → eNamad → Ecunion → Consumer Protection Org → courts); changes |
| privacy | `privacy` | `page_heading` (`show_updated`), `rich_text` (`toc`) |
| returns | `returns` | `page_heading` (`show_updated`), then `rich_text` (`toc`): the window "حداقل ۷ روز کاری", how to request, conditions, legal exceptions only, wrong or defective item (the shop pays), refund method and timing |
| shipping | `shipping` | `page_heading`, `rich_text` (methods, costs, times, tracking, checks on delivery), `service_badges` |
| landing | from title | `image_banner`, `collection_rail`, `deals_rail`, `faq`, `cat_text` |

- The recommended bundle is about, contact, terms, privacy, returns and shipping.
- The copy lives in the package as data, because it becomes the merchant's stored content.
- Legal copy is structure plus `⟦…⟧` blanks, never finished legal text.

---

## 5. Links (`@calibra/links` + API `services/links`)

### 5.1 Kind

- `LinkKindMap.shop_page: { id: number }`, added to `ENTITY_KINDS`, with a `linkKey` case (`refKey("shop_page", id)`).
- Registry entry in the existing `pages` group. `entityDefinition` already encodes the slug, and `parse.ts` already decodes path segments, so **neither callback encodes or decodes again**:

```ts
shop_page: entityDefinition("shop_page", {
    group: "pages", icon: "file-text",
    url: (encodedSlug) => `/pages/${encodedSlug}`,
    stable: (id) => `/pages/${id}`,
    fromPath: (p) => { const v = segmentAfter(p, "pages"); return v ? idOrLookup("shop_page", normalizePageSlug(v)) : null; },
})
```

- `TEMPLATE_PROFILES`: both templates serve `/pages/{slug}`.
- Exports from `src/page-slug.ts`, used by the API (VineJS rule), the admin (live form feedback) and the web (proxy resolution):
  - `normalizePageSlug`, `isValidPageSlug`, `nextFreeSlug`;
  - `pageSlugPath(slug)`, which gives the encoded `/pages/…` path for the admin's URL preview and the proxy's redirect `Location` (one `encodeURIComponent` per segment);
  - `PAGE_SLUG_MAX = 80`, `RESERVED_PAGE_SLUGS`, `PAGES_SEGMENT = "pages"`;
  - `PAGE_ID_PATTERN = /^[1-9]\d{0,17}$/`.
- There is no `encodePageSlug` / `decodePageSlug` pair: one place encodes, and the proxy decodes once (§7.1).

### 5.2 Server (`app/services/links/link_kinds.ts`)

`SERVER_LINK_KINDS.shop_page`:
- `search`: `tokenClauses` + `foldSql` over the translation titles and the slug. Trashed pages are excluded.
- `suggest`: the 8 most recently updated pages that are not trashed.
- `resolve`: **returns trashed pages too**, with `published: false`. `published` is true only when the page is live (§2.1). The label is the title in the request locale.
- `lookup`: a slug or old slug → id.
- `SUGGEST_LIMITS.shop_page = 8`.

`linkStates` therefore gives `link_unpublished` (a warning) for pages that are never published, hidden or trashed. `link_not_found` (an error, and only for new refs, §4.1) is given only for ids that do not exist, which permanent delete cannot cause while references exist.

### 5.3 Rendering and degradation

- `resolveHref` builds `/pages/{encoded slug}` from `refs.links`, which is cached in the published design, the page payload and the banner payloads.
- **One rule for every kind, as the registry contract says** (`href → null` hides the link): a link to a page that is not live is **not rendered**.
  - A footer column skips the row.
  - A CTA, banner or rich-text run renders its text without an anchor, because that text is the section's own copy.
  - Nothing links to a 404.
- Link resolution depends on slug, title and liveness. A change to any of them calls `CacheInvalidation.pagesChanged(tenant, ids, { linkAffecting: true })`, which busts `design`, `banners` and `pagerefs` (§6.5).

### 5.4 Wiring

- **Surfaces that can link to pages in v1**: the footer link columns, the CTAs of `cat_text` and `story`, the slides of `image_banner`, the admin merchandising banners, and rich-text runs. All of them already use link fields or the `LinkValue` resolver, so the picker's new "Pages" results make them able to link pages with no work per surface.
- **There are no header menus** (the header is a locked zone and no menu model exists; see Later). Owners reach the footer through the hints below and the admin tip (§8).
- Picker copy:
  - web: `messages/composer/{fa,en}/links.json` `kinds.shop_page`;
  - admin: `LinkPicker.kinds.shop_page`.
  - The icon maps in both `describe` modules gain `file-text`.
- **Legacy links** (Should, hint-based, no data rewrite). The Composer hint `path_link_to_page` fires on a link field that holds a `path` link whose href is `/pages/{slug}`, `/{slug}` or a preset slug (`/about`, `/faq`) matching an existing page. Its action rebinds the link to `{kind:"shop_page", id}`.
- Hint `legal_page_not_linked` (Should): a published legal or contact page that no site-scope link points at gets a hint on `footer_links`. It is computed on the client from the main document and the page list.
- "Create page '{query}'" inside the picker is Later.

---

## 6. API (`apps/api`)

### 6.1 Models and services

- Models: `ShopPage`, `ShopPageTranslation`, `ShopPageSlug` and `ShopPageVersion`, tenant-scoped through `start/tenant_scope`. `ShopPage.displayStatus` implements §2.6.
- `app/services/pages/page_service.ts`:
  - `create(preset, title, slug?)` seeds the composition for `['fa']` or `['fa','en']`.
  - `update(meta)` detects no-ops: the same values give 200 with no audit and no bust. It returns a `changes` set (`slug`, `title`, `seo`, `noindex`, `og_image`) that drives invalidation.
  - `rename(slug)` writes the slug rows and enforces the history cap, under `FOR UPDATE` on the page row. A unique violation maps to `E_PAGE_SLUG_TAKEN`.
  - `setVisible`, `trash`, `restore`, `destroy` (refuses when trashed is false or references exist), `duplicate`, `createRecommended`.
  - `references(id)` is a Must, because `destroy` needs it. It runs `jsonb_path_exists(document, '$.** ? (@.kind == "shop_page" && @.id == $id)')` over the main design draft and published version, and over every other page's draft and live version. It returns `PageReference[]`.
  - `og_image_id` is resolved through the RLS-scoped media lookup before it is written.
- `app/services/pages/page_design_service.ts` mirrors `design_service.ts`:
  - `loadPageDraft(…, lock)`.
  - `assertRevision` (`base_revision`).
  - `validateSubmitted`: 413 `E_COMPOSER_TOO_LARGE` or 422 `E_COMPOSER_INVALID`. It passes `reservedIds` (the site ids of the main draft) and `tolerateMissingLinks = linkRefKeys(stored draft)`.
  - `writeDraft`: the same hash is a no-op.
  - `publishPage`:
    - refuses with 422 `E_PAGE_NOT_PUBLISHABLE` and `{ issues }` when `publishIssues` reports any (for the page's title locales);
    - refuses with 422 `E_PAGE_TITLE_REQUIRED` when the fa title is empty;
    - is a no-op when the hash equals the live version's;
    - otherwise creates a new version. The first publish sets `visible`, and `show: true` sets it too. It then busts.
  - `discard`, and `restoreVersion` (same semantics as `versions_controller.restore`).
  - Every composer page write on a trashed page answers 409 `E_PAGE_TRASHED`. A missing id answers 404 `E_PAGE_NOT_FOUND`.
- `design_service.ts` (main design) also passes `tolerateMissingLinks = linkRefKeys(stored draft)` on PUT. This is a one-line change, and it fixes the same failure for any deleted entity.
- Creating a page requires a composable template (`composableTemplate`), else 409 `E_COMPOSER_NOT_COMPOSABLE`. Reading, meta edits, visibility, trash, restore and delete work on any template.
- **Published reads** live in `app/services/pages/published_pages.ts`. Each one has a `CacheKeys.storefront.*` key, ttl 30 min and grace 24 h:

  | loader | content | tags |
  |---|---|---|
  | `loadPageIndex(tenant)` | `{ pages: [{id, slug}], redirects: {old_slug: id} }`, **live pages only** (a redirect to a hidden or trashed page is left out) | `storefrontPageIndex` |
  | `loadPublishedPage(tenant, id)` | the payload of a **live** page, or `null` | `storefrontPage(id)` + `storefrontPageRefs` |
  | `loadPageSitemap(tenant)` | `{ base_url, entries: [{slug, has_en, lastmod}] }`, live and indexable pages | `storefrontSitemap` |

  - The page payload applies slide schedules (`applySchedules` is generalized to take a `PageComposition`), resolves refs with `resolveRefs`, and adds `business_address` from General settings.
  - **A `null` is never cached.** The controller looks the id up in the cached index first and answers 404 without a page query when the id is not there. Enumerating ids therefore costs one cached index read each, and the public limiter applies.
- **Public payloads never contain** `draft`, `draft_hash`, `scheduled_document`, `scheduled_by`, `created_by` or `updated_by`. The storefront transformer is an allowlist, and a Japa test asserts the key set.

### 6.2 Routes

Admin (`start/routes/admin_pages.ts`, owner auth + CSRF, `admin.v1.yaml` tag `Admin / Pages`):

| method + path | body / query | response |
|---|---|---|
| `GET /api/v1/admin/pages` | TableView: `q`, `status=all\|published\|hidden\|draft\|trash`, `sort=updated_at\|title`, `dir`, `page`, `per_page` | `Paginated<AdminPageSummary>` |
| `GET /api/v1/admin/pages/counts` | | `Resource<AdminPageCounts>` (the `coupons-counts` pattern) |
| `GET /api/v1/admin/pages/presets` | | `Resource<AdminPagePreset[]>` |
| `GET /api/v1/admin/pages/slug-check` | `slug`, `page_id?` | `Resource<PageSlugCheck>` |
| `POST /api/v1/admin/pages` | `AdminPageCreate` | 201 `Resource<AdminPage>` |
| `POST /api/v1/admin/pages/recommended` (Should) | | `Resource<AdminPageRecommendedResult>` |
| `GET /api/v1/admin/pages/{id}` | | `Resource<AdminPage>` |
| `PATCH /api/v1/admin/pages/{id}` | `AdminPageUpdate` | `Resource<AdminPage>` |
| `POST /api/v1/admin/pages/{id}/visibility` | `AdminPageVisibility {visible}` | `Resource<AdminPage>` (the same value is a no-op) |
| `POST /api/v1/admin/pages/{id}/duplicate` (Should) | | 201 `Resource<AdminPage>` |
| `DELETE /api/v1/admin/pages/{id}` | | 204 (trash) |
| `POST /api/v1/admin/pages/{id}/restore` | | `Resource<AdminPage>` |
| `DELETE /api/v1/admin/pages/{id}/permanent` | | 204; 409 `E_PAGE_NOT_TRASHED` / `E_PAGE_REFERENCED` (+ `references`) |
| `GET /api/v1/admin/pages/{id}/references` | | `Resource<PageReference[]>` |
| `POST /api/v1/admin/pages/bulk` | `AdminPageBulk {action: trash\|restore\|hide\|show\|delete\|duplicate, ids (1–100, distinct)}` | `Resource<AdminPageBulkResult>`: one `AdminPageBulkItem {id, ok, changed, code, message, references, page}` per id. Each page runs its single-page rules in its own savepoint with the same audit row (`bulk: true`); a refusal is reported per page, never all-or-nothing; another shop's id is `E_PAGE_NOT_FOUND`; one bust for every changed page. No bulk publish |
| `POST /api/v1/admin/composer/handoff` | `page` also accepts `^page:[1-9]\d{0,17}$` (the page must exist and not be trashed) | unchanged |

Composer (`start/routes/composer.ts`, `middleware.composerSession()`, in `storefront.v1.yaml` like the other composer paths; writes use `composerWriteLimiter` and publish uses `composerPublishLimiter`):

| method + path | body | response |
|---|---|---|
| `GET /api/v1/composer/pages` | | `Resource<ComposerPageSummary[]>` (not trashed) |
| `POST /api/v1/composer/pages` (Should) | `ComposerPageCreate {preset, title}` | 201 `Resource<ComposerPageSummary>` (lock required) |
| `GET /api/v1/composer/pages/{id}/design` | | `Resource<ComposerPageDraft>` |
| `PUT /api/v1/composer/pages/{id}/design` | `ComposerPageDraftWrite {document: PageDocument, base_revision}` | `Resource<ComposerPageSaveResult>` |
| `POST /api/v1/composer/pages/{id}/design/discard` | `{base_revision}` | `Resource<ComposerPageDraft>` |
| `POST /api/v1/composer/pages/{id}/publish` | `ComposerPagePublish {base_revision, note?, show?, design_base_revision?, publish_at?}` | `Resource<ComposerPagePublishResult>` |
| `DELETE /api/v1/composer/pages/{id}/schedule` (Should) | | 204 |
| `GET /api/v1/composer/pages/{id}/versions` | TableView | `Paginated<ComposerPageVersion>` |
| `GET /api/v1/composer/pages/{id}/versions/{vid}` | | `Resource<ComposerPageVersionDetail>` |
| `POST /api/v1/composer/pages/{id}/versions/{vid}/restore` | `{base_revision}` | `Resource<ComposerPageDraft>` |

- With `design_base_revision`, `publish` publishes the main design draft **and** the page **in one transaction**. That is how the editor ships a page together with its footer and theme changes.
- With `publish_at` (Should), it stores `scheduled_publish_at` + `scheduled_document` instead of publishing.
- The page writes are added to the unload `beacon` route set the main design already uses (§7.4).

Storefront (public, `storefront.v1.yaml`; all three are added to `LAZY_TENANT_PATHS`):

| method + path | response |
|---|---|
| `GET /api/v1/storefront/pages/index` | `Resource<StorefrontPageIndex>` |
| `GET /api/v1/storefront/pages/sitemap` | `Resource<StorefrontPageSitemap>` |
| `GET /api/v1/storefront/pages/{id}` | `Resource<StorefrontPage>`; 404 when the page is not live (not cached, see §6.1) |

### 6.3 Schemas (named components; these names are the SDK contract)

New schemas reuse the existing component names: `ComposerLocalizedText`, `ComposerMediaRef`, `ComposerResolvedRefs`, `PageComposition`, `DesignVersion` / `DesignVersionDetail` (as the shape to mirror) and `ComposerIssue`.

```yaml
# admin.v1.yaml
AdminPageSummary: { id, slug, url_path /* pageSlugPath(slug) */, title: ComposerLocalizedText, visible: boolean, display_status: draft|published|hidden|scheduled|trashed, has_unpublished_changes: boolean, noindex, template_key, preset|null, published_at|null, scheduled_publish_at|null, updated_at, deleted_at|null }
AdminPage: AdminPageSummary + { seo: { fa: {title|null, description|null}, en: {…} }, og_image: ComposerMediaRef|null, old_slugs: string[], composable: boolean, limits: { max_pages: 200, used: int } }
AdminPageCounts: { all, published, hidden, draft, trash }
AdminPagePreset: { key, slug, title: ComposerLocalizedText, legal: boolean, recommended: boolean, exists: boolean /* a page with the preset's slug exists */ }
AdminPageCreate: { preset, title: { fa: string, en?: string|null }, slug?: string }
AdminPageUpdate: { title?: {fa?, en?}, slug?, seo?: { fa?: {title?, description?}, en?: {…} }, noindex?, og_image_id?: int|null }
AdminPageVisibility: { visible: boolean }
AdminPageRecommendedResult: { created: AdminPageSummary[], skipped: string[] }
PageSlugCheck: { slug /* normalized */, available: boolean, reason: null|invalid|reserved|taken|history }
PageReference: { surface: design_draft|design_published|page_draft|page_published, page_id: int|null, page_key: string|null /* "footer" scope or fixed page key */, section_id: string|null, label: ComposerLocalizedText }

# storefront.v1.yaml (composer)
ComposerPageSummary: { id, slug, title: ComposerLocalizedText, visible, display_status, has_unpublished_changes, scheduled_publish_at|null, updated_at }
ComposerPageCreate: { preset, title: { fa: string, en?: string|null } }
ComposerPageDraft: { page: ComposerPageSummary & { preset, seo, published_at }, document: PageDocument, refs: ComposerResolvedRefs, revision, hash, published_version_id|null }
ComposerPageDraftWrite: { document: PageDocument, base_revision: int }
ComposerPageSaveResult: { revision, hash, has_unpublished_changes, warnings: ComposerIssue[] }
ComposerPagePublish: { base_revision: int, note?: string, show?: boolean, design_base_revision?: int, publish_at?: date-time }
ComposerPagePublishResult: { page: ComposerPageSummary, version: ComposerPageVersion|null, design_version_id: int|null }
ComposerPageVersion / ComposerPageVersionDetail: mirror DesignVersion / DesignVersionDetail, plus page_id
PageDocument: { schema: 1, template, page: PageComposition }

# storefront.v1.yaml (public)
StorefrontPageIndex: { pages: [{ id, slug }], redirects: { [old_slug]: id } }
StorefrontPageSitemap: { base_url /* the shop's primary origin */, entries: [{ slug, has_en, lastmod }] }
StorefrontPage: { id, slug, title: ComposerLocalizedText, seo: {fa, en}, noindex, has_en, og_image: ComposerMediaRef|null, published_at, business_address: StorefrontBusinessAddress|null, document: PageDocument, refs: ComposerResolvedRefs }
StorefrontBusinessAddress: { address_1|null, address_2|null, city|null, state|null, postcode|null }
```

Error codes:
- `E_PAGES_LIMIT` (422); `E_PAGE_SLUG_INVALID` and `E_PAGE_SLUG_TAKEN` (422, VineJS rule errors on `slug`, including the mapped unique-violation race); `E_PAGE_MEDIA_NOT_FOUND` (422).
- `E_PAGE_NEVER_PUBLISHED`, `E_PAGE_NOT_TRASHED`, `E_PAGE_REFERENCED` and `E_PAGE_TRASHED` (409).
- `E_PAGE_NOT_FOUND` (404).
- `E_PAGE_NOT_PUBLISHABLE` (422 + `issues`) and `E_PAGE_TITLE_REQUIRED` (422).
- The existing `E_COMPOSER_*` codes.

Messages go in `resources/lang/{en,fa}/messages.json` under `pages.*`.

### 6.4 Audit

- Admin, through `recordAudit` with `entity_kind: "shop_page"`: `pages.create`, `pages.update`, `pages.rename` (old → new slug), `pages.visibility`, `pages.duplicate`, `pages.trash`, `pages.restore`, `pages.delete`, `pages.create_recommended`.
- Composer, through `auditComposer` with `entity_kind: "shop_page"`: `composer.page.save` (not on every autosave: it uses the same coalescing as design saves), `composer.page.discard`, `composer.page.publish`, `composer.page.restore`, `composer.page.schedule`, `composer.page.create`.

### 6.5 Cache invalidation

New API tags, `CacheTags.*`, mirrored as web tag kinds:

| API tag | web kind | carried by | meaning |
|---|---|---|---|
| `storefrontPageIndex` | `pages` | the index (API cache + proxy cache) | slug or liveness of any page |
| `storefrontPage(id)` | `page:{id}` (scoped) | one page's payload and route shell | that page's body or meta |
| `storefrontPageRefs` | `pagerefs` | every page payload | the refs embedded in page bodies (taxonomy, collections, media, linked pages, General settings address) |
| `storefrontSitemap` | `sitemap` | the sitemap loader | `lastmod`, indexability |

**No page payload or page shell carries `pages`.** A route shell renders only `publishedPage(id)` (the proxy already resolved the slug, §7.1), so publishing page A never busts page B.

Helpers (all busts run after commit through `bustAfterCommit`):

| event | busts |
|---|---|
| `pagePublished(id)` (publish, restore, scheduled run) | `page:{id}`, `sitemap`; plus `pages` + design-link tags when the publish changed liveness (first publish, `show: true`) |
| `pagesChanged(ids, changes)`: SEO or `noindex` only | `page:{id}`, `sitemap` |
| `pagesChanged`, with `linkAffecting` (slug, title, visibility, trash, restore, delete, create) | `page:{id}`, `pages`, `sitemap`, **`design`, `banners`, `pagerefs`** |
| `designPublished` | unchanged; a combined publish also calls `pagePublished` |
| **`taxonomyChanged`, `collectionsChanged`, and every other helper that busts `design` because of embedded refs** | also `pagerefs` (one shared `refsChanged(tenant)` helper, so a future helper cannot miss it) |
| `bannersChanged` | unchanged (banner payloads resolve page links, which is why `pagesChanged` busts `banners`) |
| General settings `store_address` write | `pagerefs` |

- `storefront_revalidate/tags.ts`: kinds `pages`, `pagerefs`, `sitemap`, and scoped `page:{id}`. `everyStorefrontTag` includes them.
- **Slide windows.** `storefront_revalidate/boundaries.ts` gains a second `jsonb_path_exists_tz` scan over `shop_pages p join shop_page_versions v on v.id = p.published_version_id where p.visible and p.deleted_at is null`, reading `p.id`, and adds `page:{id}`. It uses the same `postgres_admin` connection and the same `$.**` path as the design scan.

### 6.6 Scheduled publish (Should)

- A new `PagesPublishJob` runs every minute from `start/schedules.ts` (`pages-publish`).
- It reads due rows (`scheduled_publish_at <= now()`) across tenants through the **`postgres_admin` connection**, as `boundaries.ts` does. It then publishes each page **inside `withJobTenantContext("shop_pages", page.id, …)` (`#jobs/with_job_tenant_context`)**, the pattern of `run_export_job.ts`, from `scheduled_document` (version `source: 'schedule'`), clears the schedule and calls `pagePublished`.
- Scheduling never needs the lock at run time.

---

## 7. Storefront (`apps/web`)

### 7.1 Routes and slug resolution in the proxy

**Why the proxy.** `(shop)/loading.tsx` wraps every bazaar page in a Suspense shell. Once that shell has streamed, a `permanentRedirect` or `notFound()` thrown in the page cannot set the HTTP status: the visitor gets a 200 with a client-side redirect. The existing product id → slug redirect is a 307 for the same reason. The proxy runs before any render, so it gives real status codes, and nothing it answers is ever written to the route cache.

Proxy step (`lib/content-page/proxy-pages.ts`, called from `proxy.ts` after tenant resolution and next-intl, before `buildTemplateRewrite`). It runs only when the first segment after the locale is `pages` and there is exactly one more segment:

1. `raw` = that segment, percent-decoded **once** (on failure → 404).
2. **Composer frame** (`x-calibra-composer: frame` set by the proxy itself, the existing rules): if `raw` matches `PAGE_ID_PATTERN`, rewrite to the internal `/pages/{id}`. The route validates the editor session and renders the draft. Without a valid session the route renders the **live** version or 404, never a draft. Nothing else happens in frame mode.
3. `index` = the page index for the tenant, from an in-process cache (60 s, at most 1 entry per tenant, 200 tenants LRU) that is dropped by a `t:{slug}:pages` or `t:{slug}` bust, with the same mechanism as the tenant lookup cache. On a miss, `GET /storefront/pages/index`. On an outage with nothing cached the proxy answers 503 with `Retry-After: 30`. A stale entry may serve for up to 24 h.
4. Resolution, **exact matches only**:
   - `raw` equals a current slug → rewrite to the internal `/pages/{id}` (the visitor's URL is unchanged).
   - `raw` equals a key of `redirects`, or `raw` matches `PAGE_ID_PATTERN` and that id is in `index.pages` → **301** to the localized `pageSlugPath(current slug)`, with `Cache-Control: public, max-age=86400`. Query strings are dropped, except `_cmp*`, which never reach here.
   - Anything else (case variants, punctuation, other percent encodings, leading zeros, Persian digits, unknown slugs) → rewrite to the template's not-found path (`RESERVED_NOT_FOUND_SEGMENT`), which renders the template 404 with **status 404**. It is never cached in Redis: not-found renders stay local, as today.
   - Variants are **not** normalized to a match, so N variants cost 0 shared cache entries and 0 API calls beyond the one cached index.

Routes:
- Bazaar: `app/bazaar/[tenant]/[locale]/(shop)/pages/[id]/{layout,page}.tsx`. There is **no `loading.tsx`**. The `(shop)` loading shell still applies, which is fine, because the route never redirects or 404s for a known id. `generateStaticParams → [{ id: "__shell__" }]`, as in `collections`.
- Default: `app/[locale]/pages/[id]/page.tsx`. `route-parity.test.ts` checks only that bazaar serves every default path (bazaar ⊇ default). The default route exists so pages keep rendering on a shop that moved from bazaar to default (§1.1), not to satisfy that test.
- `pages` is a real route folder in both trees, and the proxy owns `/pages/*`, so `[...rest]` never sees it.

Route flow (shared helper `lib/content-page/load.ts`):
1. `id` comes from params. A non-numeric value or `__shell__` gives empty fixtures.
2. In frame mode with a valid editor session: load the **draft** by id through `apiEditor` with no-store (version preview: `_cmpv` + `_cmpt=page`, see §7.4). Otherwise:
3. `page = await publishedPage(tenant, locale, id)`: `'use cache: remote'`, `cacheLife("shop")`, tags `page:{id}` + `pagerefs`, keyed like `publishedDesign`. `null` (a race with a hide) → `notFound()`, kept local-only as today.
4. Bazaar renders `withPageComposition(publishedDesign, page.document.page)` with `refs = mergeRefs(design.refs, page.refs)` as the `ResolvedDesign`, then `<Zone page="content" zone="main" …>`. The site footer comes from the layout's `SiteFooter`, as on every page.
5. **Locale fallback**: en without `has_en` renders fa content, and the content region gets `lang="fa" dir="rtl"`. The chrome stays en. `has_en` needs an English title **and** English copy in the live version (`shop_page_versions.has_en`, computed with `pageHasLocaleContent` at publish): typing an English title in the admin alone never puts a Persian body on an English URL, canonical or sitemap entry.

- Lint (`calibra/public-loader-shape`, `calibra/no-request-api-in-cache`) applies to the loaders.
- `quota.mjs` additionally keeps status 300–399 route values local-only (`isLocalRender`). The proxy design above produces none of these, but other routes can.

### 7.2 Metadata, SEO and structured data

`generateMetadata` (both layouts already set `title.template: "%s | {shop name}"`):
- Title: `page.title[locale]` (the template adds the shop name once). An SEO title override is `{ absolute: seo.title[locale] }`.
- Description: `seo.description[locale] || pageExcerpt(doc, locale)`.
- Canonical: the page itself (fa: `/pages/{slug}`; en: `/en/pages/{slug}` when `has_en`, **else the canonical is the fa URL**).
- `alternates.languages`: fa always, en only when `has_en`.
- `robots: { index: false }` when `noindex`.
- `openGraph.images`: the OG image, falling back to the shop logo (Should).

JSON-LD (Should) comes from a small `components/seo/json-ld.tsx`, shared by both trees, and is **the only way to emit JSON-LD**:
- It renders `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}/>`, the pattern at `templates/bazaar/views/product.tsx:143`, which the product page then also uses.
- Schemas:
  - `BreadcrumbList` (Home › title) on every page;
  - `FAQPage` when `faqEntries` is not empty;
  - `ContactPage` + `Organization.contactPoint` when `contact_details` is present.
- A test feeds `</script><img src=x onerror=alert(1)>` through a FAQ answer and a `cat_text` title and asserts that the output contains no `</script` and no `<img`.

Sitemap and robots:
- The proxy matcher additionally admits exactly `/sitemap.xml` and `/robots.txt`. The proxy handles them **before next-intl's locale rewrite** and rewrites them to the route handlers `app/internal/seo/[tenant]/sitemap.xml/route.ts` and `.../robots.txt/route.ts`. `app/internal/` is already outside the public surface: the proxy skips it, and Caddy 404s it.
  - A folder starting with `_` would be private in the App Router, so the handlers do not use an `_seo` folder.
  - `RESERVED_SEGMENTS` is **not** changed.
  - The handlers trust the tenant only next to the proxy mark (`lib/tenant/proxy-mark.ts`).
- Sitemap: the home page (fa, plus en) and each entry of `StorefrontPageSitemap` (the fa URL, plus en when `has_en`) with `lastmod`, absolute on `base_url`. It is cached with the `sitemap` tag.
- robots:
  - `Allow: /`;
  - `Disallow:` `/cart`, `/checkout`, `/account`, `/login`, `/search`, `/__editor`, `/api`, and the `/en/…` variant of each localized path (`/en/cart`, `/en/checkout`, `/en/account`, `/en/login`, `/en/search`);
  - `Sitemap: {base_url}/sitemap.xml`.
- `proxy-matcher.test.ts` pins both paths.
- Catalog URLs in the sitemap are Later.

### 7.3 Renderers

- Bazaar: `templates/bazaar/composer/content/sections.tsx` holds `page_heading`, `rich_text` (TOC, reading width), `faq`, `contact_details` and `spacer`.
  - `CONTENT_RENDERERS` = the new ones, plus the reused entries picked from `BAZAAR_RENDERERS` **and `LISTING_RENDERERS`** (`cat_text`).
  - It is registered in `registry.ts`, and `"content"` is added to `RENDERED_PAGES` in `registry-pages.ts`, so `registry.test.ts` checks that renderers match the manifest.
  - The FAQ uses a **Base UI Accordion**, through the bazaar `ui/` wrapper (storefront rule).
  - `rich_text` renders through a template-neutral `lib/content/rich-text.tsx`: `RichDoc → React`, links through `resolveHref`, no `dangerouslySetInnerHTML`, and runs rendered as text nodes (spaces preserved).
  - `contact_details` renders the address from `business_address`.
- Default template: `components/content-page/*` renders `page_heading`, `rich_text`, `faq`, `story`, `cat_text` and `spacer` in pure Tailwind. There is no Base UI in the default tree, so the FAQ is a native `<details>`. It **skips** every other type, `contact_details` included: `resolveDesign` throws for templates without a manifest, and the default tree has no footer settings. This keeps pages working on a shop that moved from bazaar to default.
- The storefront is light-only. RTL uses logical utilities. Digits are localized in fa.
- Shop copy namespaces:
  - `messages/bazaar/{fa,en}/pages.json`: `Pages.updated`, `Pages.toc`, `Pages.faq`, `Pages.contact.*`, `Pages.breadcrumbHome`;
  - `messages/{fa,en}.json` `ContentPage.*` for the default tree.

### 7.4 Editor integration (`apps/web/src/composer`)

Keep edits to `canvas.tsx`, `frame-bridge.ts`, `section-toolbar.tsx`, `shortcuts/*`, `bazaar/shell/footer.tsx`, `lib/footer.ts` and the localized-field files from `feat/composer-i18n-fields` at zero or a minimum, because other branches own them. New code goes in new files.

- **Entry**: `/__editor/start` and `/__editor` accept `page=home|product|listing|page:<id>`. One shared `parseDesignTarget` in **`@calibra/shared/composer-target`** replaces the two `PAGES` arrays in web and the two in admin. It returns `{ kind: "fixed", key } | { kind: "page", id } | null`, and it is a pure helper with tests.
- **BFF** (`runtime/bff.ts`): add every composer pages route in §6.2. The page `PUT` limit is `PAGE_JSON_LIMIT = 220 KB`. Publish, discard and restore get 4 KB. Create gets 2 KB.
- **Page target** (new `state/page-target.ts`):
  - The store gains `pageTarget: { id, revision, hash, hasUnpublished, meta } | null`.
  - When a custom page is open, `doc = withPageComposition(mainDoc, pageDoc.page)`, `refs = mergeRefs(mainRefs, pageRefs)` and `page = "content"`, so commands, the outline, `frameDelta` and hints run unchanged.
  - The autosaver splits the document with `splitPageComposition`. It PUTs the page when its composition changed, and the main design when theme, site or fixed pages changed. Each part has its own revision and its own 409 handling.
  - **Undo history** is keyed per target. Switching pages flushes, then stores the outgoing stack under its target key and restores (or starts) the incoming one. A command recorded on page A can never be replayed onto B.
  - **Unload**: the `beacon` flush covers pending page PUTs as well as the main design.
  - **Trashed or deleted while open**: a write that returns `E_PAGE_TRASHED` or `E_PAGE_NOT_FOUND` stops autosave for that target and shows a blocking notice ("This page was moved to trash / deleted in the admin") with "Back to home page" and, for trash, "Open in admin". Unsaved edits are offered as a JSON download.
- **Page switcher** (`shell.tsx` select → a Base UI Combobox with search once there are more than 8 custom pages):
  - The group "Store pages" holds home, product and listing.
  - The group "Your pages" holds the result of `GET pages`, each with its display-status dot and an unpublished-changes dot.
  - The item "New page…" (Should) opens a Base UI Dialog with preset and title, calls `POST pages` and switches to the new page.
  - Switching flushes pending saves first and updates `?page=` with `history.replaceState`.
  - Pages show in the switcher only on a composable template.
- **Canvas URL**:
  - A custom page loads `/pages/{id}?_cmp=frame`, with the `/en` prefix in en. It is id-based, so renames and draft status don't matter, and the proxy passes it through (§7.1 step 2).
  - The frame agent mounts with `page="content"`.
- **Publish UI**:
  - On a custom page the button reads "Publish page".
  - The dialog lists "This page", and adds "Site-wide changes (theme, footer)" as an **unchecked** checkbox, with the number of pending changes, when the main draft has unpublished changes (an About page publish never ships half-finished footer or theme work by default). When it is checked, the publish sends `design_base_revision`, and both ship atomically. "Publish later" is for the page alone (the API refuses `design_base_revision` with `publish_at`: 422 `E_PAGE_SCHEDULE_WITH_DESIGN`); "show" is kept (`scheduled_show`) and applied when the schedule runs.
  - When the page is `hidden`, the dialog says "This page is hidden on your store". The primary action is **"Publish and show"** (`show: true`), and the secondary one is "Publish, keep hidden".
  - `publishIssues` and `E_PAGE_NOT_PUBLISHABLE` issues show as jump-links that switch the text locale first (§4.5).
  - "Publish later" with a Jalali date and time (Should).
- **Versions, history and discard** are scoped to the current target (`versions-ui` takes a `target` prop). A page version preview is `/pages/{id}?_cmp=frame&_cmpv={vid}&_cmpt=page`. **`proxy.ts` plumbs `_cmpt`** into a new `x-calibra-composer-version-target` header next to `COMPOSER_VERSION_HEADER` (same rules: frame mode, editor cookie, always overwritten, value `page` or empty), and the page route reads the version from `GET composer/pages/{id}/versions/{vid}`.
- **Hints** (`editor/hints-ui/collect.ts` passes the `contentPage` meta):
  - `empty_page`, `placeholder_left`, `legal_review`;
  - `missing_seo_description` (action: open the admin page settings in a new tab);
  - the server's save warnings `link_unpublished` and `link_missing` on the footer and other link fields ("This link points to a hidden or deleted page"), with a "Remove link" action;
  - `path_link_to_page` and `legal_page_not_linked` (Should).
- **Field editors**:
  - `fields/rich-text/` uses **tiptap**: StarterKit limited to h2/h3/p/ul/ol/blockquote/bold/italic, plus Link with the shared link picker, converted with `richFrom/ToProseMirror`. It is loaded only in the editor chunk, and `composer-bundle-check.mjs` guards shopper bundles.
  - `fields/faq-items/` uses the list-row UI from `feat/composer-i18n-fields`, with drag-and-drop reorder. **Fallback if that branch has not landed when W2 starts**: a `SortableList` (the footer fields' existing dnd list) of collapsible rows. Each row holds a question text input and an answer textarea, rendered through the **existing** generic localized-text control the field registry uses today. When the branch lands, the row body is swapped for its list-row component in one follow-up commit. The stored data is identical either way.
  - `contact_details` shows an "Edit contact info in the footer" action that selects `footer_contact`, and an "Edit address in General settings" link to the admin.
- **Lock**: the soft lock is unchanged. The page routes enforce the same lock, and takeover works the same way.
- Editor copy:
  - `messages/composer/{fa,en}/sections-content.json`: `composer.sections.{page_heading,rich_text,faq,contact_details,spacer}.*`, `composer.fields.*`;
  - `editor.json` `composer.pages.*`: switcher groups and search, the new-page dialog, publish page, publish and show, hidden notice, the trashed-while-open notice, schedule;
  - the hint messages.

**New dependency [default, owner may override]**: `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-link` and `@tiptap/extension-placeholder` in `apps/web`.
- They are already in the pnpm catalog and used by `apps/admin`'s rich-text editor, so no new package enters the repo.
- Justification: Base UI has no robust bidi rich-text editing surface, and these packages stay confined to the editor chunk.
- If the owner refuses, the fallback is a block-list editor: one row per block, with a type select and a textarea, and no bold, italic or links within a run.

---

## 8. Admin (`apps/admin`)

- **Sidebar**: a new group `onlineStore` (fa «فروشگاه آنلاین», en "Online store") with "Pages" → `/pages`. This extends the `titleKey` union. Copy: `Nav.onlineStore`, `Nav.pages`.
- **List** `app/[locale]/(authenticated)/pages/page.tsx` → `views/pages/list/{pages-list,columns,status-tabs}.tsx`:
  - It follows the coupons pattern: `FillPage` with `DataTable` as a direct child, `useListQuery` TableView, and `CountTabs` (All / Published / Hidden / Drafts / Trash) fed by `GET pages/counts`.
  - Columns:
    - title, with a muted `url_path` in `<bdi>` so it stays LTR-safe;
    - a status pill for `display_status` (Published / Hidden / Draft / Scheduled), plus an "Unpublished changes" dot;
    - updated (Jalali in fa).
  - Row actions: Edit in Composer, Settings, View on store (when published), Duplicate, Move to trash. The Trash tab has Restore, and Delete permanently (`ConfirmDialog`). When the API answers `E_PAGE_REFERENCED`, the dialog lists the references.
  - There is no ordering column, because lists have no manual order.
  - Empty state: "New page" + "Create recommended pages".
  - On a template that cannot be composed: a notice explains that pages are designed in the Composer and need the bazaar template (§1.1). Existing pages stay listed and manageable, but create is disabled.
- **Create** `pages/new`:
  1. Preset gallery: Base UI radio cards from `GET presets`, marking presets that already exist.
  2. Title fa (required) and en (optional, with the hint "Leave empty if your store is Persian only").
  3. Slug: auto-filled with `normalizePageSlug`, editable, with a live URL preview (`pageSlugPath`) and a debounced `slug-check`.
  4. Buttons: "Create" (→ settings) and "Create and design", which submits the launch form with `page=page:{id}` to `_blank`.
- **Settings** `pages/[id]` → `views/pages/detail/page-settings.tsx`. Cards:
  - **General**: the titles, and the slug with the rename notice "The old address will redirect automatically" and the `old_slugs` list.
  - **SEO**: title and description per locale, with soft counters (the title warns above 60; the description warns below 70 or above 160; neither ever blocks), a Google-style snippet preview, and the noindex switch.
  - **OG image**, through the media picker (Should).
  - **Visibility**: a "Visible on store" switch on `useSettleMutation`. It is disabled with an explanation when the page was never published. After the **first** publish, while no footer link points at the page, a tip reads "Add it to your footer so shoppers can find it" with an "Open footer in Composer" action (`page=home`).
  - **Linked from**: `references`.
- **Saving**: a discrete Save (react-hook-form). The visibility switch is the only settle-then-persist control.
- **Header actions**: Edit in Composer, View, Duplicate, Trash. Trash and hide show the `references` warning (Should).
- **Composer launch**: `components/composer/customize-shop.tsx` and `app/api/composer/launch/route.ts` validate `page` through `parseDesignTarget` from `@calibra/shared/composer-target`.
- **Data hooks** in `lib/queries/pages.ts`: `usePagesList`, `usePageCounts`, `usePage`, `usePagePresets`, `useSlugCheck`, `useCreatePage`, `useUpdatePage`, `usePageVisibility`, `useDuplicatePage`, `useTrashPage`, `useRestorePage`, `useDeletePage`, `useCreateRecommended`, `usePageReferences`. All of them go through `apiGet` / `apiMutate` and are typed by the SDK admin schemas.
- **Copy**: the namespace `messages/{fa,en}.json` `Pages.*`. Tech terms stay in English (`SEO`, `URL`; slug is shown as «نشانی (slug)»).
- Base UI first, panel-kit primitives, dense design.

---

## 9. Migration plan

1. `1750032000000_create_shop_pages_tables.ts` creates the tables in §2, with the composite FKs, indexes and the RLS loop. `down()` drops them in reverse order.
2. `storefront_designs` does not change, and the design schema stays 2.
3. `composer_handoff_tokens.page varchar(24)` already fits `page:` + 18 digits, so no widening is needed.
4. Existing footer `path` links (`/about`, `/faq`) stay as they are and are fixed through the `path_link_to_page` hint. No data is rewritten silently.
5. OpenAPI: `admin.v1.yaml`, `storefront.v1.yaml` + `paths/pages/*`, `paths/composer/pages*` and the schemas → `node ace check:api-docs` → `pnpm --filter @calibra/sdk codegen`.

---

## 10. Test plan

### API Japa

`tests/functional/pages/admin_pages.spec.ts`:
- CRUD, and a no-op PATCH (no audit row).
- Slug normalization: Arabic ي, ZWNJ, digits, presentation forms, ALM.
- Invalid, reserved and numeric slugs.
- Taken slugs and history conflicts. **Two concurrent creates with the same slug: one 201, one 422 `E_PAGE_SLUG_TAKEN`, no 500.**
- The rename history cap, and rename-back.
- The 200 limit.
- Visibility: the 409 for a page never published, and `display_status` for every row of §2.6.
- Trash, restore, and duplicate.
- Permanent delete: it frees the slugs, **and it is refused with `E_PAGE_REFERENCED` while the footer links to the page**.
- The recommended bundle is idempotent.
- The 409 on a template that cannot be composed.
- **A foreign-tenant `og_image_id` gives 422.**
- Audit rows.

`tests/functional/composer/pages.spec.ts`:
- Lock required, stale `base_revision` 409, too-large 413, invalid 422.
- `duplicate_id` against site ids; a same-hash save is a no-op.
- Publish refuses an empty page, placeholders and a missing fa title.
- **A page created with an fa title only, from a preset, publishes once its fa placeholders are filled** (no en blocking).
- The first publish sets `visible`. Publishing a hidden page keeps it hidden, and `show: true` shows it.
- A combined publish is atomic: a failure rolls both back.
- Versions and restore.
- Handoff `page:<id>`: a foreign-tenant id is rejected.
- Writes on a trashed page give 409 `E_PAGE_TRASHED`.
- Schedule (Should).
- **Referential safety**:
  - Link a page from `footer_links`, trash it, then PUT the main design and a page that links it: both give **200 with a `link_unpublished` warning**.
  - Remove the page row behind the API's back, then PUT again: **200 with `link_missing`**.
  - Add a **new** link to a missing id: 422.
- **26–40 sections** through the PUT, and the 41st refused.

`tests/functional/storefront/pages.spec.ts`:
- Index, page and sitemap: cold miss, then warm hit.
- **Publishing page A leaves B's cached payload in place.**
- Busts after rename, visibility and trash.
- A taxonomy rename busts `pagerefs`; **a page rename busts `design` and `banners`**; an SEO-only edit busts neither `design` nor `pages`.
- 404 for a draft, a hidden page, a trashed page and a foreign tenant. **A 404 for an id leaves no cache entry.**
- **Public payloads contain no `draft`, `draft_hash` or `scheduled_document`** (key allowlist).
- `assertAgainstApiSpec()`.
- Lazy-tenant hit and miss in `listing_performance.spec.ts`.

Other API tests:
- The RLS guard covers the new tables automatically.
- `links.spec.ts`: `shop_page` search, suggest, resolve (**a trashed page resolves as `published: false`**) and lookup.
- Revalidate unit tests: the `pages`, `pagerefs`, `sitemap` and `page:{id}` kinds.
- **A boundaries test**: a slide window on a live page crossing the minute → `page:{id}`.

### Composer (vitest)

- `core/page.test.ts`: validate, normalize, `publishIssues` (locale filtering), `pageExcerpt`, `faqEntries`, the with/split round-trip, `mergeRefs`, `linkRefKeys`, `content_page_in_design`, `tolerateMissingLinks`.
- `core/ops.test.ts`: **`applyCommand` inserts sections 26–40 on a content page and refuses the 41st, while the home page still stops at 25.**
- `core/rich.test.ts`:
  - `checkRichRun`: HTML-looking input, controls, bidi;
  - **run-edge spaces survive a round trip** (`"Hello "` + bold `"world"`);
  - limits;
  - the ProseMirror round trip;
  - links.
- A FAQ answer with 15 lines validates.
- `templates/bazaar/content.test.ts`:
  - **every preset validates**, `cat_text` included, both for `['fa']` and for `['fa','en']`;
  - every preset with `⟦` cannot be published in fa;
  - there is no `hero` on content pages.

### Links

- `page-slug.test.ts`: normalize, valid, `nextFreeSlug` (it **stays ≤ 80** with a 79-character base), `pageSlugPath`, and **ALM, U+0600–0605 and presentation forms are rejected or folded**.
- Resolve and parse tests for `shop_page`: a **Persian slug href is encoded exactly once** (`/pages/%D8%AF…`, never `%25`), and `fromPath` round-trips it.

### Shared

- `composer-target.test.ts`: `parseDesignTarget` accepts `home`, `product`, `listing` and `page:1`; it refuses `page:0`, `page:01` and 19 digits.

### Web

- `registry.test.ts` (content renderers, `cat_text` from `LISTING_RENDERERS`), `route-parity.test.ts`, `proxy-matcher.test.ts` (sitemap and robots).
- `lib/content-page/proxy-pages.test.ts`:
  - the current slug → rewrite;
  - an old slug and a known id → 301 with `Cache-Control: public, max-age=86400`;
  - case variants, punctuation runs, upper- and lower-case percent hex, `000123`, `۱۲۳` and unknown slugs → the not-found rewrite;
  - frame mode with a valid id → pass-through.
- `revalidate.test.ts`, and `bff.test.ts` (new routes and limits).
- The `rich-text` renderer test: no HTML injection, spaces preserved.
- **The `json-ld` test**: `</script><img>` is escaped.
- The sitemap builder test, and the robots test (the `/en` disallows).
- **A metadata test**: `<title>` is `"{page} | {shop}"`, with no double suffix, and `{ absolute }` for an SEO override.
- The editor state test: undo stacks per target, so switching A → B → undo never touches A.

### Admin

- `fill-pages.test.ts` picks up the list.
- Slug-field tests.

### Probes

- `cache-probe.mjs`:
  - `/pages/<slug>` hit, miss and bust;
  - **100 slug and id variants add 0 Redis keys**;
  - publishing A leaves B a hit.
- **`pages-probe.mjs` (new)**, against `next start`, asserts the **real HTTP status codes and headers**:
  - a current slug → 200;
  - an old slug → 301 with `Cache-Control: public, max-age=86400`;
  - an id → 301;
  - an unknown slug → 404;
  - `/sitemap.xml` and `/robots.txt` → 200 with the right content types;
  - a frame request with **no valid editor session** never renders a draft.
- `shell-probe.mjs`:
  - a page publish busts across instances;
  - a rename busts the footer link;
  - a rename busts the banner link.
- `composer-flow.mjs`: admin → create → design → publish → shopper sees it.
- `composer-editor.mjs`: the switcher lists custom pages, search works, and undo is per page.
- `composer-bundle-check.mjs`: no tiptap or editor bytes on `/pages/*`.

---

## 11. Work breakdown: three build workstreams

Merge order is **CORE first**, on branch `feat/pages-core`. ADMIN (`feat/pages-admin`) and STOREFRONT+EDITOR (`feat/pages-web`) branch from CORE's **contracts commit** and run in parallel. All three are rebased onto `integration/dashboard`.

### CORE: `apps/api`, `packages/composer`, `packages/links`, `packages/sdk`, `packages/shared`

**C1 (the contracts commit, which lands first). All package code here is fully implemented and tested. Only API behaviour may be stubbed.**
- links: the `shop_page` kind type and registry entry (no double encoding, §5.1); `page-slug.ts` complete (`normalizePageSlug`, `isValidPageSlug`, `nextFreeSlug`, `pageSlugPath`, `PAGE_SLUG_MAX`, `RESERVED_PAGE_SLUGS`, `PAGES_SEGMENT`, `PAGE_ID_PATTERN`) with tests.
- shared: `@calibra/shared/composer-target` `parseDesignTarget`, with tests.
- composer, complete with tests:
  - from `core/page.ts`: `CONTENT_PAGE`, `defaultPageDocument`, `validatePageDocument`, `validatePageDesign`, `normalizePageDocument`, `publishIssues`, `pageExcerpt`, `faqEntries`, `withPageComposition`, `splitPageComposition`, `mergeRefs`, `linkRefKeys`, `hasScheduledSlides`;
  - `tolerateMissingLinks` on `validateDesign`;
  - `pageDefinitionOf` → `contentPage`, and per-scope limits in `core/ops.ts`;
  - field kinds `rich_text` / `faq_items`, `checkRichRun`, the `RichDoc` / `FaqItem` types, `richPlainText`, `richFromProseMirror`, `richToProseMirror`;
  - `ContentPageDefinition` / `PagePreset`;
  - the bazaar `contentPage` manifest with the new section definitions (settings, limits, message keys);
  - reused sections widened in `pages` **and** `zones`;
  - the presets (`composition(locales)`), all validated by tests.
- web constants (the only `apps/web` file CORE touches): `lib/data/public/tags.ts` kinds `pages`, `pagerefs`, `sitemap` and the scoped `page`.
- api: the migration, OpenAPI for every route in §6.2 and every schema in §6.3, and SDK codegen.

After C1, signatures, schemas and message keys do not change without notice to the other two streams.

**C2:**
- All API behaviour (§6): services, validators, the referential rules (`references`, `E_PAGE_REFERENCED`, trashed → unpublished, `tolerateMissingLinks` in both design services), unique-violation mapping, the scoped `og_image_id`, `business_address`, the server side of the link kind, the cache tags and helpers in §6.5 (including `refsChanged`, `banners` on page link changes, and General settings → `pagerefs`), the revalidation kinds, the page-version slide sweep, the scheduled job (Should), and the public payload allowlist.
- The Japa and vitest suites in §10 (API, composer, links, shared).

### ADMIN: `apps/admin`

Everything in §8, against:
- the SDK admin schemas `AdminPageSummary`, `AdminPage`, `AdminPageCounts`, `AdminPagePreset`, `AdminPageCreate`, `AdminPageUpdate`, `AdminPageVisibility`, `AdminPageRecommendedResult`, `PageSlugCheck`, `PageReference`, `ComposerLocalizedText`, `ComposerMediaRef`;
- `normalizePageSlug`, `isValidPageSlug`, `pageSlugPath` and `PAGE_SLUG_MAX` from `@calibra/links`;
- `parseDesignTarget` from `@calibra/shared/composer-target`, and the handoff `page:<id>`;
- the error codes `E_PAGE_*` from §6.3;
- the namespaces `Nav.onlineStore`, `Nav.pages`, `Pages.*`, `LinkPicker.kinds.shop_page`.

ADMIN does not touch `apps/web`, the API or any package.

### STOREFRONT + EDITOR: `apps/web`

Everything in §7, in two milestones: **W1** storefront (proxy resolution, routes, renderers, metadata, JSON-LD, sitemap and robots, `quota.mjs`, probes), then **W2** editor. It works against:
- the SDK storefront schemas `StorefrontPageIndex`, `StorefrontPageSitemap`, `StorefrontPage`, `StorefrontBusinessAddress`, `ComposerPageSummary`, `ComposerPageCreate`, `ComposerPageDraft`, `ComposerPageDraftWrite`, `ComposerPageSaveResult`, `ComposerPagePublish`, `ComposerPagePublishResult`, `ComposerPageVersion`, `ComposerPageVersionDetail`, `PageDocument`, `ComposerResolvedRefs`;
- the package exports `CONTENT_PAGE`, `withPageComposition`, `splitPageComposition`, `mergeRefs`, `normalizePageDocument`, `publishIssues`, `pageExcerpt`, `faqEntries`, `richPlainText`, `richFromProseMirror`, `richToProseMirror`, `checkRichRun`, the `RichDoc` / `FaqItem` types, `pageDefinitionOf`;
- from `@calibra/links`: `normalizePageSlug`, `pageSlugPath`, `PAGE_ID_PATTERN`, `PAGES_SEGMENT`;
- `parseDesignTarget` from `@calibra/shared/composer-target`;
- the web tag kinds `pages`, `page`, `pagerefs`, `sitemap` (already in `tags.ts` from C1) plus webhook acceptance;
- the error codes `E_PAGE_TRASHED`, `E_PAGE_NOT_FOUND`, `E_PAGE_NOT_PUBLISHABLE`, `E_PAGE_TITLE_REQUIRED`, `E_COMPOSER_*`;
- the namespaces `messages/composer/*/sections-content.json`, `editor.json composer.pages.*`, `links.json kinds.shop_page`, `messages/bazaar/*/pages.json`, `ContentPage.*`.

The FAQ list-row follows the fallback in §7.4 if `feat/composer-i18n-fields` has not landed. STOREFRONT does not touch the API or the packages. A contract change it needs goes back to CORE.

### Docs each stream updates

- CORE: `packages/composer/AGENTS.md`, `packages/links/AGENTS.md` (the new kind), `packages/shared/AGENTS.md` (`composer-target`), and `apps/api/AGENTS.md` (pages tables, routes, tags, referential rules).
- ADMIN: `apps/admin/AGENTS.md` (the Pages surface).
- STOREFRONT:
  - `apps/web/AGENTS.md`: the proxy page resolution, the route and the cache, and the removal of the "No shop pages yet" gap;
  - `docs/composer.md`: the content page kind and the page target;
  - `docs/performance.md` §8.5: the tags `pages`, `page:{id}`, `pagerefs`, `sitemap`, and the proxy index cache;
  - this file's status.

### Shared done-gate (each stream)

`pnpm run lint && pnpm run format && pnpm run typecheck`; unit tests for web, admin, platform, composer, lint, links and shared; `pnpm run build`; Japa; `node ace check:api-docs`; `pnpm --filter @calibra/sdk codegen:check`.

---

## Review log

Findings from the adversarial review of revision 1, each checked against `d2cc7be2`.

| # | finding | verdict | reason |
|---|---|---|---|
| 1 | Trashing a linked page breaks every autosave | **Accepted** | Trashed pages now resolve as `published:false` (a warning). Permanent delete refuses while references exist. `tolerateMissingLinks` downgrades only refs already stored. Japa covers all three (§2.6, §4.1, §5.2). |
| 2 | Persian slugs double-encoded | **Accepted** | `entityDefinition` and `parse.ts` already encode and decode, so the callbacks use the raw values and `encodePageSlug` / `decodePageSlug` are removed (§5.1). There is a test. |
| 3 | Cache flooding through lenient slug matching | **Accepted** | Exact-match-only resolution moved into the proxy, so variants 404 with no render and no Redis write. `quota.mjs` also keeps 3xx renders local. A 100-variant probe is added (§7.1). |
| 4a | Page payloads stale on taxonomy or collection renames | **Accepted** | New `pagerefs` tag, busted by a shared `refsChanged` helper wherever `design` is busted for refs (§6.5). |
| 4b | Page renames leave banner links stale | **Accepted** | Link-affecting `pagesChanged` busts `banners` (§6.5). |
| 4c | Slide windows on pages are never swept | **Accepted** | `boundaries.ts` also scans live page versions and busts `page:{id}` (§6.5). |
| 5 | JSON-LD XSS | **Accepted** | One `json-ld.tsx` with the `<` escape from `product.tsx:143`, plus a test (§7.2). |
| 6 | No header menus | **Accepted (state the limit)** | Header menus are listed first in Later. v1 is footer-first, with a hint and an admin tip. Building a menu model would double the scope of v1 (§1, §5.4, §8). |
| 7 | Rich-run spaces lost; FAQ answers capped at 5 lines | **Accepted** | New `checkRichRun` with no trim or collapse; FAQ answers get `maxNewlines: 20`; there are round-trip tests (§4.4). |
| 8 | Editor ignores the content limit; `cat_text` zones; `cat_text` renderer location | **Accepted** | Per-scope limits in `ops.ts`, `"main"` added to `zones`, renderers picked from `LISTING_RENDERERS` too (§4.2, §4.3, §7.3). |
| 9 | One publish busts every page | **Accepted** | Payloads and shells carry only `page:{id}` + `pagerefs`. The index is minimal and busted only on slug or liveness changes. The sitemap is a separate loader. `design` is busted only on link-affecting changes (§6.5). |
| 10 | Slug class admits ALM, format characters and presentation forms | **Accepted** | NFKC plus an explicit list of Persian letters, with tests (§2.5). |
| 11 | Cross-tenant FKs; slug races give 500 | **Accepted** | Composite `(tenant_id, page_id)` FKs, a scoped `og_image_id` lookup, and `23505` → `E_PAGE_SLUG_TAKEN` (§2, §2.3). |
| 12 | English placeholders block fa-only owners | **Accepted** | Presets seed en only on request, placeholders are checked only in title locales, and jump-links switch the locale (§4.5). |
| 13 | Status semantics confuse owners | **Accepted** | `visible boolean` plus a derived `display_status` with `hidden`, and "Publish and show" in the dialog (§2.6, §7.4). |
| 14 | Redirect loops; in-stream redirects are not real 301s | **Accepted** | Redirects happen in the proxy (before streaming) with `max-age=86400`, and a probe asserts the real statuses (§2.3, §7.1). |
| 15 | Double shop name in the title | **Accepted** | Plain page title, with `{ absolute }` for overrides, and a test (§7.2). |
| 16 | Wrong schema names, `revision`, inline counts | **Accepted** | The real component names, `base_revision` everywhere, and `GET pages/counts` → `AdminPageCounts`, following `coupons-counts` (§6.2, §6.3). |
| 17 | Workstream holes | **Accepted** | C1 ships all package code complete and tested. `tags.ts` moved to C1. An FAQ list fallback is defined. The target parsing moved to `@calibra/shared/composer-target` (§11, §7.4). |
| 18a | Default-template shops cannot make eNamad pages | **Accepted as an owner decision** | Stated explicitly with the text-only option, which is not built unless the owner chooses it (§1.1). |
| 18b | `contact_details` on default would throw in `resolveDesign` | **Accepted** | The default tree skips `contact_details` (§7.3). |
| 18c | A second postcode contradicts the single source | **Accepted** | The address and postcode come from General settings `store_address` through `business_address`. The footer `postal_code` Should is dropped (§4.3). |
| 19 | `_seo` is not reservable; ordering; `/en` disallows | **Accepted** | Handlers live under `app/internal/seo/…` (`_` folders are private anyway), rewritten before next-intl, `RESERVED_SEGMENTS` untouched, and `/en` disallows added (§7.2). |
| 20 | The scheduled-job pattern does not exist | **Accepted** | The job uses the `postgres_admin` scan plus `withJobTenantContext` (§6.6). |
| 21 | Route-parity rationale wrong | **Accepted** | Reworded: the parity check is one-directional, and the default route exists for template switches (§7.1). |
| 22 | Editor gaps (undo, beacon, trashed while open, `_cmpt`) | **Accepted** | Undo per target, beacon coverage, `E_PAGE_TRASHED` / `E_PAGE_NOT_FOUND` with a notice, and `_cmpt` header plumbing (§7.4). |
| 23 | Refs not merged | **Accepted** | `mergeRefs` is exported and used in render and editor (§3, §4.1). |
| 24 | Unpublished-link rule contradicts the registry | **Accepted** | Follows the registry for all kinds: not live → no link (§5.3). |
| 25 | Public id enumeration | **Accepted** | The API checks the cached index before querying and never caches a `null`. The proxy never forwards unknown ids (§6.1, §7.1). |
| 26 | Undefined edge cases | **Accepted** | Redirects to pages that are not live are left out of the index, `nextFreeSlug` respects 80 characters, the switcher has search, and the en fallback sets `lang="fa" dir="rtl"` (§2.5, §6.1, §7.1, §7.4). |
| T | Missing tests | **Accepted** | Every listed test is in §10, including the public-payload allowlist and frame mode without a session. |
