# packages/links

`@raayti/links`: the shop's **link model** and the link picker's shared logic. A merchant link is a small structured value that names a target (a category, a product, a page), never a URL; the URL is built when the page renders from the target's current localized slug, so renaming a category never breaks a banner and the same link opens the right page in fa and en.

- **Consumers:** `packages/composer` (the `link` field kind and slide links), `apps/api` (validation, tenant checks, search, banner links, the migration), `apps/web` (rendering + the Composer editor's picker), `apps/admin` (its `LinkPicker`). Built to `dist/` with tsdown like the composer (the API runs compiled JS); `turbo`'s `^build` builds it first.
- **Why its own package:** the admin needs the model and the picker logic but has no business depending on the Composer (template manifests, design documents), and links are a shop-wide concept (banners, rich text, future menus, emails). The composer depends on it, not the other way round.
- **Pure only:** no React, no DOM, no Node-only APIs, no copy (each app owns its strings under `composer.links` / `LinkPicker`).

## What is in it

| File | What |
| --- | --- |
| `model.ts` | `LinkValue` (versioned: `v: 1`), `LinkKindMap` (augmentable), `PAGE_KEYS`, `linkKey` / `refKey` / `linkRef`, `labelOf` (per-locale label override) |
| `href.ts` | the raw href rule (`normalizeHref`: shop paths + `http(s)` only; `javascript:`, `data:`, `//host`, `/\host`, credentials, controls and bidi characters refused) |
| `registry.ts` | **the kind registry** (`LINK_KINDS`) and per-template path profiles (`TEMPLATE_PROFILES`) |
| `read.ts` | `readLink` (validate a structured value), `coerceLink` (back-compat: legacy strings → structured), `resolveHref` (render), `stableHref` (id routes for rich text) |
| `parse.ts` | `parseLinkInput` (typed / pasted text → link, lookup or invalid; this shop's own URLs become shop links), `looksLikeLink` |
| `text.ts` | Persian-aware folding (`foldSearchText`: ي/ى→ی, ك→ک, ZWNJ / tatweel / diacritics dropped, Persian + Arabic digits → ASCII) and `SEARCH_FOLD` / `SEARCH_DROP`, which the API mirrors in SQL `translate()` |
| `rank.ts` | `LinkTarget` (what search / resolve return), `matchScore`, `rankTargets` (mixed kinds), `groupTargets` |
| `picker.ts` | the picker's list model (`pickerSections` → sections of options: recents, suggestions, tree, paste, search results, actions) |
| `keyboard.ts` | the picker's keyboard model (`pickerKeyAction`: ↑/↓/Home/End/PageUp/PageDown, Enter, Esc, Tab between filters, RTL-aware tree arrows) |
| `search.ts` | `createLinkSearch`: debounced, abortable, cached search controller (wrap it with `useSyncExternalStore`; clean up with `cancel()`, not `dispose()`, because Strict Mode replays effects) |
| `client.ts` | query strings of the two endpoints, recents (`pushRecent` / `readRecents` / `writeRecents`, storage-guarded) |
| `page-slug.ts` | shop page slugs (`/pages/{slug}`): `normalizePageSlug` (NFKC, Arabic yeh / kaf → Persian, harakat / tatweel dropped, digits → ASCII, an explicit Persian letter list, everything else → `-`, ≤ 80), `isValidPageSlug` / `pageSlugProblem` (normalized, a letter, not reserved), `nextFreeSlug` (`-2`, `-3`, … within 80), `pageSlugPath` (encodes once), `PAGE_ID_PATTERN`, `PAGES_SEGMENT`, `RESERVED_PAGE_SLUGS` |
| `post-slug.ts` | blog post slugs (`/blog/{slug}`): the page-slug rules plus `RESERVED_POST_SLUGS` (the blog's own segments: `page`, `category`, `tag`, `feed`, `preview`, `author`, …), `postSlugProblem` / `isValidPostSlug`, `nextFreePostSlug` (never a reserved segment), `postSlugPath`, `POST_ID_PATTERN`, `BLOG_SEGMENT`. `@raayti/composer/post` re-exports them |

**Content pages** are the `shop_page` kind (`{ id }`, an entity kind, picker group `pages`, icon `file-text`): `url` `/pages/{slug}` on every template (encoded once by `entityDefinition`), `stable` `/pages/{id}` (the storefront 301s it), `fromPath` looks pasted `/pages/{slug}` paths up by their normalized slug (old slugs included, server-side). A link to a page that is not live (never published, hidden, trashed) resolves `published: false` and renders as plain text.

Back-compat: every reader goes through `coerceLink`, so stored strings keep working (`/category/253` → category 253, `/deals` → deals, `/about` → a `path` link, `https://…` → `url`). Writes store the structured value.

**Blog posts and categories** are the `post` and `post_category` kinds (`{ id }`, entity kinds, picker group `posts`, icons `newspaper` / `folder`), plus the page key `blog` (`/blog` on every template). `post`: `url` `/blog/{slug}`, `stable` `/blog/{id}`; `fromPath` refuses the blog's own segments (`RESERVED_POST_SLUGS`) and looks pasted slugs up server-side, old slugs included. `post_category`: `url` `/blog/category/{slug}`, `stable` `/blog/category/{id}`, the archive's first page only. A post that is not live resolves `published: false`; every existing category resolves published (an empty one still has an archive). Ranking: `KIND_WEIGHT` `post: -1` (below products), `post_category: 2`. Reference: [`apps/web/docs/blog.md`](../../apps/web/docs/blog.md).

## Adding a kind

Two registry entries and copy. The `post` kind is the worked example to copy (`model.ts`, `registry.ts`, the API's `SERVER_LINK_KINDS.post`):

1. **Here** — the model and the registry (TypeScript then insists on the entry):

   ```ts
   // model.ts
   export interface LinkKindMap { /* … */ post: { id: number } }
   export const ENTITY_KINDS = [/* … */, "post"] as const; // only if it is a tenant row checked by id

   // registry.ts
   export const LINK_GROUPS = [/* … */, "posts"] as const; // a new picker filter (or reuse an existing group)
   post: entityDefinition("post", {
       group: "posts",
       icon: "newspaper",
       url: (encodedSlug) => `/${BLOG_SEGMENT}/${encodedSlug}`,
       stable: (id) => `/${BLOG_SEGMENT}/${id}`,
       fromPath: (path) => {
           const value = segmentAfter(path, BLOG_SEGMENT);
           if (value === null || RESERVED_POST_SLUGS.includes(value)) return null;
           const slug = normalizePostSlug(value);
           return slug ? idOrLookup("post", slug) : null;
       },
   }),
   ```

   Also extend `linkKey()` for the new kind and, if ranking should differ from the default, `KIND_WEIGHT` in `rank.ts`.

2. **API** — one entry in `apps/api/app/services/links/link_kinds.ts` `SERVER_LINK_KINDS`: `search` (tokens → candidates; fold names with `foldSql` from `#services/search/fold_sql`), `suggest`, `resolve` (ids → `ResolvedTarget` with slug / label / published / thumbnail) and `lookup` (slug → id, old slugs included). Tenant checks (`linkStates`), chips (`/links/resolve`), rendering (`refs.links`) and the migration's slug lookups all go through it. If the target can be deleted, refuse the delete while a link points at it (the `post_category` delete scans for `{ kind: "post_category", id }`).
3. **Copy** — `kinds.<kind>` / `groups.<group>` / `sections.<group>` in `apps/web/messages/composer/{fa,en}/links.json` and `LinkPicker.*` in `apps/admin/messages/{fa,en}.json`; map the new icon name in each app's `describe` (`newspaper` → `Newspaper`; unknown names fall back to the link glyph).
4. **Storefront** — the route the kind's `url` points at must exist in every template (`lib/templates/route-parity.test.ts`), and it lands in the same change as the kind, so the picker never offers a link that 404s.

Nothing else changes: the picker lists the kind under its filter, ranking weights it with `KIND_WEIGHT` (default 2), validation and rendering follow from the registry.

## Tests

`pnpm --filter @raayti/links test` (vitest, next to the source): parsing and refusals, the resolver per template, ranking + Persian folding, the list model, the keyboard model, the search controller, recents.
