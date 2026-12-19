# Blog «نوشته‌ها»: reference (v1)

Status: **built.** This is the as-built reference for the shop blog: merchants write posts in the dashboard and shoppers read them on `/blog`. It is the companion of [`pages.md`](pages.md) (content pages) and follows the same mechanics wherever it can: a draft with its own revision and hash, append-only versions, scheduled publish, slug history with real `301`s, soft trash, and slug resolution in the proxy before any render. Read it with [`composer.md`](composer.md) and [`performance.md`](performance.md). Where a rule below names a file, the file's JSDoc is the detailed contract.

The short version of what differs from pages:

- **The body is not a Composer document.** It is a `PostDocument`: a restricted, validated, ProseMirror-shaped JSON tree (`@raayti/composer/post`). It is written in a full-page editor in the dashboard, never in the storefront Composer.
- **Autosave.** The body and the title autosave as a draft (the documented exception to the admin's "nothing writes per keystroke" rule, [`detail-pages.md`](../../admin/docs/detail-pages.md) §1.4). The draft never touches what shoppers see.
- **Staff write, admins publish.** A new capability, `posts.publish` (min role `admin`), guards everything that changes the live blog.
- **Taxonomy.** Hierarchical categories (depth 3, drag-and-drop) and flat tags, each with an archive page.

---

## 1. Scope

### 1.1 What v1 ships

- **Lifecycle.** Draft, scheduled, published, hidden (unpublished after a publish) and trash. Restore from trash; delete permanently only when trashed and unreferenced. A post is **live** when it is visible, published once and not trashed. `ShopPost.displayStatus` derives, first match: trashed → scheduled → draft → hidden → published.
- **Scheduling.** A Jalali date and time in Tehran, at most a year ahead; the `posts-publish` job publishes due posts every minute.
- **Pinned posts.** At most 50. Pin order is drag-and-drop in the list's «سنجاق‌شده» tab, stored as a `pin_position` rank written only by `POST /posts/pins/reorder`.
- **Taxonomy.** Categories nest up to 3 levels, are ordered by drag-and-drop, keep 3 old slugs and have their own SEO and cover. Tags are flat, created inline from the editor, and can be renamed, merged and deleted (no slug history: an old tag URL is a 404).
- **Meta.** Featured image (cover) and an optional OG image, a manual or automatic excerpt (~160 characters of plain text, computed at publish), author (any shop member; publicly only the display name, resolved at publish), slug with history (`POST_SLUG_HISTORY_MAX = 3`, Persian slugs allowed, reserved segments refused), per-post `noindex`, SEO title and description, focus keyword.
- **Versions.** Every publish, restore and scheduled run appends a version (`source` publish / restore / schedule). The admin shows a block-level diff; restore publishes a new version.
- **Bulk.** Trash, restore, delete permanently, publish and unpublish (admin), add a category, add a tag. Per-item results, never all-or-nothing.
- **Editor.** Title on the canvas, then the body: slash menu, «+» inserter and block handle (drag, turn into, duplicate, move, delete), markdown shortcuts, paste from Google Docs / Word / web pages (remote images imported into the media library), Persian typography fixer, focus mode, outline, word count and reading time, shortcut sheet, autosave with a local crash buffer and a conflict banner, SEO panel (search and Telegram previews, a non-blocking checklist), publish dialog with a pre-flight list, versions sheet, and preview on the real storefront in a new tab.
- **Blocks.** Paragraph, H2–H4, lists, quote, divider, image, table, code block, callout (info / tip / warning / danger), video embed (Aparat, YouTube; click to load), gallery (grid or carousel), product card, product grid (hand-picked 2–8 or a collection), button, table-of-contents marker.
- **Storefront** (both templates). `/blog` (pinned hero, category chips in bazaar, card grid, path pagination), the post page, category and tag archives, the RSS feed `/blog/feed.xml` (Persian only), sitemap rows, `BlogPosting` / `CollectionPage` + `BreadcrumbList` JSON-LD.
- **Links.** Link kinds `post` and `post_category` plus the `blog` page key, so footers, menus, banners and post bodies link the blog through the picker.
- **MCP.** `posts_list`, `post_create`, `post_taxonomy_list`, and `draft_get` / `draft_update` with a `{ post_id }` target. Publishing is never a tool.
- **Demo content.** `dev:demo-posts` seeds Volta's blog on staging ([`apps/api/AGENTS.md`](../../api/AGENTS.md) "Demo posts").

### 1.2 Later (deliberately not in v1)

| Feature | Tier | Note |
|---|---|---|
| Comments with moderation | v2 | A whole module (moderation, spam, identity, DLP, notifications). Nothing in v1 reserves a column for it. |
| Pending review + `post.review_requested` notification | v1.1 | Staff are draft-only in v1. |
| Author profiles and `/blog/author/{slug}` | v1.1 | `author` stays a reserved slug. |
| Word-level diff, pixel-measured SERP truncation | v1.1 | v1 ships a block diff and character truncation. |
| English RSS feed | v1.1 | `/en/blog/feed.xml` is a 404. |
| Composer `latest_posts` section, header «مجله» link | v1.1 | Merchants link the blog from the footer or a menu with the picker. |
| In-admin preview iframe | v1.1 | Needs `frame-ancestors` for the dashboard origin on the preview response. |
| MCP meta editing (excerpt, SEO), MCP tag creation | v1.1 | `admin.posts.update` must first refuse `pinned`, `noindex` and slug-on-live for grants. |
| FAQ/toggle block, footnotes, Telegram embed, find and replace | v1.1 | The validator refuses the reserved node names today. |
| «در مجله بخوانید» on product pages | v1.1 | Versions already store `product_ids`. |
| Syntax highlighting of code blocks (editor and storefront) | later decision | Not built: a highlighter is a new dependency the owner has not approved. Code blocks are a framed, LTR, monospace block with the language as a label on top (`codeLanguageName` from `@raayti/composer/post`), the same in the editor and on both templates. |
| Storefront blog search, video upload, AI assist, private posts | v2 | |
| Read counts, «most read», author bios and author pages | later | Need new tables and analytics; the byline is the author's name or the shop's desk. |
| Newsletter / follow band on posts | later | No newsletter backend and no social links in the shell; a quiet RSS line stands in. |
| Footer «مجله» link | later | The footer's link columns are the merchant's Composer content; merchants link the blog with the link picker. |
| Readiness warning for a product the post names that is no longer live | later | The readiness input (`PublishWarningInput`) carries no resolved refs; it needs the admin to pass product liveness first. |

---

## 2. Data model (API, Postgres)

Migration `apps/api/database/migrations/1750048100000_create_shop_posts_tables.ts`. Every table follows the pages boilerplate: `tenant_id` with the session default, ENABLE + FORCE RLS with the `tenant_isolation` policy, `unique (tenant_id, id)` on parents and composite child FKs `(tenant_id, x_id) → parent (tenant_id, id)`, so another shop's row can never be attached. Actor columns (`created_by`, `updated_by`, `scheduled_by`, `published_by`, `author_user_id`) have no FK.

| Table | What |
|---|---|
| `shop_posts` | current slug, `visible`, `author_user_id`, `primary_category_id`, `cover_media_id`, `og_image_id`, `noindex`, `pinned` + `pin_position`, the draft (`draft` jsonb, `draft_revision`, `draft_hash` = sha256 of the canonical JSON, `draft_saved_at`), `published_version_id` (composite FK to the post's own version), `published_at` (first publish), `content_updated_at` (last publish that changed the body or title), `scheduled_publish_at` + `scheduled_document` + `scheduled_by`, `reading_minutes` / `word_count` of the live version, soft `deleted_at` |
| `shop_post_translations` | per locale: the **draft** title, manual excerpt, SEO title and description, focus keyword, cover alt. The `fa` row always exists. |
| `shop_post_slugs` | every slug a post has had, current included, `unique (tenant_id, slug)`; at most 3 old slugs per post |
| `shop_post_versions` | append-only: `number`, `document`, `document_hash`, `title_fa` / `title_en` (the **live** title), `author_name`, `source`, `restored_from_id`, `note`, `published_by`, `has_en`, `reading_minutes`, `word_count`, `excerpt_auto_fa` / `_en`, `product_ids` |
| `shop_post_categories` (+ `_translations`, `_slugs`) | tree via `parent_id` (`ON DELETE RESTRICT`; the service lifts children first), sibling `position`, cover, `noindex`; name, description and SEO per locale; slug history |
| `shop_post_tags` (+ `_translations`) | slug, name per locale |
| `shop_post_category_links`, `shop_post_tag_links` | membership (live meta, not versioned) |

**The title is draft content.** It is written only by `PUT /posts/:id/draft`, stored on the translation rows, and snapshotted into the version at publish; public reads use the version's title. `PATCH /posts/:id` does not accept a title. That gives the title one writer (no PATCH / autosave race) and keeps a title edit behind «به‌روزرسانی».

`ShopPost.hasUnpublishedChanges` compares the draft hash and both draft titles with the live version's, so callers must preload `publishedVersion` and `translations` first.

**Limits** (`app/services/posts/post_rules.ts`): 2,000 posts per shop (trashed included, `E_POSTS_LIMIT`), 200 categories, depth 3, 1,000 tags, 5 categories and 20 tags per post, 50 pinned (`E_POSTS_PIN_LIMIT`), bulk 100 ids (`POST_BULK_MAX`, composer), schedule ≤ 365 days. Document caps live with the document (§3).

**Capability.** `posts.publish: "admin"` in `apps/api/app/authz/capabilities.ts` (code, no migration); `content.manage` (staff+) covers everything else. The matrix is in [`docs/multi-workspace.md`](../../../docs/multi-workspace.md) §4.2.

---

## 3. The post document (`@raayti/composer/post`)

`packages/composer/src/post/*`, exported as the subpath `@raayti/composer/post` (built to `dist`, the API imports it at runtime). The API, the web and the admin import it (the admin only this subpath; see the boundary below).

- **Shape.** `{ type: "doc", content: [...] }`, ProseMirror-style nodes `{ type, attrs?, content?, marks?, text? }`. Media are `media_id`s, products and collections are ids, links are `LinkValue`s (`@raayti/links`). Never HTML, never a URL for an internal target, never live product data.
- **Content rules.** Headings, quotes, rules, code blocks, tables and every post block are top-level only. List items hold `paragraph (paragraph | bulletList | orderedList)*`; table cells and callouts hold paragraphs and lists. Lists nest at most 4 deep.
- **`checkPostDocument(doc, ctx)`** (`check.ts`) normalizes (drops unknown attrs, fills `POST_DEFAULTS`, trims trailing empties) and validates: allowlisted nodes and marks, attr enums, text rules (no markup-looking text outside code, no controls or bidi overrides), links through `ctx.link`, embed ids through the provider patterns, and the caps: 400,000 bytes of canonical JSON, 600 top-level blocks, 80,000 characters of text, 60 product refs, 150 media refs, 20 embeds, 24 gallery items, 8 products per grid, tables ≤ 20 × 200, one TOC marker. Issues carry a dotted path (`content.3.attrs.media_id`) and a code (`E_POST_NODE_UNKNOWN`, `E_POST_LIMIT_BLOCKS`, `E_POST_LINK_INVALID`, …). Normalizing twice gives the same document.
- **Helpers.** `text.ts` (plain text, ZWNJ-aware word count, reading minutes: fa 200 wpm, en 230 wpm, at least 1; the automatic excerpt), `refs.ts` (media, product, collection ids and links), `toc.ts` (`postHeadings`, anchors `h-{index}`, derived and never stored), `embed.ts` (`parseEmbedUrl`, `embedSrc` on `youtube-nocookie.com` / Aparat), `diff.ts` (`diffPostBlocks`: a top-level LCS on block hashes), `slug.ts` (re-exports the post slug rules from `@raayti/links`), `sample.ts` (`samplePostDocument`, one of every node, for tests).
- **Field caps.** `fields.ts`: `POST_FIELD_MAX` (title 160, excerpt 320, SEO title 120 / description 320, focus keyword 80, cover alt 200, publish note 200), `POST_TAXONOMY_FIELD_MAX` (category name 80, description 500, SEO 120 / 320, tag name 60), `POST_BULK_MAX` (100) and `POST_SLUG_INPUT_MAX` (200, the raw slug a request may send before it is normalized to `POST_SLUG_MAX`). The API's validators and the admin's inputs both read them.
- **One definition, three readers (WP18).** The admin depends on `@raayti/composer` and imports `@raayti/composer/post` directly: its tiptap nodes take their names, defaults and enum checks (`oneOf` / `isOneOf`) from here, its word count and reading time are `countWords` / `postReadingMinutes`, its embed block uses `parseEmbedUrl` / `isEmbedProvider` / `embedStart`. There is no mirror, fixture or parity test. The admin keeps only editor glue (tiptap nodes, `stripEditorOnly`, lenient attr readers, the typed start time, DOM paste cleaning in `rich-text/post/paste-html.ts`, the SEO / outline / version-diff readings). **The server validator is the contract.**

---

## 4. API (`apps/api`)

### 4.1 Admin routes (`start/routes/admin_posts.ts`)

One group under `/api/v1/admin` with `staffGate({ can: "content.manage" })`; writes add `adminWriteLimiter` (120/min/user, enough for a 1.5 s autosave). Routes marked **P** add `middleware.member({ can: "posts.publish", mcp: "refuse" })`.

| Method + path | Name | Notes |
|---|---|---|
| `GET /posts` | `admin.posts.index` | TableView (`#table_views/admin/posts`) + `q` (folded), `status` (all, published, scheduled, draft, hidden, pinned, trash), `category_id`, `tag_id`, `author_id` |
| `GET /posts/counts`, `GET /posts/slug-check` | `.counts`, `.slug_check` | |
| `POST /posts` | `.store` | `{ title: {fa}, slug?, category_ids?, tag_ids? }` → 201 with an empty body; the creator is the default author |
| `POST /posts/bulk` | `.bulk` | `{ action, ids ≤ 100, category_id?, tag_id? }`, per-item results |
| `POST /posts/pins/reorder` | `.pins.reorder` **P** | `{ ids }`: the whole pinned order |
| `GET\|PATCH /posts/:id` | `.show`, `.update` | PATCH is meta only (no title); a same-value PATCH writes nothing |
| `PUT /posts/:id/draft` | `.draft` | `{ base_revision, document, title? }` → `{ revision, hash, saved_at, changed, document, title, has_unpublished_changes, warnings }`; 409 `E_POST_STALE`, 413 `E_POST_TOO_LARGE`, 422 `E_POST_INVALID` with `issues` |
| `POST /posts/:id/draft/discard` | `.draft.discard` | the draft body and titles back to the live version |
| `POST /posts/:id/publish` | `.publish` **P** | `{ base_revision, note?, publish_at? }`; `publish_at` schedules (the body is snapshotted into `scheduled_document`; the titles are taken when the job runs) |
| `DELETE /posts/:id/schedule`, `POST /posts/:id/visibility` | `.unschedule`, `.visibility` **P** | visibility on a never-published post is 409 `E_POST_NEVER_PUBLISHED` |
| `POST /posts/:id/preview-token` | `.preview_token` | §4.5 |
| `GET /posts/:id/versions[/:versionId]` | `.versions.index`, `.versions.show` | `?compare=draft\|live\|<versionId>` adds the block diff |
| `POST /posts/:id/versions/:versionId/restore` | `.versions.restore` **P** | resets the draft body and titles to the version, then publishes `source: restore` |
| `POST /posts/:id/duplicate`, `DELETE /posts/:id`, `POST /posts/:id/restore`, `DELETE /posts/:id/permanent`, `GET /posts/:id/references` | | trash clears the schedule and the pin; permanent delete only when trashed and unreferenced (409 `E_POST_REFERENCED` + `references`) |
| `GET\|POST /post-categories`, `PATCH\|DELETE /post-categories/:id`, `POST /post-categories/reorder` | `admin.post_categories.*` | the whole tree with counts; reorder body `{ parent_id, ids }` (the product tree's shape); delete lifts children to the parent, refuses while a link points at the category (409) |
| `GET\|POST /post-tags`, `PATCH\|DELETE /post-tags/:id`, `POST /post-tags/:id/merge` | `admin.post_tags.*` | create answers 200 with the existing tag when the folded name matches; a PATCH to a taken name is `E_POST_TAG_NAME_TAKEN` + `meta.tag_id` (offer a merge) |

Literal routes (`counts`, `slug-check`, `bulk`, `pins/reorder`) register before `/posts/:id`, and `:id` is constrained to a positive integer.

### 4.2 Live-affecting meta and trash

Some actions ride a `content.manage` route but change what shoppers see. The service refuses them without `posts.publish` with 403 `E_FORBIDDEN_CAPABILITY` (meta `{ capability: "posts.publish", required: "admin", fields }`), deliberately not `E_ROLE_REQUIRED`, which makes the admin reload:

- a PATCH on a live or scheduled post that changes the slug, excerpt, SEO, `noindex`, cover, cover alt, OG image, author, primary category, categories or tags (the focus keyword stays open to staff);
- `pinned`, on any post;
- trashing a live or scheduled post (single or bulk, per item), and restoring a trashed post that would come back live;
- bulk publish / unpublish, and bulk taxonomy changes on live or scheduled posts.

The decision table is `refusedLiveChanges` + `assertCanAffectLive` in `post_rules.ts`, unit-tested in `tests/unit/posts/post_rules.spec.ts`.

### 4.3 Services (`app/services/posts/`)

- `post_service.ts`: find / create (advisory lock + cap) / meta update (`changes` set, same-value no-op, media must be this shop's images, the author a member, taxonomy ids this shop's), slug check and rename with history, visibility, trash / restore / permanent, duplicate, references (a `jsonb_path` scan of the design, pages and posts for `{ kind: "post", id }`), pins, `auditPost`.
- `post_document_service.ts`: `validateSubmittedPost` (byte cap, `checkPostDocument`, then the tenant checks: media, products, collections and links must belong to this shop; a ref the stored draft already had is tolerated with the warning `E_POST_REF_MISSING`, a link to an unpublished target warns `E_POST_LINK_UNPUBLISHED`), `writePostDraft` (same hash and titles → no revision bump), `assertPostPublishable` (a Persian title and a non-empty body; missing alt text never blocks), `publishPostDocument` (identical republish = no-op; computes reading time, word count, the automatic excerpts and `product_ids`; snapshots titles and the author's name; first publish shows the post; busts the cache).
- `post_taxonomy_service.ts`: category CRUD, tree reorder through `reorder_service.ts`'s generic `reorderTreeChildren` (depth and cycle checks), tag CRUD, merge, folded-name dedupe.
- `post_bulk.ts` (`runPostBulk`), `published_posts.ts` (public loaders), `scheduled_publish.ts` (`publishDuePosts`: `postgres_admin` scan, `withJobTenantContext`, a post still failing an hour late loses its schedule), `post_preview.ts`, `post_payloads.ts`, and `app/jobs/posts_publish_job.ts` (`posts-publish`, every minute, Tehran time).
- Search folds with `app/services/search/fold_sql.ts` (shared with the link kinds).

**Audit.** `entity_kind: shop_post`, actions `posts.create|update|rename|draft_discard|publish|schedule|unschedule|visibility|restore_version|duplicate|trash|restore|delete|pin_reorder|bulk`; taxonomy as `shop_post_category` / `shop_post_tag`. Autosaves are never audited, and a no-op writes no row.

### 4.4 Storefront routes (`start/routes/storefront_posts.ts`, lazy-tenant)

| Path | Payload |
|---|---|
| `GET /storefront/posts/index` | the proxy's index: `{ posts: slug → id, redirects: old slug → id, categories: slug → {id, pages}, category_redirects, tags: slug → {id, pages}, blog_pages }`. With `STOREFRONT_REVALIDATE_SECRET` set it answers only the proxy's signed request (`x-raayti-posts-index`, HMAC over `posts-index|<tenant header>`); without it, it is public like the pages index. Categories are listed even when empty; tags only with a live post; a category counts its subcategories' posts. Worst case ~1.7 MB (Persian slugs are 2 bytes a character), asserted under 2 MB. |
| `GET /storefront/posts` | `page`, at most one of `category` / `tag` / `pinned`; fixed page size 12; `page > last_page`, malformed or repeated params → 404, uncached. Unknown params (`utm_*`) are ignored and never keyed. |
| `GET /storefront/posts/:id` | the live post: document, `refs` (the pages' `ComposerResolvedRefs` shape, public targets only), taxonomy, `author_name`, SEO, cover, `has_en`, reading time, dates, and server-computed `prev` / `next` / `related` (≤ 3: same primary category, then shared tags, then latest) |
| `GET /storefront/posts/categories[/:id]`, `GET /storefront/posts/tags/:id` | the tree with live counts (empty categories omitted), archive headers |
| `GET /storefront/posts/sitemap`, `GET /storefront/posts/feed` | sitemap rows (index, posts, categories, tags with ≥ 2 posts; `noindex` excluded); the latest 30 posts, Persian only |
| `GET /storefront/posts/preview?token=` | a post's draft, `private, no-store` + `X-Robots-Tag: noindex`, never cached |

Public payloads are built field by field: no draft, hash, revision, schedule or actor id. Product data is never in the payload; the web reads it from the catalog (§5.3).

### 4.5 Preview

`POST /admin/posts/:id/preview-token` mints `v1.<postId>.<exp>.<hmac>` over `post-preview|<tenant>|<post>|<exp>` with `STOREFRONT_REVALIDATE_SECRET` (30 minutes) and answers `{ url: <shop>/blog/_preview/<id>?t=…, expires_at }`. Without the secret it is 409 `E_POST_PREVIEW_UNAVAILABLE` (no `APP_KEY` fallback) and the admin shows a warning toast.

### 4.6 Cache and revalidation

Tags (`app/services/cache_keys.ts`) and their web kinds: `storefrontPostIndex` → `postindex`, `storefrontPosts` → `posts` (every list, the feed, counts, and every post's prev / next / related), `storefrontPost(id)` → `post:{id}`, `storefrontPostRefs` → `postrefs` (every payload with resolved refs; part of `refTags()`, so media, link and collection changes reach posts), `storefrontPostTaxonomy` → `posttax`.

`CacheInvalidation` (`app/services/cache_invalidation.ts`), every bust after commit:

- `postPublished(id, { livenessChanged })`: publish, the schedule job, version restore and bulk publish all go through `publishPostDocument`, which busts the post, `posts` and the sitemap; the index, design, `pagerefs` and `postrefs` too when liveness or a title changed.
- `postsChanged(ids, { linkAffecting, taxonomyAffecting })`: meta PATCH (SEO-only touches the post, the lists and the sitemap), trash / restore / permanent / visibility / bulk, pin reorder.
- `postTaxonomyChanged()`: every category and tag write.

A product edit never busts a post: product cards come from the catalog loader with catalog tags. Unschedule and draft discard bust nothing public.

### 4.7 OpenAPI, SDK, tests

- Admin paths under `docs/api/reference/openapi/admin/paths/{posts,post-categories,post-tags}/` (tag `Admin / Posts`) and `admin/paths/mcp/` for the MCP drafts; storefront paths under `storefront/paths/posts/`. `PostDocument` is a loose object, like `PageDocument`: the validator is the contract. The SDK is generated (`pnpm --filter @raayti/sdk codegen`); there is no hand-written posts client.
- Japa: `tests/functional/posts/{admin_posts,admin_post_drafts,admin_posts_bulk,admin_post_taxonomy,rls}.spec.ts`, `tests/functional/storefront/posts.spec.ts`, `tests/functional/admin/mcp_drafts_posts.spec.ts`, `tests/functional/dev_demo_shop/posts.spec.ts`, `tests/unit/posts/post_rules.spec.ts`, helpers in `tests/helpers/posts.ts`; plus the shared guards (`mcp_coverage`, `mcp_policy`, `route_roles`, media references, links, revalidate, listing performance, default sorts).
- Composer: `packages/composer/src/post/*.test.ts` (every node valid and invalid, every cap at its boundary, XSS strings, idempotent normalizing, reading time, word count, embeds, the diff).

---

## 5. Storefront (`apps/web`)

### 5.1 Routes and the proxy

Routes (`packages/shared/src/routes/storefront.ts`): `blog`, `blogPage`, `post`, `postPreview`, `blogCategory`, `blogCategoryPage`, `blogTag`, `blogTagPage`. Folders take the **id** the proxy rewrites a slug to, in both trees: `app/bazaar/[tenant]/[locale]/(shop)/blog/**` and `app/[locale]/blog/**`. The preview renders from the folder `blog/preview/[id]` (`BLOG_PREVIEW_FOLDER`), not a `%5Fpreview` folder (Next 16 matches loader-tree segments literally and the encoded folder lost `[id]`'s static params); the public URL stays `/blog/_preview/{id}` and `routes.test.ts` maps it through `PROXY_ALIASES`.

`lib/blog/proxy-posts.ts` (called from `proxy.ts` next to the pages decision) resolves every `/blog/...` request against the signed posts index before any render:

- a current slug rewrites to the internal id path; an old slug or a live post's id answers a `301` to the current slug (`public, max-age=86400`); anything else, including case or encoding variants, is the template's 404, never cached;
- `/blog/category/{x}` and `/blog/tag/{x}` the same (categories with their old slugs; tags without history);
- `/blog/page/1` (and an archive's `/page/1`) → `301` to the archive; a page past the archive's end, leading zeros or Persian digits → 404, so no cache entry is made for a page that cannot exist;
- `/blog/_preview/{id}` passes to the uncached preview route with `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`;
- `/blog/feed.xml` is rewritten to `app/internal/seo/[tenant]/feed`; `/en/blog/feed.xml` is a 404.

The index is cached in-process per shop by the shared `lib/content-page/proxy-index.ts` (`createIndexCache`, `signedIndexHeader`): 60 s fresh, served stale up to 24 h through an outage, else `503` + `Retry-After: 30`; dropped by a `t:{slug}` / `t:{slug}:postindex` bust. It keeps up to 200 shops.

**Statuses in dev vs production.** Under `next dev` an unknown post, a page past the end (`/blog/page/99`), an unknown tag or category and `/en/blog/feed.xml` answer `200` with `noindex`: the dev server streams the shell before the not-found segment renders. A production build (`next build` + `next start`, checked 2026-12) answers all of them `404` and the feed `200`, so the proxy needs no change; judge statuses on a production build, never on the dev server.

### 5.2 Loaders and cache

`lib/data/public/posts.ts` (`"use cache: remote"`, `cacheLife("shop")`; a not-found answer is local-only): `postList` (`posts` + `posttax`), `publishedPost` (`post:{id}`, `postrefs`, `posts`), `postTaxonomy`, `postCategory`, `postTag` (`posttax`), `postFeed` (`posts`), `postSitemap` (`sitemap`). Bound wrappers in `lib/data.ts`: `getPostList`, `getPublishedPost`, `getPostTaxonomy`, `getPostCategory`, `getPostTag`, `getPostPreview` (no-store, preview only) and `getPostProducts(doc, refs)`, which loads every product card and manual grid in one `include=` catalog read plus one collection-rail read per collection grid. Every blog URL is a cached shell per shop and locale: a warm guest view makes no API call. The web tag mirror is `lib/data/public/tags.ts`.

### 5.3 Rendering

- `lib/content/post-body.ts` `PostBody` walks the document with `createElement` (text nodes only, no `dangerouslySetInnerHTML`); unknown nodes render nothing. The template passes the renderers and classes: bazaar in `templates/bazaar/blog/body/*`, the default tree in `components/blog/post-body.tsx`.
- Headings get `h-{index}` anchors (from `postHeadings`); the TOC marker renders the table of contents in place, and bazaar adds a sticky side TOC with a scroll-spy island.
- Images: `refs.media` with width, height and a trimmed srcset sized to the 68ch column; a missing image renders nothing.
- Embeds: a click-to-load facade (provider mark + caption), so no third-party request happens before the click; then a sandboxed `youtube-nocookie` / Aparat iframe.
- Gallery: grid with a lightbox or a carousel. Product card and grid: the template's `ProductCard` from the catalog read, hidden when unpublished or missing. Button and links: `refs.links`; an unpublished target renders as plain text (a button renders nothing).
- Client islands (video facade, lightbox, copy link, TOC spy) take their copy as props, so the blog adds no `BAZAAR_CLIENT_MESSAGES` segment. Copy: `messages/bazaar/{fa,en}/blog.json` (`bazaar.blog.*`) and `Blog.*` in the default tree's `messages/{fa,en}.json`.
- Bazaar views: `templates/bazaar/views/{blog-index,blog-archive,blog-archive-route,post}.tsx`. The default tree navigates by breadcrumbs and the post's linked category and tags; the magazine layout below is bazaar only.

#### 5.3.1 The bazaar magazine

- **Front page** (`/blog`, page 1; rules in `lib/blog/magazine.ts`, tested): the masthead with the category tabs, the lead story (the first pinned post, else the newest) with «تازه‌ها» beside it (the next four), then up to three category shelves (top-level categories with at least three live posts, a buying-guide category first) and «تازه‌ترین‌ها». **No post shows twice, and «تازه‌ترین‌ها» stays whole and chronological** (`arrangeShelves`): a shelf takes only posts the page does not already show (lead row, grid, earlier shelves), so shelves surface older stories; a shelf that cannot fill three is skipped (a young blog whose posts all fit on page 1 has none). Blog misses (unknown post, category or tag) render the blog's own 404 (`(shop)/blog/not-found.tsx`: the way back to «مجله» and its newest posts). Below six posts there is no side list and no shelves: the lead and a grid. Later pages are a plain grid with the numbered pager.
- **Archives**: a masthead (kicker, name, description, count, subcategory chips and tabs for a category). A category's first page leads with its newest post; an archive of a single post shows it as that lead too, never a lone grid card.
- **Cards** (`blog/post-card.tsx`): borderless, default / list / lead / text variants; a coverless post gets editorial art (`blog/type-cover.tsx`: an accent wash, a fine hatch and arcs turned by the post id; never its title or a letter tile, since the card prints both). A category's own archive drops the cards' category kicker; the archive shows one tab row (its subcategories, else the magazine's sections).
- **Post** (`views/post.tsx`): one centred 40rem axis for the header, body and end matter; the cover up to 64rem on the same centre. From `xl` the table of contents (and «محصولات این نوشته» under it) sits sticky in the end gutter, 3rem from the text; below `xl` it is one collapsible list (or the writer's marker block in place). Exactly one table of contents shows at any width; the spy (`lib/blog/toc-spy.ts`, tested) marks nothing above the first heading and the last entry at the page bottom.
- **Wide blocks** (`data-wide`: tables of four columns or more, full pictures, three-column galleries, product rails) grow 4rem into both gutters from `xl` only when the post has no side panel (`data-aside="no"` on the `group/post` article, `WIDE_BLOCK` in `blog/prose.ts`); beside the table of contents every block keeps the column, so nothing runs under it and every title keeps the column's start edge.
- **Picks**: a horizontal product card with a note is a pick; two picks or more open the body with «انتخاب‌های ما در یک نگاه» (`postPicks` in `@raayti/composer/post`) after the lede (on a phone the price sits under the two-line name). The pick card: the photo in a square frame with the rank numeral on its corner, the name as a paragraph (outside the outline), the note, and one bottom row: price and stock, then one action (add to cart, «انتخاب و خرید» for a variable product, «مشاهدهٔ محصول» when out of stock). In-body shelves sit on a muted panel with a quiet title, never the page-level rule. With a picks summary, the side panel shows no product list; past nine entries the side outline keeps to the H2s. «بیشتر بخوانید» leaves out the previous / next posts. Product grids pick their layout from the item count, so a shelf never ends on an orphan half-row.
- **Byline** (`publicByline` in `@raayti/composer/post`, tested): the author's display name when it is a real name; a login handle (`admin`, `sara.k`), a role word or nothing reads as «تحریریهٔ {shop}» with the shop logo. The same rule feeds cards, the header, RSS `dc:creator`, Open Graph `article:author` (left out for the shop) and the JSON-LD author (an `Organization` for the shop). Presentation only: the stored name is untouched.
- **Reading progress** is CSS only (`animation-timeline: scroll(root)` under `@supports`). Client islands: the TOC spy, share trigger, copy code, copy link, lightbox, video facade and add-to-cart; nothing else.
- **Preview** (`/blog/_preview/{id}?t=…`): the same view with the warning notice above the breadcrumbs, no JSON-LD and no share, `private, no-store`, `noindex`. It loads exactly once (checked with Playwright: one document request, no reload in the following seconds). A reload loop seen on a long-running `next dev` was the dev server, not the page: every request there logged `✓ Compiled` followed by Turbopack's `[Server HMR] … conflicting effects`, and the browser's HMR client answered each compile with a full reload; normal post URLs looped the same way on that server, and a freshly started dev server serves the preview once. Restart the web dev server when it happens.

### 5.4 SEO

`lib/blog/seo.ts` (pure, tested): titles (an SEO title override as `{ absolute }`, page 1 only on archives), descriptions (SEO description → excerpt → automatic excerpt; a tag falls back to «نوشته‌های مجله با برچسب …», a category to the blog subtitle), self-canonical per page, hreflang (English only when `has_en`), the RSS alternate, `noindex` from the post or its category, Open Graph `article`, and JSON-LD through `components/seo/json-ld.ts` only: `BlogPosting` + `BreadcrumbList` (home › blog › category › post) on posts, `CollectionPage` + `BreadcrumbList` on the index and archives (an archive's `CollectionPage` is `about` its category or tag), nothing on the preview. The `BlogPosting` names the public byline as its author (a `Person`, or the shop as an `Organization` with its home page and logo, the same object as the `publisher`), and on bazaar lists the live products the post names as `mentions` (`Product` with an `Offer` in IRR, as the product page states it). `/sitemap.xml` merges the pages and posts sitemaps (`blogSitemapRows`). The feed is RSS 2.0, a summary feed (`lib/blog/feed.ts`), `application/rss+xml`, `public, max-age=300`.

### 5.5 Probe

`node apps/web/scripts/posts-probe.mjs --base … --shop … --slug … --id … [--old …] [--en] [--preview-url …]` asserts the real statuses and headers against `next start` (index, pagination, slugs, old slugs and ids, reserved segments, the feed, the sitemap, the preview headers, escaped JSON-LD).

---

## 6. Admin (`apps/admin`)

### 6.1 Screens

- **Nav.** A top-level group «نوشته‌ها» (`blog`, icon `Newspaper`) with «همهٔ نوشته‌ها» (`/posts`), «دسته‌ها» (`/posts/categories`) and «برچسب‌ها» (`/posts/tags`), all `content.manage` ([`design-system.md`](../../admin/docs/design-system.md) §6.11.2). The palette has «نوشتهٔ تازه».
- **List** (`views/posts/list`): fill-height data grid with `CountTabs` (all, published, scheduled, draft, hidden, pinned, trash), search, category / tag / author facets (staff see no author names: the members list needs `team.manage`), bulk actions per tab, and the «سنجاق‌شده» tab as a drag-and-drop pin order (admin+; read-only for staff). Row actions: edit, view on store, preview, duplicate, pin / unpin, trash, restore, delete permanently; the gated ones are hidden for staff.
- **Create** (`/posts/new`, `views/posts/editor/post-create.tsx`): creates the post with the placeholder title «نوشتهٔ بی‌عنوان» and replaces the URL with the editor (autosave needs an id). An untouched stub stays as a draft.
- **Editor** (`/posts/[id]`, `views/posts/editor/post-editor.tsx`): `RecordPage` archetype A ([`detail-pages.md`](../../admin/docs/detail-pages.md) §4.A "Blog post"). The canvas holds the title field and `LazyPostBodyEditor`; the inspector (tabs «نوشته» / «سئو») holds status and visibility, schedule, pin, address, categories (with the primary category once there are two), tags, cover, excerpt, author, details, and the SEO panel (search and Telegram previews, fields, the checklist from `lib/posts/seo-checks.ts`). One primary: «انتشار…» / «به‌روزرسانی…» / «ویرایش زمان‌بندی…» for admins, a disabled «انتشار با مدیر فروشگاه است» for staff. Header: the autosave pill, «پیش‌نمایش», «نسخه‌ها», the inspector and focus-mode toggles, and the overflow menu.
- **Categories** (`views/posts/categories`): the shared drag-and-drop tree (`components/ui/sortable-tree`, also used by product categories) with `max_depth` 3, and the `posts.category` sheet. **Tags** (`views/posts/tags`): data grid, search, bulk delete, the `posts.tag` sheet and «ادغام با…».

### 6.2 Save model

- **Body + title autosave** (`use-post-autosave.ts`, reducer `lib/posts/save-state.ts`): 1500 ms after the last change, at most 10 s while typing; flush on publish, preview, leaving, window blur and `visibilitychange`. One request in flight. States: idle, dirty, saving, saved, offline (retry at 2, 5, 15, 30 s and on `online`), conflict, error. A crash buffer in IndexedDB (`idb-keyval`, key `raayti:post-draft:<shop>:<id>`, throttled 1 s) offers «بازیابی» on load when it holds newer content.
- **Conflict.** A 409 `E_POST_STALE` stops autosave and shows a banner with «بارگذاری نسخهٔ تازه» (local edits stay in the crash buffer) or «جایگزینی با نسخهٔ من».
- **Inspector meta** is an ordinary record form (`useRecordForm`, ⌘S, dirty count, PATCH). `holdLeave` keeps the leave guard up while autosave has unflushed changes.
- **Publish** (`publish-dialog.tsx`, ⌘⏎): «همین حالا» or «زمان‌بندی», an optional note, the pre-flight list (address, categories, warnings from `lib/posts/publish-warnings.ts`: no cover, short excerpt, images without alt, no category, no SEO description, heading problems). It flushes autosave and saves dirty meta first, then publishes. A trashed post shows a banner with «بازیابی» and a read-only canvas.
- **Versions** (`posts.versions` sheet): the timeline, a version's diff against the previous one or against the current draft (`lib/posts/version-diff.ts`), and «بازگردانی این نسخه» (admin).
- **Preview** reserves a tab on the click, flushes autosave, mints a token and points the tab at the storefront preview.

### 6.3 The editor

The post editor is the `post` preset of the admin's rich-text core (`components/ui/rich-text/presets/post.ts`, nodes and UI in `rich-text/post/`); see [`apps/admin/AGENTS.md`](../../admin/AGENTS.md) "Rich-text editor". It emits JSON through `stripEditorOnly` (no `src`, upload ids or half-made blocks), images by `media_id`, links as `LinkValue`. tiptap stays out of the first load (`LazyPostBodyEditor`; the route budgets forbid `ProseMirror` in first load). Pure helpers with no tiptap import live in `lib/posts/` (typography, paste cleaning, SEO checks, SERP, publish warnings, save state, version diff).

### 6.4 Media and links

- **Media usage.** `app/services/media_references.ts` knows the kinds `post` (cover, OG image, body draft / live / scheduled, gallery items) and `post_category` (cover), and the library's «نوشته‌ها» group; the admin's references link a post to its editor and a category to its sheet.
- **Links.** `post` (`/blog/{slug}`, stable `/blog/{id}`) and `post_category` (`/blog/category/{slug}`) in `@raayti/links` ([`packages/links/AGENTS.md`](../../../packages/links/AGENTS.md)), resolved server-side in `app/services/links/link_kinds.ts`; a link to a post that is not live resolves `published: false` and renders as plain text. Every category resolves as published (an empty one has an archive with the empty state). Deleting a category is refused while a link points at it.

---

## 7. MCP

Spec: [`docs/mcp.md`](../../../docs/mcp.md) §5.7. AI apps list posts and their taxonomy, create a post (a hidden draft with an empty body) and edit a post's body and title through `draft_get` / `draft_update` with `{ post_id }`, which call `GET|PUT /admin/mcp/drafts/posts/:id`. That route runs the same pipeline as the dashboard's draft save, plus DLP on changed text and titles and the external-link guard (`app/services/ai/draft_guard_post.ts`: no new external `url` link, on text or on a button). Documents pass through MCP opaquely; the API validates them. The publish routes carry `mcp: "refuse"`; the meta form, trash, bulk and taxonomy writes are dashboard-only.

---

## 8. Where things live

| Concern | Path |
|---|---|
| Document model, validator, helpers | `packages/composer/src/post/` |
| Post slug rules, link kinds | `packages/links/src/post-slug.ts`, `registry.ts` |
| API | `apps/api/app/{models/shop_post*,services/posts,controllers/admin/post*,controllers/storefront/posts_controller.ts,transformers/posts_transformer.ts,validators/posts}`, `start/routes/{admin_posts,storefront_posts}.ts` |
| Admin | `apps/admin/src/{views/posts,lib/posts,lib/queries/posts.ts,lib/queries/post-taxonomy.ts,components/ui/rich-text/post,components/ui/sortable-tree}` |
| Web | `apps/web/src/{lib/blog,lib/content/post-body.ts,lib/data/public/posts.ts,templates/bazaar/blog,templates/bazaar/views,components/blog}` |
| MCP | `apps/mcp/src/tools/content/{posts_list,post_create,post_taxonomy_list,draft_get,draft_update,drafts}.ts` |
| Demo content | `apps/api/app/services/dev_demo_shop/posts*`, `apps/api/commands/dev_demo_posts.ts` |
