# Composer: the on-site storefront customizer

Status: **spec, approved decisions baked in** (owner decisions 1–12 are binding; anything marked *open* is not).
Audience: the Foundation builder (F) and the five parallel builders (A–E) who implement it.

A shop owner opens their **live shop in edit mode** and arranges it in place: select a section, drag it, hide it on phones, change its title, drop new banner artwork, pick a collection, change the brand colour, then **Publish**. It is deliberately **not** Elementor: no free-form layout, no CSS, no pixel controls, no nested containers, no moving the header. The system enforces good practice through locked zones, a curated section catalogue, constraints, and gentle hints.

---

## 0. Contents

1. Research: what the best editors do (and what to avoid)
2. Glossary + architecture at a glance
3. Data model (API)
4. The `@raayti/composer` package: registry contract, field kinds, constraints, hints
5. Bazaar v1 page definitions (home, product, listing) + the parity default composition
6. Rendering runtime (shopper + edit mode)
7. Editor architecture (shell, canvas frame, commands, autosave, lock, publish, a11y)
8. Security model + test list
9. Theme panel + branding migration
10. In-site banners + admin removals + "Customize shop" entry
11. Who may edit (owners only)
12. API surface (every endpoint v1 needs, defined up front by F)
13. Dependencies
14. Work split + strict file ownership
15. Risks and open questions

---

## 1. Research: patterns worth copying

### 1.1 Who does what well

| Product | Pattern we take | Why it matters here |
| --- | --- | --- |
| **Shopify Online Store 2.0 theme editor** | Templates are JSON lists of *section instances*; each section type ships a `schema` (settings, `presets`, `max_blocks`, `enabled_on`/`disabled_on` templates/groups). Header/footer are *section groups*, edited separately. **Static vs dynamic sections**: static are hard-wired in the layout (not movable), dynamic are added/reordered by the merchant. Hard limits: **25 sections per template**, 50 blocks per section. Theme settings (colours, typography, corner radius) live in one global `settings_schema` and sections only *reference* scheme tokens. The editor renders the real storefront in an **iframe** with a left outline + right settings panel, and a device toggle that resizes the iframe. | This is our model almost 1:1: compositions = JSON section lists, registry = schema, theme = global settings, locked header/footer = static sections, the iframe gives a true phone preview. We cap at 25 sections/page too. |
| **Shopify "colour schemes"** | Sections choose a *scheme* (a named token bundle), never a hex value. | Our **tone** field: a section picks `default / muted / accent-soft / accent` from the theme. No free colours. |
| **Squarespace (7.1 sections, Fluid Engine)** | Section-first page building with a curated "Add section" gallery (thumbnails grouped by purpose: Intro, Products, Images…). Fluid Engine added a free grid *inside* sections; reviews of it consistently mention misalignment on mobile and extra merchant work. | Copy the **gallery with thumbnails grouped by purpose**. Avoid the free grid: we keep the section's internal layout owned by the template. |
| **Webflow / Framer / Wix Studio** | Precise selection affordances: hover = thin outline + type label chip; selection = solid outline + floating toolbar anchored to the element; breakpoints preview in-frame; **Navigator** (outline tree) that mirrors canvas selection both ways. Framer's insert "+" between stacks. | The hover/selection/label-chip vocabulary, the two-way outline↔canvas sync, and the in-between "+" insertion slots. We reject their free positioning and nested stacks. |
| **Builder.io / Plasmic** | Register *your own* React components with a typed input schema (`registerComponent(Comp, { inputs: [...] })`); the visual editor only exposes what the schema allows; content stored as JSON and rendered by the app. | Exactly our registry contract: code owns rendering, the schema owns what a merchant may change. |
| **WordPress Gutenberg / FSE** | Block **inserter** with search + categories; **block locking** (`lock: { move, remove }`) and **template locking** (`templateLock: "all" / "insert" / "contentOnly"`); *patterns* = preset groups; the **List View**; strong keyboard model (block toolbar reachable with `Alt+F10`, moving blocks with `Ctrl+Shift+Alt+T/Y`), `wp.a11y.speak()` announcements. | Lock semantics per zone (`locked`) and per section (`removable: false`), presets = patterns, our outline = List View, and their keyboard/announcement discipline. |
| **Notion** | The `⋮⋮` drag handle appears on hover at the block's leading edge; a **blue insertion line** shows the drop target; "+" on hover adds below; `/` command search; everything is undoable so destructive actions don't need confirmations (toast + Undo instead). | Drag handle + insertion line, undo-instead-of-confirm for delete/hide. |
| **dnd-kit (library, used by our admin already)** | Sensors for pointer, touch **and keyboard** (`Space` pick up, arrows move, `Space` drop, `Esc` cancel), built-in live-region **announcements** you localize. | Keyboard reordering + screen-reader announcements come for free; we only localize them to fa/en. |

### 1.2 Why Elementor-style editors feel bad (what we must not build)

- **Unbounded freedom**: every element exposes margin/padding/typography/colour per breakpoint. Merchants produce inconsistent spacing, unreadable contrast and broken phone layouts; the theme can no longer guarantee quality.
- **Nested containers** (section → column → inner section → widget): selection becomes ambiguous ("which box am I in?"), drag targets multiply, and the DOM bloats (performance + a11y cost).
- **Pixel controls** and per-device overrides create 3× the settings surface; most merchants only want "hide on phone".
- **Giant settings sidebars** with tabs (Content / Style / Advanced) for every widget: high cognitive load for simple edits.
- **Header/footer as just more widgets**: merchants break navigation and checkout trust signals.
- Edits are often **live immediately**, without a draft, version history or rollback.

Our counter-rules: a **flat list of sections per zone** (no nesting), **curated settings only** (≤ ~8 fields per section, most have 2–4), **tones not colours**, **hide per device instead of per-device styling**, **locked header/footer**, **draft → publish with versions**, compact **popover settings**.

### 1.3 Extracted UX patterns (the checklist builders implement)

| Concern | Pattern |
| --- | --- |
| Hover | 1px accent outline around the section + a small **type label chip** at its top-start corner ("بنر اصلی"). No layout shift (overlay, not border). |
| Selection | 2px outline + **floating toolbar** anchored top-end (flips below when no room): drag handle · move up · move down · hide (with device menu) · duplicate (if allowed) · settings · delete. Disabled actions stay visible with a tooltip explaining why ("سربرگ قفل است"). Click empty canvas or `Esc` = deselect. |
| Insertion | A **"+" slot appears on the seam between two sections** on hover (and always visible as a thin line in the outline). Clicking opens the **gallery** filtered to what this page+zone+position accepts, as a side panel in the editor's sidebar (back arrow → outline; a bottom sheet on a phone-sized editor), so the canvas stays in view with an **insertion marker** where the section will land. Pinned search, sticky group headings, compact one-column rows (thumbnail, name, one line) in the template `ScrollArea`; unavailable types sit in a collapsed **"Not available here"** group at the end with their reason ("فقط یک‌بار در صفحه"). `↑/↓` walk the rows, `Enter` inserts (in the search field: the first match), `Esc` returns to the outline. Inserting selects the new section and opens its settings in the same place. |
| Drag feedback | Lifted ghost (scaled 0.98, shadow), **insertion line** at the target seam, auto-scroll near edges, invalid targets (locked zones) never show a line. Drop animates into place (FLIP), reduced-motion = instant. |
| Constraints | Enforced *before* the action (disabled affordances) and *after* (server). Locked zones render a lock badge on hover. |
| Settings density | Popover next to the section (desktop) / bottom sheet (phone), one column, ≤ 8 fields, grouped "Content" then "Appearance"; changes preview live; no Save button (autosave). |
| Undo/redo | Every action is one undoable step with a human label ("جابه‌جایی «پرفروش‌ها»"); typing coalesces; `Ctrl/⌘+Z`, `Ctrl/⌘+Shift+Z`, `Ctrl+Y`. |
| Draft/publish | Top bar status: "ذخیره شد" / "در حال ذخیره…" / "تغییرات منتشرنشده" + **Publish**. Publish dialog lists what changed and warns about empty sections. Versions list with "restore" (one click, itself undoable by restoring the previous version). |
| Device preview | Phone / desktop toggle; phone = 390px frame (iframe), same order; hidden-on-this-device sections are shown **collapsed and striped** with "پنهان در گوشی" so they remain selectable. |
| Hints | Inline, dismissible, positive tone; shown on the section (dot on the toolbar + line in the settings popover) and summarized in the outline; never blocking. |
| Onboarding | 4-step first-run tour (select → insert → outline/drag → publish), skippable, re-openable from Help. |
| Accessibility | Outline is the full keyboard surface (dnd-kit keyboard sensor, `Alt+↑/↓` shortcut), all toolbar buttons labelled, live region for saves/moves/lock events, focus returns to the moved/inserted item, WCAG AA for editor chrome, reduced motion respected. |

Sources: Shopify theme limits <https://shopify.dev/docs/storefronts/themes/architecture/limits>, section schema <https://shopify.dev/docs/storefronts/themes/architecture/sections/section-schema>, 25-section changelog <https://shopify.dev/changelog/themes-now-support-25-sections-per-template-and-50-blocks-per-section>, sections & blocks <https://help.shopify.com/manual/online-store/themes/os20/theme-structure/sections>; SameSite-Strict-after-redirect behaviour <https://bugzilla.mozilla.org/show_bug.cgi?id=1465402>, <https://bugzilla.mozilla.org/show_bug.cgi?id=1459321>, <https://web.dev/articles/schemeful-samesite>; Next.js `%5F` folders <https://nextjs.org/docs/13/app/building-your-application/routing/colocation>. Gutenberg locking/keyboard, Webflow Navigator, Framer insert, Builder.io `registerComponent`, dnd-kit accessibility: from their public docs (well-known, not re-quoted here).

---

## 2. Glossary + architecture at a glance

- **Template**: a storefront route tree (`default`, `bazaar`). Only templates that **register a manifest** are composable (v1: `bazaar`). `default` keeps its fixed layout.
- **Design**: everything a shop customizes for one template: the **theme** + the **compositions** of every page. One draft design and N published **versions** per tenant × template.
- **Page**: a composable page kind (`home`, `product`, `listing`). A page has **zones**.
- **Zone**: an ordered list of section instances (`main`, `details`, `rails`, `landing`, `above_grid`, and the site-wide `footer`: §19) or a **locked** static area (`header`, `buy_box`, `grid`) the merchant cannot change.
- **Section type**: a registered kind (`bazaar.deals_rail`) = schema (settings fields, constraints, presets, hints) in the package + a React renderer in the template.
- **Section instance**: `{ id, type, v, settings, hidden }` inside a zone.
- **Manifest**: a template's registration: theme options, page definitions, section types.
- **Editor shell**: the lazy-loaded editing UI on the shop's own domain (`/__editor`), which embeds the real page in a same-origin **canvas frame**.

```
admin (Customize shop) ──POST /admin/composer/handoff──► API mints one-time 60s token
   │ form POST target=_blank (token never in admin JS beyond the response)
   ▼
shop domain  GET /__editor/start?t=…  (route handler, server-side exchange)
   │ POST /composer/sessions {token} ──► API: consume token, create editor session
   │ Set-Cookie __Host-raayti_editor (httpOnly, Secure, SameSite=Strict, host-only, rolling ≤8h)
   │ 200 interstitial → same-site navigation (so the Strict cookie is sent)
   ▼
/__editor  (editor shell: lazy chunk, dnd-kit, schema forms)
   ├── <iframe src="/?_cmp=frame">  (real server-rendered page from the DRAFT, section wrappers + frame agent)
   ├── outline · toolbar overlay · gallery · settings popovers · theme panel · versions
   └── fetch /api/editor/* (BFF: allowlist, origin + CSRF checks, no-store)
            └──► API /api/v1/composer/* (session + tenant + owner + lock re-checked per request)

shopper:  page → getPublishedDesign() (Bentocache, tag storefrontDesign) → renderZone() → sections
          no design published → manifest default composition (identical to today's layout)
```

---

## 3. Data model (API)

All new per-tenant tables: `tenant_id BIGINT NOT NULL REFERENCES tenants ON DELETE CASCADE`, `ENABLE` + `FORCE ROW LEVEL SECURITY`, policy `tenant_isolation` with the same `PREDICATE` as `1750012400000_create_banners_tables.ts`. Models extend the generated schema; the `start/tenant_scope` preload binds them. Migration timestamps: one migration file, **later than every existing timestamp on `main` at implementation time** (today's latest is `1750013200000`; use `17500140xxxxx` and re-check before merging).

### 3.1 `storefront_designs` — the draft (one row per tenant × template)

| column | type | notes |
| --- | --- | --- |
| `id` | bigserial | |
| `tenant_id` | bigint | RLS |
| `template_key` | varchar(48) | `bazaar` |
| `draft` | jsonb | the `DesignDocument` (theme + pages), canonicalized |
| `draft_revision` | integer not null default 0 | optimistic concurrency counter; bumps on every real change |
| `draft_hash` | char(64) | sha256 of canonical JSON (cheap same-value detection) |
| `draft_updated_at` / `draft_updated_by` | timestamptz / bigint → users (SET NULL) | |
| `published_version_id` | bigint → `storefront_design_versions` (SET NULL) null | null = never published → shoppers get the manifest default |
| `created_at`, `updated_at` | | |

Unique `(tenant_id, template_key)`. The row is **created lazily** the first time an editor session loads the design: the draft is materialized from the manifest's default composition + the tenant's current branding (so the first draft equals what shoppers see today).

Why one document for all pages + theme (not one row per page): publish is atomic across pages and theme (a new brand colour and a recoloured hero go live together), one revision counter makes concurrency checks trivial, and the whole design is small (budget **256 KB** canonical JSON, typically < 20 KB). The *document* is still per page internally (`pages.home`, `pages.product`, …), and `PUT` can carry the whole doc because it is tiny.

### 3.2 `storefront_design_versions` — published snapshots (append-only)

| column | type | notes |
| --- | --- | --- |
| `id` | bigserial | |
| `tenant_id`, `template_key` | | RLS |
| `number` | integer | 1, 2, 3… per tenant × template (`unique(tenant_id, template_key, number)`) |
| `document` | jsonb | the full published `DesignDocument` |
| `document_hash` | char(64) | publish of an identical doc is a no-op |
| `source` | varchar(16) | `publish` \| `restore` |
| `restored_from_id` | bigint null | for `restore` |
| `note` | varchar(200) null | optional publish note |
| `published_by` | bigint → users (SET NULL) | |
| `created_at` | timestamptz | |

Rollback = **restore**: insert a new version whose document copies the chosen one, point `published_version_id` at it, and reset the draft to it. History is never rewritten, so "undo a rollback" is just restoring the previous number.

**Retention** (`composer-prune` job, 04:20 Tehran, `forEachTenant`): keep every version newer than 90 days **and** always the latest 30, and never the currently published one or one referenced by `restored_from_id` of a kept row. Media referenced only by pruned versions is *not* deleted (media lifecycle stays with the media library).

### 3.3 `composer_handoff_tokens`

`id`, `tenant_id`, `user_id` (→ users CASCADE), `token_hash char(64)` unique, `page varchar(24)`, `created_at`, `expires_at` (created + 60s), `consumed_at` null, `consumed_ip` null. Raw token = `cht_` + 32 random bytes base64url, returned once, never stored. Pruned after 24h.

### 3.4 `composer_sessions` (editor sessions)

`id`, `tenant_id`, `user_id` (CASCADE), `token_hash char(64)` unique, `created_at`, `last_seen_at`, `idle_expires_at` (last_seen + 60 min), `absolute_expires_at` (created + 8h), `revoked_at` null, `revoked_reason varchar(24)` null (`exit`, `takeover`? no — takeover only moves the lock; `logout`, `permission`, `user_disabled`), `user_agent_hash` char(64) (soft binding, logged not enforced). Raw token = `ces_` + 32 bytes base64url. `last_seen_at` is written at most once per minute (throttled) to keep reads cheap. Pruned 7 days after expiry.

### 3.5 `composer_locks` (soft lock, one per tenant × template)

`tenant_id`, `template_key` (PK pair), `session_id` (→ composer_sessions CASCADE), `user_id`, `tab_id uuid` (a session can have several tabs; only one holds the lock), `acquired_at`, `heartbeat_at`, `taken_over_from_user_id` null, `taken_over_at` null. A lock is **live** while `heartbeat_at > now() - 60s`. Every write locks this row `FOR UPDATE` inside the request transaction and verifies `(session_id, tab_id)`.

### 3.6 Owner flag (see §11)

Who may design is the membership role: a live `owner` or `admin` membership of the shop whose account is not deactivated (`isDesigner`, `docs/multi-workspace.md`). `users.is_shop_owner` (migration `1750020000000_owners_only`) was dropped by the multi-shop cutover; the `user_permissions` table that v1 shipped was dropped before that.

### 3.7 What does **not** change

- `banners` / `banner_translations` stay as **legacy read sources** (see §10): the default composition's banner sections read them until a merchant edits that section in the composer, at which point the slides are copied into the design document. No migration of rows.
- `settings` group `branding` stays the **public projection** the storefront tenant endpoint and the default template read; publish writes it (see §9).
- Audit goes to the existing `admin_audit_log` through `recordAudit()` with actions `composer.handoff.mint`, `composer.session.start`, `composer.session.end`, `composer.draft.save`, `composer.draft.discard`, `composer.publish`, `composer.restore`, `composer.lock.takeover`, `staff.permissions.update`, `entity_kind: "storefront_design"`, `entity_id: design id`. Draft-save payloads are a **summary** (`{ revision, ops: ["move", "settings"], pages: ["home"] }`), not the document.

---

## 4. The `@raayti/composer` package

### 4.1 Where it lives and why

New workspace package **`packages/composer`** (`@raayti/composer`), built like `@raayti/sdk`: `tsdown` → `dist/` ESM + `.d.ts`, `vitest` tests next to source, `"type": "module"`, exports:

- `@raayti/composer` — core, template-agnostic: types, field kinds, document schema, `validateDesign`, `normalizeDesign`, ops (commands), constraints, hint engine, link/text rules, ids, theme types.
- `@raayti/composer/bazaar` — the bazaar manifest (data + pure functions only: page definitions, section definitions, default composition, presets, hints).
- `@raayti/composer/registry` — `TEMPLATE_MANIFESTS: { bazaar }`, `manifestFor(key)`.

Why a new package rather than `packages/shared`:

1. **The API must import it at runtime.** `apps/api` runs compiled JS (`node ace build`) and Node does not strip types inside `node_modules`, so the package needs a build step; `packages/shared` is source-only by invariant.
2. It carries a dependency (`zod`) and template manifests: neither belongs in "utilities and types only".
3. One source of truth: the API validates with exactly the same functions the editor uses to enable/disable actions, and the web renders from the same normalized shapes. No duplicate rules to drift.

Rules: **no React, no Next, no DOM, no Node-only APIs** (it runs in Node API, RSC and the lazy editor). Message *keys* only, never copy. It is consumed by `apps/api` (`"@raayti/composer": "workspace:*"`) and `apps/web` (same; built `dist`, like the SDK). `apps/admin` does not need it in v1.

The shopper bundle must never include it: only **server components** and the **lazy editor** import it. A lint rule (§13.3) enforces that no `"use client"` file outside `src/composer/editor/**` imports `@raayti/composer`.

### 4.2 Document types

```ts
/** Localized plain text: fa is required when the field is required; en optional (falls back to fa). */
export type LocalizedText = { fa: string; en?: string };

export interface SectionInstance {
    /** 6–24 chars [A-Za-z0-9_-], unique within the design. Client-generated. */
    id: string;
    /** Registered type key, `bazaar.deals_rail`. */
    type: string;
    /** Schema version of the type when written; normalize() migrates older ones. */
    v: number;
    settings: Record<string, unknown>;
    /** Per-device visibility. Absent = visible on both. Same order on every device. */
    hidden?: { mobile?: boolean; desktop?: boolean };
}

export interface PageComposition {
    /** Dynamic zones only; locked zones never appear in the document. */
    zones: Record<string, SectionInstance[]>;
    /** Page-level settings (listing: default sort, card style). */
    settings: Record<string, unknown>;
}

export interface DesignDocument {
    schema: 1;
    template: string;
    theme: ThemeSettings; // §9
    pages: Record<string, PageComposition>;
}
```

### 4.3 Registry contract (template-agnostic)

```ts
export interface TemplateManifest {
    template: string;                         // "bazaar"
    theme: ThemeDefinition;                   // presets, fonts, corner styles, tones (§9)
    pages: Record<string, PageDefinition>;
    sections: Record<string, SectionDefinition>;
    /** Hard caps the validator enforces for every page. */
    limits: { maxSectionsPerPage: 25; maxDocumentBytes: 262_144 };
}

export interface PageDefinition {
    key: string;                              // "home"
    label: MessageKey;                        // "composer.pages.home"
    /** The sample URL the canvas frame opens (product/listing ask the API for a sample). */
    sample: "home" | "product" | "category";
    zones: ZoneDefinition[];                  // in render order, locked ones included for the outline
    settings: FieldDefinition[];              // page-level settings (may be empty)
    defaultComposition(): PageComposition;    // MUST equal today's fixed layout
}

export interface ZoneDefinition {
    key: string;                              // "main"
    label: MessageKey;
    /** Static area rendered by the template; shown in the outline with a lock, never editable. */
    locked: boolean;
    /** Section types this zone accepts (ignored when locked). */
    accepts: string[];
    min?: number;
    max?: number;
}

export interface SectionDefinition {
    type: string;                             // "bazaar.deals_rail"
    v: number;                                // current schema version
    label: MessageKey;
    description: MessageKey;
    icon: string;                             // lucide icon name (editor resolves through an allowlist)
    group: "banners" | "products" | "navigation" | "trust" | "content";
    thumbnail: string;                        // static asset path for the gallery (public/composer/…)
    pages: string[];
    zones: string[];
    limits: {
        /** At most this many per page (unique = 1). */
        maxPerPage?: number;
        /** Cannot be deleted (can be hidden). */
        required?: boolean;
        /** Duplicate action allowed (copies settings, new id; banner slides copied). */
        duplicable?: boolean;
    };
    /** Soft position preference, used by hints and as the gallery's default insert slot. */
    position?: "first" | "last";
    /** Per-device hide allowed (all v1 sections: true). */
    deviceVisibility: boolean;
    settings: FieldDefinition[];
    presets: SectionPreset[];                 // gallery entries; the first is the default
    hints: HintRule[];
    migrate?: (from: number, settings: Record<string, unknown>) => Record<string, unknown>;
}

export interface SectionPreset {
    key: string;
    label: MessageKey;
    settings: Record<string, unknown>;
}
```

### 4.4 Field kinds (the whole settings vocabulary)

Every field: `{ key, kind, label: MessageKey, help?: MessageKey, group?: "content" | "appearance", required?: boolean, visibleWhen?: { field, equals } }`. Defaults come from the field (`default`) so `defaults(def)` is derivable.

| kind | extra props | stored value | server validation |
| --- | --- | --- | --- |
| `text` | `maxLength` (≤ 120), `inline?: boolean`, `localized: true`, `placeholder?` | `LocalizedText` | plain text (§4.6), length per locale, trimmed |
| `textarea` | `maxLength` (≤ 400), `localized: true` | `LocalizedText` | plain text, newlines allowed (max 4) |
| `toggle` | `default: boolean` | boolean | |
| `select` | `options: { value, label }[]`, `default` | string | one of options |
| `segmented` | same as select (≤ 4 options, rendered as a segmented control; an option may name a lucide `icon` shown beside its label). `preview: "attribute"`: the renderer mirrors the value as `data-setting-<key>` and its look is CSS only, so the canvas previews a change by rewriting that attribute (no server render) | string | one of options |
| `range` | `min`, `max`, `step`, `default` | integer | bounds + step |
| `tone` | `allowed: Tone[]`, `default` | `Tone` | one of `allowed` ∩ theme tones |
| `collection` | `required?` | `{ id: number } \| null` | exists, tenant's (RLS), `is_public` |
| `category` | `required?` | `{ id: number } \| null` | exists, tenant's, not trashed |
| `link` | — | `LinkValue` \| null | `coerceLink` + tenant check (§4.6) |
| `image` | `aspect: { desktop: [w,h]; mobile?: [w,h] }` | `{ media_id: number } \| null` | media row exists in tenant (RLS), `image/*` |
| `slides` | `min`, `max`, `aspect`, `fields: ("title" \| "subtitle" \| "cta" \| "schedule" \| "mobile_image")[]` | `Slide[]` | per slide: desktop image required, mobile optional, link, localized alt (required fa) / title ≤ 120 / subtitle ≤ 200 / cta ≤ 40, `starts_at < ends_at`, ≤ `max` |
| `icon_items` | `max`, `icons: string[]` (curated lucide allowlist) | `{ icon, title: LocalizedText, body?: LocalizedText }[]` | icon in allowlist, text rules |

`Slide = { id, image: { media_id }, mobile_image?: { media_id }, link: string|null, alt: LocalizedText, title?, subtitle?, cta?, starts_at?: ISO, ends_at?: ISO }` — the same fields and limits as today's `banners` + `banner_translations`, so the existing banner components render it unchanged.

`Tone = "default" | "muted" | "accent_soft" | "accent"` (bazaar maps them to `bg-background`, `bg-muted`, `bg-accent-soft`, `bg-accent text-accent-foreground`; the theme engine guarantees AA on each).

Implementation: field definitions are **plain data**; `compileSettingsSchema(def)` builds a **zod 4** object from them once per type (cached). Unknown setting keys are dropped by `normalize`, never rejected (forward compatibility), wrong types are rejected on write and replaced by defaults on read.

### 4.5 Validation tiers

`validateDesign(doc, manifest, ctx) → { ok, errors: Issue[], warnings: Issue[], normalized }`, `Issue = { code, path: (string|number)[], params? }`.

**Errors** (write rejected with 422 `E_COMPOSER_INVALID`, `errors[]` carry `code` + `path`):
`unknown_template`, `unknown_page`, `unknown_zone`, `locked_zone`, `unknown_section_type` (writes only; on read unknown types are dropped), `section_not_allowed_in_zone`, `section_not_allowed_on_page`, `duplicate_id`, `bad_id`, `max_per_page`, `required_section_missing`, `zone_max`, `page_max_sections` (25), `document_too_large`, `setting_invalid`, `text_too_long`, `text_html`, `text_control_chars`, `link_invalid`, `media_not_found` (foreign or missing media), `collection_not_found`, `category_not_found`, `slides_max`, `schedule_invalid`, `theme_invalid`.

**Warnings** (saved and publishable; surfaced as hints): empty required pickers, slides below a section's *recommended* min, a section hidden on both devices, every slide expired.

Ref checks (media/collections/categories) need the DB, so the package takes a `RefResolver` (`{ media(ids), collections(ids), categories(ids) }`) that the API implements with RLS-scoped queries. The editor passes a resolver backed by what it already loaded (fast local feedback); the API is authoritative.

### 4.6 Text + link rules (shared)

- **Plain text only.** Reject `<` followed by a letter, `!`, `/` or `?` (HTML/tag-like), reject C0/C1 control characters except `\n` in `textarea`, reject bidi override characters (U+202A–U+202E, U+2066–U+2069) to prevent spoofing, collapse runs of spaces, trim. Rendered as React text nodes only (never `dangerouslySetInnerHTML`).
- **Links are structured** (`@raayti/links`, since the link picker): `{ kind: "category", id }`, `{ kind: "product", id }`, `brand`, `tag`, `collection`, `deals`, `{ kind: "page", key }`, `{ kind: "search", query, filters? }`, `{ kind: "url", href }`, `{ kind: "path", href }`, resolved to the target's localized URL at render time. Legacy strings are read through `coerceLink`; the raw href rule below still guards `url` / `path`.
- **Raw hrefs** (`normalizeLink`): moved from `apps/api/app/services/merchandising/placements.ts#normalizeBannerLink` into the package (the API re-exports it so existing banner code keeps working): internal path starting with a single `/` (not `//`, not `/\`), or absolute `http:`/`https:` URL with a host, ≤ 2048 chars, no whitespace. `javascript:`, `data:`, protocol-relative and other schemes are refused.

### 4.7 Ops (commands) — shared by editor and tests

Pure functions returning `{ ok: true, doc } | { ok: false, reason: ConstraintReason }`:

`insertSection(doc, page, zone, index, type, presetKey)`, `moveSection(doc, page, id, toZone, toIndex)`, `removeSection`, `duplicateSection`, `setSectionHidden(doc, page, id, device, hidden)`, `updateSetting(doc, page, id, key, value)`, `updatePageSetting`, `updateTheme(doc, patch)`, `applyThemePreset`. `can(op, …)` answers the same question without producing a doc (the editor uses it to disable affordances and explain why). `ConstraintReason` is a message key + params ("فقط یک «پیشنهاد شگفت‌انگیز» در صفحه مجاز است").

### 4.8 Hints engine

```ts
export type HintRule = (ctx: HintContext) => Hint | null;
export interface HintContext {
    page: string; zone: string; index: number;
    section: SectionInstance; sections: SectionInstance[]; // the zone, in order
    theme: ThemeSettings;
    refs: { collectionEmpty(id): boolean | undefined; mediaAspect(id): [number, number] | undefined };
}
export interface Hint {
    id: string;                     // stable, used for "dismiss"
    level: "tip" | "warning";
    message: MessageKey; params?: Record<string, string | number>;
    action?: { kind: "move_first" } | { kind: "open_field"; field: string } | { kind: "show_on"; device: "mobile" | "desktop" };
}
```

Page-level rules (`PageDefinition.hints`) handle "too many sections" etc. Hints run **only in the editor** (never on the server, never for shoppers). Dismissals are per user per hint id per section, stored in the browser (`localStorage`, guarded) — a dismissed tip is not worth a table.

---

## 5. Bazaar v1 page definitions

### 5.1 Home (`home`)

Zones: `header` (locked) · `main` (dynamic, max 25) · `footer` (locked). The bottom nav and header live in `(shop)/layout.tsx` and stay locked.

Every section that `views/home.tsx` renders today maps to one section type. **The default composition equals today's order exactly**, including the `band` separators (modelled as a common `divider_before` appearance setting, default per instance below), so a shop that never opens the composer renders pixel-identically.

| # | Today (`views/home.tsx`) | Section type | Limits | Settings (v1) | Default instance |
| --- | --- | --- | --- | --- | --- |
| 1 | `BannerCarousel` (`home_hero`) or generated `HeroCarousel` | `bazaar.hero` | unique, position first | `slides` (slides, max 10, 1800×500 / mobile 1200×600, all slide fields), `fallback` segmented `products \| none` (default `products`: the generated product hero when no live slide), `autoplay` toggle | `{ source: legacy "home_hero" }` (§10.2) |
| 2 | `PromoStrip` | `bazaar.promo_strip` | unique | `tone` (`accent_soft` default, `muted`, `default`) | defaults |
| 3 | `Shortcuts` | `bazaar.shortcuts` | unique | none in v1 (items fixed); hide-per-device only | defaults |
| 4 | `DealsRail` | `bazaar.deals_rail` | unique | `title` (text, default = current `bazaar.home.deals`), `count` range 4–16 (16) | defaults |
| 5 | `PromoTiles` (`home_promo`) | `bazaar.promo_tiles` | max 3 per page, duplicable | `slides` (max 4, 900×450, link + alt + title/subtitle/cta + schedule) | `{ source: legacy "home_promo" }` |
| 6 | `OfferGrids` (category offer grids from `planCategorySections`) | `bazaar.offer_grids` | unique | `max_grids` range 0–4; `personalize`, `keep_shopping`, `deals_card`, `price_band` toggles (recommendations, default on) | defaults |
| 7 | pair `home_duo_1` or automatic `PromoBanners` | `bazaar.banner_pair` | max 4, duplicable | `slides` (max 2, 1200×400 / mobile 1200×600), `fallback` `automatic \| none` | `{ source: legacy "home_duo_1", fallback_slice: [0,2] }` |
| 8 | `CategoryTiles` | `bazaar.category_tiles` | unique | `title` | `divider_before: band` |
| 9 | `BestSellers` | `bazaar.best_sellers` | unique | `title`, `count` 3–9, `rank` best_selling \| trending | `divider_before: band` |
| 10 | per-category `ProductRail`s (`rails`) | `bazaar.category_rails` | unique | `max_rails` 0–8 | defaults |
| 11 | pair `home_duo_2` or automatic `PromoBanners` | `bazaar.banner_pair` | (as 7) | | `{ source: legacy "home_duo_2", fallback_slice: [2,4] }` |
| 12 | curated home collection rails, else featured picks (`rails.collections`, `rails.featured` per `collections_fallback`) | `bazaar.home_collections` | unique | `featured_title` (default `bazaar.home.featured`) | defaults |
| 13 | `ProductRail` top rated | `bazaar.top_rated` | unique | `title`, `min_rating` select 4 / 4.5 | defaults |
| 14 | `BrandRow` | `bazaar.brands` | unique | `title` | `divider_before: band`, `divider_after: band` |
| 15 | `ProductRail` newest | `bazaar.newest_rail` | unique | `title`, `count` 4–16 | defaults |
| 16 | `RecentlyViewedRail` | `bazaar.recently_viewed` | unique | `title`, `subtitle` | defaults |
| 17 | `TrustStrip` | `bazaar.trust_strip` | unique, position last | none | defaults |

New types (not in the default composition; addable from the gallery):

| Section type | Purpose | Settings |
| --- | --- | --- |
| `bazaar.collection_rail` | One chosen collection as a rail (the composable way to feature a collection) | `collection` (required), `title` (defaults to the collection's title), `count` 4–16, `card` select `boxed \| plain` |
| `bazaar.category_rail` | One chosen category's popular products | `category` (required), `title`, `sort` select (popularity/newest/discount), `count` |
| `bazaar.image_banner` | One wide banner (single slide) | `slides` max 1 |
| `bazaar.service_badges` | 3–4 icon + text promises ("ارسال سریع", "ضمانت اصالت") | `icon_items` max 4 from a curated icon list, `tone` |

Common appearance fields (`sections/shared.ts`, F): `divider_before` / `divider_after` segmented `none | band` and, where a section declares it, `tone`. Nothing else visual.

Section width (`widthField` in `templates/bazaar/shared.ts`): segmented `contained` (default: today's look; a document without it reads as contained) `| full` (edge to edge, Digikala-style), on `bazaar.hero` and `bazaar.image_banner` only: a single wide artwork is the one thing that reads better edge to edge. Grids of tiles (promo tiles, banner pairs), the deals band, the pill-shaped promo strip, rails and the listing / product placements (they sit under a title row or beside the filters and buy box) stay contained. Rendering: the home lays its sections on `shop-grid` (a three-track grid whose middle track is the container's inner width; no `100vw`, so no horizontal scroll under a desktop scrollbar) and `SectionWidth` (`templates/bazaar/ui/section-width.tsx`) spans a `full` section across all three; the `bleed-*` helpers (square corners, a 28rem height cap on wide screens with the artwork centre-cropped, copy, arrows and phone dots at the container's inner edges, a full-width opener flush under the header) follow the same `data-setting-width` attribute. Images ask for `sizes="100vw"` when full (and always in the canvas, where the width flips without a render). The banner model has no focal point: the crop is centred. The hero's generated product slides stay contained.

Insert rules: `main` accepts every home type above. `max 25` sections. The hero is "first" by preference (hint, not a hard rule).

### 5.2 Product page (`product`)

Zones in render order: `buy_box` (**locked**: toolbar, breadcrumbs, gallery, deal strip, title block, variant picker, key features, stock line, buy box, sticky buy bar, purchase sheets, the desktop mini buy box) · `details` (dynamic; the 9-column column next to the mini buy box on desktop) · `rails` (dynamic; full width below).

| Today (`views/product.tsx`) | Section type | Zone | Limits | Settings |
| --- | --- | --- | --- | --- |
| description ("معرفی") | `bazaar.pdp_description` | details | unique, **required** (hide allowed) | `collapsed_height` segmented short/medium/tall |
| specs table | `bazaar.pdp_specs` | details | unique, required | `title` |
| reviews | `bazaar.pdp_reviews` | details | unique, required | `title` |
| related rail | `bazaar.pdp_related` | rails | unique | `title`, `count` |
| more from brand | `bazaar.pdp_more_from_brand` | rails | unique | `title` |
| recently viewed | `bazaar.pdp_recently_viewed` | rails | unique | `title` |
| — (new) trust items | `bazaar.pdp_trust` | details, rails | unique | reuses `shell/TrustBadges` content; `tone` |
| — (new) badges | `bazaar.service_badges` (shared type) | details | max 2 | `icon_items` |
| — (new) a collection | `bazaar.collection_rail` (shared type) | rails | max 3 | as on home |

`SectionNav` (the sticky in-page tabs) is **derived** from the visible `details` sections in order (intro/specs/reviews anchors keep their ids), so reordering in the editor reorders the tabs too. A section whose data is empty for the current product (no description, no specs) renders nothing for shoppers, exactly like today.

Default composition: `details: [description, specs, reviews]`, `rails: [related, more_from_brand, recently_viewed]` with the separators of today.

### 5.3 Listing / category (`listing`)

Applies to `/category/[slug]` (both the landing and the listing modes) and the grid settings also to `/products`. Search, deals and collection pages keep their own layout in v1 but honour `card_style`.

Zones: `landing` (dynamic; shown only on a category **with sub-categories and no filters in the URL**, i.e. today's `CategoryLandingView`) · `above_grid` (dynamic; rendered in `ListingView`'s `above` slot, above the chip bar) · `grid` (**locked**: chips, filters, sort, results, pager).

| Today (`views/category.tsx` landing) | Section type | Zone | Settings |
| --- | --- | --- | --- |
| sub-category tiles | `bazaar.cat_subcategories` | landing | `title` |
| category deals band | `bazaar.cat_deals` | landing | `title` |
| price shortcut tiles | `bazaar.cat_price_tiles` | landing | `title` |
| ranked best sellers | `bazaar.cat_ranked` | landing | `title` |
| newest rail | `bazaar.cat_newest` | landing | `title` |
| featured rail | `bazaar.cat_featured` | landing | `title` |
| "see all products" CTA | `bazaar.cat_see_all` | landing | **required**, position last |
| — (new) | `bazaar.image_banner`, `bazaar.collection_rail`, `bazaar.service_badges` | landing, above_grid | as defined |
| — (new) category hero | `bazaar.cat_banner`: the current category's image + name + short copy | above_grid | `show_count` toggle, `tone` |

Page settings: `default_sort` select over `SORT_OPTIONS` (`default` = the shop's own order, `popularity`, `newest`, `price_asc`, `price_desc`, `discount`…; it applies only when the URL has no `sort`, so shared links keep working) and `card_style` segmented `standard` (`ProductCard variant="grid"`, today) `| dense` (`compact`) `| list` (`row` on phones, grid on desktop).

Default composition: `landing` = today's landing order; `above_grid` = empty; `default_sort: default`; `card_style: standard`.

Per-category overrides are **out of v1** (the `pages` key grammar reserves `listing:category:<id>` for later; the validator refuses it today).

### 5.4 Content pages (`content`, merchant pages)

A merchant's own pages (About, FAQ, the policies, landing pages; [`pages.md`](pages.md)) are edited in the Composer like the fixed pages, but each page's body is its own document (`PageDocument`, stored on the page row, published per page) and never part of the design. The manifest's `contentPage` definition (`pageDefinitionOf(manifest, "content")`) has one `main` zone (the page sections `page_heading`, `rich_text`, `faq`, `contact_details`, `spacer`, plus reused home, banner and `cat_text` sections) and the site footer.

- **Rendering.** `/pages/{slug}` is resolved by the proxy to the internal `/pages/{id}`; the bazaar route renders `withPageComposition(design, page.document.page)` with `mergeRefs(design.refs, page.refs)` as one `ResolvedDesign` and runs `<Zone page="content" zone="main" renderers={CONTENT_RENDERERS}>` (`templates/bazaar/composer/content/`). In the editor's frame it renders the page DRAFT (or `?_cmpv=<id>&_cmpt=page`, a page version); shoppers get the live version from the cached `publishedPage` loader.
- **Page target.** The editor opens either a fixed page or a content page (`?page=page:<id>`, `parseDesignTarget` from `@raayti/shared/composer-target`). On a content page the store's document is the design with the page shown as `content` (`state/page-target.ts`), so commands, the outline, frame patches and hints run unchanged; the autosaver splits the view and PUTs each changed part to its own endpoint with its own revision (`design`, `pages/{id}/design`); undo stacks are kept per target (a content page's steps are rebased onto the current design when it is reopened); publish, discard and versions act on the open target, and a page publish can ship the design's pending changes in the same transaction. A page trashed or deleted while open stops its autosave and shows a blocking notice with its unsaved body as a JSON download.
- **Switcher.** The top bar's page switcher (`pages-ui/page-switcher.tsx`, Base UI Combobox; search from nine pages) lists the store pages, the merchant's pages with their status, and "New page…" (preset + title → `POST composer/pages` → opened).
- **Fields.** `rich_text` is written **in place on the canvas** (see "Rich text, written in place" below); its settings row only shows how to write, the current language's word / character count against the cap, and "Write on the page". `faq_items` is a sortable list of collapsible question rows; both commit only values the package accepts.
- **Rich text, written in place.** A click on a formatted text in the canvas frame starts its writer (`frame-agent/rich/`, tiptap, loaded lazily inside the frame the first time a page holds one): it mounts in an empty slot the renderer puts next to the text in edit mode (`data-cmp-rich-slot`; the page's own rendering, `data-cmp-rich`, is hidden while the writer shows), with the template's own classes, so writing looks exactly like the published page. The schema is the model (h2 / h3 without marks, paragraphs, quotes of paragraphs, lists of one-paragraph items, dividers; bold, italic, structured links): what the writer shows is what is stored. Writing is chrome-free: no box, tint or ring around the text (the caret is the affordance), and while it lasts the canvas hides its own outline, name chip, section toolbar and "+" seams for that section (the frame's `rich-editing`). The chrome that remains is small and appears only where needed: a compact selection toolbar above the selection (Base UI Toolbar: bold, italic, link, block types, Done), a "/" block menu under the caret's line (icon + label; the Markdown shortcut is a tooltip), a "+" in the gutter of an empty line when there is one, Markdown shortcuts (`## `, `- `, `1. `, `> `, `---`) and Ctrl/⌘+B / I / K. A quiet note under the text appears only for a problem (`checkRichRun` limits) or once the text is within 10% of its cap; the settings row shows the counts and a Done button while writing. Esc or a click outside ends writing, and the text then shows tidied exactly as shoppers get it. Paste is cleaned (`paste.ts`: Word lists become real lists, scripts / styles / media / unknown markup go, Persian text and the ZWNJ stay). The writer sends structured documents (`rich-commit`, debounced 220 ms, never markup); the shell checks them like any edit and owns undo / redo (Ctrl/⌘+Z in the writer asks it: typing coalesces, a paste or a block / format change is its own step). Links open the shell's link picker over the selection (`rich-link` → `rich-link-set`). The canvas follows with `riches` patches and no server render (the table of contents re-renders when a level-2 heading changes).
- **Hints.** The package's page rules get the page meta (`empty_page`, `legal_review`, `missing_seo_description`); the editor adds `placeholder_left` (a `⟦…⟧` blank in a language the page has a title in: publishing is refused), and on the footer `path_link_to_page` (a typed `/about` that names a page) and `legal_page_not_linked`.
- **Canvas speed.** Every look a merchant flips without new data (heading alignment, spacer size, text width) is a `data-setting-*` attribute patch; titles, intros and notes are inline-editable text patches. Rich text is written in the frame itself (structured patches, no render); FAQ edits need the server and re-render the frame once saved.

---

## 6. Rendering runtime

Lives in `apps/web/src/composer/runtime/**` (template-agnostic) and each template's `templates/<key>/composer/**` (renderers).

### 6.1 Renderer registry (per template)

```ts
/** templates/bazaar/composer/registry.ts */
export interface SectionRenderer<S = Record<string, unknown>> {
    /** Server component. Returns null when there is nothing to show (empty data). */
    Component: (props: SectionProps<S>) => ReactNode | Promise<ReactNode>;
    /** Data this section needs; started before rendering so nothing waterfalls. */
    load?: (ctx: PageContext, settings: S) => Promise<unknown>;
    /** Shown while a streamed section resolves (reuses home-skeleton parts). */
    Skeleton?: () => ReactNode;
}
export const BAZAAR_RENDERERS: Record<string, SectionRenderer>;
```

A unit test asserts `Object.keys(BAZAAR_RENDERERS)` equals the manifest's section types (no type without a renderer, no renderer without a type).

Loaders go through `lib/data.ts` and are wrapped in React `cache()` keyed by their query, so the hero, the featured rail and the home collections still share one `productRail(FEATURED_RAIL)` call per request (today's "fetched once per render" property).

### 6.2 Page render

```ts
/** composer/runtime/render-zone.tsx */
<Zone page="home" zone="main" composition={page} context={ctx} renderers={BAZAAR_RENDERERS} edit={editState} />
```

1. `resolveDesign()` (§6.4) returns the published (or draft, or default) design.
2. `normalizeDesign()` (package) drops unknown types, migrates old versions, fills defaults, drops invalid settings to defaults: **an invalid or unknown section is skipped, never a broken page**.
3. **Preload**: for every visible section, call `load()` (promises started in parallel, not awaited).
4. **Streaming preserved**: the **first 3 visible sections** of the first dynamic zone render without a Suspense boundary (awaited, like today's above-the-fold `top`); every later section gets its own `<Suspense fallback={Skeleton}>`. With the default composition this keeps today's behaviour (hero / promo strip / shortcuts awaited; the rest stream) while letting reordered pages stream correctly.
5. Each section renders inside `<SectionFrame>`: a `div` with `data-section={type}` (and in edit mode `data-cmp-id`, `data-cmp-zone`), device visibility classes (`max-lg:hidden` / `lg:hidden`, the template's breakpoint), and the divider bands. The zone is a `flex flex-col` with the page's gap, so section order is CSS-orderable in the editor (§7.5).
6. Errors: each section is wrapped in a small client `SectionBoundary` (class error boundary): shoppers get `null` (and the error is reported like any render error), editors get a "this section failed to render" placeholder with the error code.

Home becomes:

```tsx
export default async function HomePage({ params }) {
    const { locale } = await params; setRequestLocale(locale);
    const now = Date.now();
    const [shell, design] = await Promise.all([getBazaarShell(), resolveDesign("bazaar")]);
    return <HomeView brand={shell.brand} tree={shell.tree} now={now} page={design.pages.home} edit={design.edit} />;
}
```

`views/home.tsx` keeps the `<h1 className="sr-only">` and the `Container`; its body becomes `<Zone zone="main" …/>`. The old hand-written `CategoryBlocks` / `LowerRails` disappear into section renderers.

### 6.3 Visual parity guarantee

F ships a Playwright check (`apps/web/scripts/composer-parity.mjs`): screenshot `/` for electro at 390px and 1440px on `main`, then on the branch with no design row; diff must be zero (allowing countdown digits masked). This is the merge gate for F's home migration.

### 6.4 Published vs draft resolution

```ts
/** composer/runtime/resolve-design.ts (server-only) */
export const resolveDesign = cache(async (template: string): Promise<ResolvedDesign> => {
    const edit = await editorContext();            // validates the editor cookie with the API, or null
    if (edit) return { ...(await getDraftDesign(edit)), edit };      // no-store, never cached
    const published = await getPublishedDesign(template);           // GET /storefront/design
    return published ?? defaultDesign(template);                    // manifest default composition
});
```

- **Shopper**: `GET /api/v1/storefront/design?template=bazaar` → published document resolved for the request locale (media → `{ url, width, height }`, collection/category refs → `{ id, slug, title }` or absent, slides with their schedule windows). Bentocache: key `CacheKeys.storefrontDesign(tenantId, template, locale)`, tag `CacheTags.storefrontDesign(tenantId)`, TTL 30 min, grace 24 h. **Slide schedules are applied per request after the cache read** (exactly like `/storefront/placements`). Invalidation: publish, restore, and any write that changes a referenced entity's public face (collection rename/visibility via the existing `collectionsChanged`, media delete) also delete `storefrontDesign`.
- **No published version** → `{ data: null }` → the web renders the manifest default composition (code), so today's shops keep rendering today's layout with zero data.
- **Editor**: the draft comes from `GET /api/v1/composer/design` with the editor session, `cache: "no-store"`, never through Bentocache, never in a shared cache.
- **Theme**: shoppers keep getting branding from `GET /storefront/tenant` (already fetched by the proxy, before first paint), which publish keeps in sync (§9). In edit mode the layout uses the draft theme instead.

### 6.5 Caching and HTTP

Storefront pages are already dynamic (they read cookies), so Next sends `private, no-store`. Additionally the proxy, when the editor cookie is present, adds `Cache-Control: private, no-store`, `Vary: Cookie`, `X-Robots-Tag: noindex`. **All** shop responses get `Content-Security-Policy: frame-ancestors 'self'` (the canvas frame is same-origin; nobody else may frame the shop).

### 6.6 The default template

`default` registers no manifest. Its pages never call `resolveDesign()`. The only thing it sees is the branding projection (§9), which keeps the existing palette/logo/font contract, so it does not change.

---

## 7. Editor architecture

### 7.1 Lazy boundary and edit-mode detection

- The editor shell is its own root route tree **outside** the template trees: `apps/web/src/app/%5F%5Feditor/` (the `%5F` prefix makes a real `/__editor` URL; a plain `_folder` would be a private, unroutable folder). It has its own root `layout.tsx` and stylesheet (`composer/editor/editor.css`, a Tailwind entry scanning `src/composer/editor/**` and the bazaar `ui/` it reuses). The proxy matcher excludes `__editor` (like `api` and `platform`).
- `/__editor/page.tsx` (server): validates the editor cookie via `GET /composer/session`; no valid session → `notFound()` (a shopper sees the platform 404, never a hint the route exists). Valid → renders `<EditorShellMount initial={…}/>`, a client component whose only job is `const Shell = dynamic(() => import("#/composer/editor/shell"), { ssr: false })` plus a skeleton.
- **Frame mode**: the canvas iframe loads the real shop URL with `?_cmp=frame`. The proxy honours `_cmp=frame` **only** with the editor cookie present. The template layout, in edit mode, renders `<FrameAgentMount/>` (dynamic import of `#/composer/editor/frame-agent`). Shoppers' RSC payloads never reference either mount, so **shoppers download zero editor bytes**.
- **Verification** (CI-able script `apps/web/scripts/composer-bundle-check.mjs`, F): after `pnpm --filter @raayti/web build && start`, Playwright opens home, a product and a category as a shopper, collects every JS response, and fails if any contains the sentinel string `__raayti_composer_editor__` (exported from the shell and the agent) or dnd-kit's `DndContext` marker. A second run with an editor session asserts the sentinel *is* loaded (the check is alive).

### 7.2 Editor shell layout

```
┌ top bar ─────────────────────────────────────────────────────────────┐
│ [shop logo] Page: [خانه ▾]  [fa|en]   ↶ ↷   📱|🖥   status · Versions · Theme · [Publish] · Exit │
├ outline (start side, 280px, collapsible) ┬ canvas ──────────────────┤
│ 🔒 سربرگ                                  │  ┌ iframe (100% or 390px) ┐│
│ ⋮⋮ بنر اصلی            👁 ⚙              │  │  real page, draft       ││
│ ── + ──                                  │  │  + overlay layer (shell)││
│ ⋮⋮ نوار پیشنهاد         👁 ⚙              │  └────────────────────────┘│
│ …                                        │                            │
│ 🔒 پانویس                                 │                            │
└──────────────────────────────────────────┴────────────────────────────┘
```

On phones (< 768px) the editor still works: outline becomes a bottom sheet, toolbar actions move into the sheet, device toggle hidden (the canvas *is* a phone).

### 7.3 Shell ↔ frame protocol

Same origin, `postMessage` with `targetOrigin = location.origin`, every message validated (`event.origin === location.origin && event.source === frame.contentWindow`, discriminated union parsed with the package's zod schema, unknown messages ignored).

Frame → shell: `ready { page, locale, sections: [{ id, zone, rect }] }`, `rects { sections }` (on scroll/resize/ResizeObserver, rAF-throttled), `hover { id | null }`, `select { id }`, `text-commit { id, field, locale, value }`, `navigate-blocked { href }`.
Shell → frame: `highlight { hover, selected }`, `patch { orders?, hidden?, texts?, attrs? }` (the shell's optimistic view: a zone's order as CSS `order`, sections missing from it removed, per-device visibility, inline texts written into the text node React rendered, attribute-mirrored settings (`attrs: [{ id, key, value }]`: `data-setting-<key>` rewritten inside the section, e.g. a section's width); computed per change by `state/delta.ts`), `theme { css }` (replace `<style id="shop-theme">` text, at most one per animation frame), `scroll-to { id }`, `refresh` (`router.refresh()`, only when a saved change needs the server: see below), `device { mobile | desktop }`. Frame → shell also carries `stale` (a patch the page cannot show: a section it never rendered, a text that falls back to the template's copy, an order its layout cannot express) and `locked` (only the header / footer boxes moved).

**No server render per edit.** A change re-renders the frame from the server only when the page cannot show it from what it already rendered: a new section (insert, duplicate), a non-text setting (data, count, style), a cleared text, page settings, the shop identity, or an order renderers read (the zone's first section, the n-th section of a type). That render is sent once the change is saved; everything else (moves, hiding, removing, typing, undo / redo of those, theme colours) is a patch with zero RSC requests. The frame keeps every patch and re-applies it after each DOM change, so a render landing mid-edit never rolls the canvas back. Link prefetching is off in the frame (navigation is blocked anyway). Measure with `scripts/composer-perf.mjs`.

The frame agent is deliberately small: it reports geometry (document coordinates, posted only when a box moved; never on scroll), handles inline text editing, applies the patches, and blocks navigation (links in edit mode select instead of navigate; a "Preview" toggle in the shell lets the merchant click through without editing).

### 7.4 Canvas overlay

The shell draws **all** chrome (hover outline, label chip, selection outline, floating toolbar, "+" slots, insertion line, lock badges) in an overlay layer positioned over the iframe from the reported rects. Benefits: one React tree owns state; template CSS never fights editor CSS; overlays never alter page layout.

Toolbar (Base UI `Toolbar` + `Tooltip` + `Menu`): drag handle · ↑ · ↓ · hide (menu: phone / desktop / both) · duplicate · settings · delete. Disabled buttons keep focusability and announce the constraint reason.

### 7.5 Drag and drop

- **Outline**: dnd-kit `SortableContext` per zone (vertical list strategy, `restrictToVerticalAxis`), pointer + touch + keyboard sensors, localized `Announcements` + `screenReaderInstructions` (fa/en). Cross-zone moves only where `accepts` allows (e.g. PDP `details` ↔ `rails` for shared types); locked zones are not droppable.
- **Canvas**: the same `DndContext` drives "proxy" draggables in the overlay (one transparent box per section rect). During a drag the overlay captures pointer events, shows the ghost + insertion line, and auto-scrolls the frame (`scroll-to` deltas). On drop: the command runs, the shell sends a `patch` (instant CSS reorder in the frame) and autosave fires; the server render follows only for an order renderers read. The overlay's chrome sits in one layer that follows the frame's scroll with a transform written in the frame's own scroll event (no React render while scrolling); a drag re-renders only its own line + ghost layer.
- Rejected: dragging DOM inside the iframe (cross-document dnd is brittle), HTML5 DnD (no touch, poor a11y).

### 7.6 State, commands, undo/redo

- One editor store (`composer/editor/state/store.ts`, `useSyncExternalStore`, no state library): `{ doc, revision, savedRevision, selection, device, locale, page, lock, history: { past, future }, saveState }`.
- Every change goes through `dispatch(command)` → package op → new immutable `doc` (structural sharing). History entries are **snapshots** `{ doc, label, selection }` (documents are tiny; snapshots are simpler and safer than inverse patches). Cap 100 entries. Coalescing: consecutive `updateSetting` on the same `(id, key)` within 1 s merge into one entry (typing is one undo step).
- Undo/redo = swap snapshots and autosave the result (undo is a real, saved change; the server never needs an undo endpoint).

### 7.7 Autosave (settle-then-persist)

- After a structural command: save after 300 ms quiet; after text/settings: 800 ms quiet; blur/`pagehide`: flush immediately (`fetch(..., { keepalive: true })`).
- One request in flight; later changes coalesce into the next save (latest wins).
- `PUT /api/editor/design { base_revision, document }` → `{ revision, document, warnings }`. Server is the canonicalizer: the client adopts the returned normalized doc if it differs only by normalization.
- Same-value save → 200 with the unchanged revision, **no revision bump, no audit row** (house rule).
- Status pill: "ذخیره شد" / "در حال ذخیره…" / "ذخیره نشد — تلاش دوباره" (exponential retry 1s→30s, offline detection, changes stay local meanwhile).
- `409 E_COMPOSER_STALE` (another tab/editor wrote): fetch latest draft, show "این طرح جای دیگری تغییر کرد؛ آخرین نسخه بارگذاری شد", keep the local history as read-only "your unsaved step" entries that can be re-applied (commands are replayed onto the new base where `can()` still allows).

### 7.8 Lock protocol (soft lock with takeover)

1. Shell loads → `POST /composer/lock { tab_id }`. Free, expired (> 60 s without heartbeat) or own → acquired. Held by someone else → `423 E_COMPOSER_LOCKED { holder: { name }, since }` → shell opens **read-only**: banner "«مینا» در حال ویرایش است · [ویرایش را به دست بگیرید]", canvas selectable for inspection, no toolbar actions, outline not draggable, versions viewable.
2. Holder heartbeats every 20 s (`POST /composer/lock/heartbeat`); a `BroadcastChannel` keeps same-browser tabs informed instantly.
3. **Takeover**: `POST /composer/lock/takeover` (confirm dialog explains the other person will be switched to read-only). Server moves the lock, sets `taken_over_from_user_id`, audits `composer.lock.takeover`.
4. The previous holder learns on its next heartbeat or save (≤ 20 s): `409 E_COMPOSER_LOCK_LOST { by: { name }, at }` → modal "«سارا» ویرایش را به دست گرفت. تغییرهای ذخیره‌نشدهٔ شما در تاریخچه نگه داشته شد." Their pending (unsaved) step stays in their local history; they can **take back** (which is a takeover) and replay it, or leave.
5. Every write endpoint re-checks the lock in the same transaction (`SELECT … FOR UPDATE`); no lock, no write. Release on Exit and on `pagehide` (`DELETE /composer/lock`, keepalive).

### 7.9 Publish, versions, rollback

- **Publish** button enabled when `draft_hash ≠ published hash`. Dialog: summary of changes (pages touched, sections added/removed/moved, theme changed), warnings (empty sections that won't show, expired slides), optional note. `POST /composer/publish { base_revision, note }`.
- **Versions** panel: list (number, actor, relative time, note, "current" badge), **Preview** (frame opens `?_cmp=frame&version=<id>`, read-only), **Restore** (confirm; publishes immediately, resets the draft).
- **Discard draft**: reset the draft to the published version (undoable via local history until the editor closes).

### 7.10 Device preview

Toggle sets the iframe width: desktop = canvas width (min 1024, scaled down with CSS `zoom`/transform when the window is narrower), phone = 390 × device frame chrome. Same composition; hidden sections render collapsed + striped with "پنهان در گوشی/دسکتاپ" in that device so they stay selectable.

### 7.11 Inline text editing

Renderers mark editable text with `editable(sectionId, field)` (a server helper that, only in edit mode, adds `data-cmp-text="<id>:<field>"`). In the frame, a selected section's marked texts become editable on click (`contenteditable="plaintext-only"`), single-line fields commit on Enter/blur, `Esc` cancels; `beforeinput` enforces `maxLength`; paste is plain text; IME composition (Persian keyboards) never commits mid-composition. Edits apply to the frame's current locale; the top-bar fa/en switch reloads the frame in the other locale.

### 7.12 Settings popover and the schema renderer

`SettingsPanel` renders a section's `FieldDefinition[]` via a kind → control map (`composer/editor/fields/*`): text and textarea (one language at a time, see §20), toggle (Base UI `Switch`), select (`Select`), segmented (`ToggleGroup`), range (`Slider` + number), tone (swatch radio group showing the theme's tones), collection/category pickers (searchable `Combobox` over `/api/editor/pickers/*`), link (text + "page in this shop" suggestions), image (drop zone + media library), slides (E), icon items. Desktop: Base UI `Popover` anchored to the toolbar's settings button (flips, max 360px wide, scrolls inside `ScrollArea`); phone: `Sheet` `detent="half"`. Toggles/segmented values use the same settle-then-persist autosave.

### 7.13 Hints and first-run tour

- **One problem, one hint.** `hints-ui/collect.ts` merges the package rules with the server's save warnings and deduplicates per section and per field: a rule and a server warning about the same field (`empty_category` + `picker_empty` on `category`) are one hint, the rule's, and a field never carries two. A required-picker rule speaks with the canvas placeholder's own key (`kit.empty.pick_category` = "یک دسته انتخاب کنید تا این بخش نمایش داده شود"), so the settings panel, the outline badge's tooltip and the empty section on the canvas read the same sentence.
- **Tone.** A section still exactly as the gallery inserted it (`isUntouched`: defaults + one preset, shown on both devices) is not *wrong*, only not set up: its warnings take the neutral `setup` tone (grey dot, "راه‌اندازی" badge, a calm "set up this section" card), never amber. The first real edit turns them into `warning` (a soft amber outline, still worded as guidance).
- **Where they show** (`sectionHintView`): the first set-up step / warning is the settings panel's single summary card at the top, worded as the next step with a "go to «field»" button that focuses it (the field gets a quiet bar beside it, the sentence is not repeated); other hints about a field are one quiet caption under that field; hints that belong to no field (tips, "works best first") are friendly rows under the summary; the toolbar's settings button gets a dot (amber / grey / accent); the outline row gets a badge (the count, or "راه‌اندازی" for a section not set up yet). Tips can be dismissed ("×").
- Built-in rules (v1): hero not first → tip + move_first; carousel with < 3 slides → "برای اسلایدر دست‌کم ۳ بنر بگذارید"; empty collection/category picker → warning "این بخش خالی است: یک کالکشن انتخاب کنید"; a slide without mobile artwork → "روی گوشی تصویر دسکتاپ برش می‌خورد؛ تصویر مخصوص موبایل اضافه کنید"; missing alt text → "برای دسترس‌پذیری، توضیح تصویر را بنویسید"; all slides expired/scheduled → "هیچ بنری الان فعال نیست"; hidden on both devices → "این بخش برای هیچ‌کس نمایش داده نمی‌شود"; two rails with the same source adjacent; page > 15 sections → "صفحهٔ خیلی بلند خریدار را خسته می‌کند"; theme brand colour adjusted for contrast → info "رنگ برند برای خوانایی کمی تیره‌تر شد"; `accent` tone on two adjacent sections → "دو بخش پررنگ پشت‌سرهم چشم را خسته می‌کنند"; no logo → "لوگوی فروشگاه را اضافه کنید".
- **Tour**: 4 anchored popovers (select a section → "+" to add → drag in the outline → Publish), next/back/skip, `Esc` closes, focus-trapped, shown once per user per browser (`localStorage`, guarded), re-openable from the Help menu.

### 7.14 Keyboard and screen readers

- Outline is the complete keyboard surface: `Tab` into the list, `↑/↓` move focus, `Space` pick up / drop (dnd-kit), `Alt+↑/↓` move the focused section one step, `Enter` select + scroll the canvas to it, `S` open settings, `H` hide menu, `Delete` delete (undoable, toast with Undo — no confirm), `Ctrl/⌘+D` duplicate.
- Global: `Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z` / `Ctrl+Y`, `Ctrl/⌘+S` flush save (no-op feedback), `?` shortcut sheet, `Esc` deselect/close.
- Live region (polite) announces saves, moves ("«پرفروش‌ها» به جایگاه ۴ از ۱۲ منتقل شد"), inserts, lock events (assertive for lock lost).
- Focus returns to the moved/inserted item in the outline; dialogs/popovers trap and restore focus (Base UI).
- Editor chrome meets AA in its own neutral palette; all icons have labels; reduced motion disables FLIP/ghost animations.

---

## 8. Security model

### 8.1 Entry (handoff)

1. Admin "Customize shop" is a **form POST** (`target="_blank"`, admin CSRF token) to the admin route handler `apps/admin/src/app/api/composer/launch/route.ts`. It reads `admin_session` server-side and calls `POST /api/v1/admin/composer/handoff { page }` with the bearer. The admin bearer never leaves the admin server.
2. API (auth + admin middleware, i.e. an owner of this shop, + `composerHandoffLimiter` 10/min per user): inserts a handoff token row (sha256 only), 60 s expiry, bound to tenant + user + page; audits `composer.handoff.mint`; returns `{ start_url: "<shop origin>/__editor/start?t=cht_…", expires_at }` built from the tenant's primary storefront host (`shopUrlFor(slug)`, with a `SHOP_URL_TEMPLATE` env for dev/spin).
3. The admin route answers `303` to `start_url`.
4. Shop `GET /__editor/start?t=…` (route handler, outside the proxy): tenant from **Host** only; calls `POST /api/v1/composer/sessions { token }` with `X-Raayti-Tenant`. API consumes atomically: `UPDATE composer_handoff_tokens SET consumed_at = now() WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING …` under RLS — a token minted for another tenant is invisible (404), a reused/expired one fails (410/404 with the same generic message). It re-checks the user (a live owner of this tenant), creates the session, audits `composer.session.start`.
5. The route sets `__Host-raayti_editor=<ces_…>; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=<min(idle, absolute)>` and returns **200 with a tiny interstitial** (no-store, `Referrer-Policy: no-referrer`, strict CSP, no third-party anything) that `location.replace("/__editor?page=…")`. Why not a 302: a SameSite=Strict cookie is not sent on a navigation chain that started cross-site (Firefox drops it after any cross-site redirect; behaviour varies by browser), so the follow-up navigation must originate from a same-site document. The interstitial also removes the token from the address bar/history.
6. Failure → interstitial with "لینک ویرایش منقضی شده؛ از پنل مدیریت دوباره «سفارشی‌سازی فروشگاه» را بزنید" and a link to the admin.

Token hygiene: the `t` query param is redacted in Caddy/Next/API access logs (F adds the redaction); single use + 60 s makes a leaked URL useless.

Dev note: `__Host-` requires `Secure`; the spin serves HTTPS via Caddy. For plain-HTTP local dev (`*.shops.localhost:3000`) the cookie name drops the prefix and `Secure` (same helper as `secureRequest()`), never in production.

### 8.2 Session cookie

Separate from the shopper `raayti_session` (an editor can also be signed in as a shopper; neither affects the other). Rolling: every BFF response re-sets `Max-Age` to `min(idle_expires_at, absolute_expires_at) - now`. Exit (`DELETE /composer/session`) revokes server-side and clears the cookie. Revocation is server-side truth: a stolen cookie dies when the session is revoked, the user loses the permission, is deleted/demoted, or 8 h pass.

### 8.3 Every request (BFF + API)

**BFF** `apps/web/src/app/api/editor/[...path]/route.ts` — an explicit **allowlist** table `{ method, pattern, upstream, bodyLimit, kind: "json" | "multipart" }`, never a blind proxy:

- cookie present, else 401 (and clear);
- writes (non-GET): `Sec-Fetch-Site` must be `same-origin`, `Origin` must equal the request's public origin, header `x-composer: 1` required (forces a CORS preflight cross-site), `Content-Type` JSON (multipart only for media), body ≤ limit (JSON 300 KB, media 10 MB);
- tenant from Host only (`apiServer({ tenantFromHost: true })`-equivalent editor client from `lib/api.ts`, the only SDK factory);
- forwards `X-Raayti-Editor`, `X-Raayti-Tenant`, `Accept-Language`, `X-Composer-Tab`; never forwards shopper cookies;
- responses: `Cache-Control: private, no-store`, `Vary: Cookie`; upstream 401 → clear the cookie.

**API** `composer_session_middleware` (new, named `composerSession`, kept off `ctx.auth` like `platformAuth`):

1. `X-Raayti-Editor` → sha256 → session row under RLS (tenant from `X-Raayti-Tenant`); missing/revoked/expired → 401 `E_COMPOSER_SESSION`.
2. Session tenant must equal the request tenant (defense in depth on top of RLS).
3. User still exists and is a live owner of this tenant (`isShopOwner(user)` + same tenant) → else revoke every session of that user (`reason: user_disabled`) + 403.
4. Rolls `idle_expires_at` (throttled write).
5. Write routes additionally: lock held by `(session, X-Composer-Tab)` (`FOR UPDATE`), optimistic `base_revision` check (409 `E_COMPOSER_STALE`), full `validateDesign` (422), size cap (413).
6. Limiters (new, `start/limiter.ts`): `composer_handoff` 10/min/user, `composer_exchange` 10/min/IP, `composer_writes` 120/min/session, `composer_publish` 10/min/session, `composer_media` 30/min/session, heartbeat exempt from writes budget but capped 6/min/tab.

All composer responses: `Cache-Control: no-store`.

### 8.4 Draft isolation

- Drafts are served **only** by `/api/v1/composer/*` (session-gated). `/storefront/design` reads `published_version_id` exclusively; a test asserts a draft change is invisible there.
- Bentocache never stores drafts. Pages rendered with an editor cookie are `private, no-store` and `Vary: Cookie`; the frame param without a valid session is ignored.
- Version preview is session-gated too.

### 8.5 Validation on the server

Every write runs `validateDesign` with the API `RefResolver` (§4.5): known types only, schema'd settings, locked zones, per-page/zone constraints, unique/max counts, 25-section cap, 256 KB cap, text limits + plain text + bidi/control rejection, links (`normalizeLink`), **media must belong to the tenant** (RLS lookup of every `media_id`), collections public + tenant's, categories tenant's, slide schedules sane, theme enums (§9). The stored draft is the **normalized** output.

### 8.6 Tests (Japa, `tests/functional/composer/*.spec.ts`, each with `assertAgainstApiSpec()` on 2xx)

Handoff: unauthenticated 401 · customer 403 · another shop's owner 403 · owner 200 · a second owner 200 · rate limit 429 · audit row written.
Exchange: valid → session + audit · reuse → fail · expired (61 s, time-travel) → fail · token from tenant A at tenant B's host → 404 · owner demoted between mint and exchange → 403 · exchange limiter.
Session: missing/garbage header 401 · revoked 401 · idle expiry 401 · absolute 8 h cap 401 · session of tenant A with `X-Raayti-Tenant` B → 401 · owner demoted to customer mid-session → 403 and session revoked · owner account deleted → 401 (sessions go with it).
Design read/write: GET materializes default once · PUT without lock 423 · PUT with another tab's lock 423 · stale `base_revision` 409 · same-value PUT → no revision bump, **no audit** · unknown type 422 · section in locked zone 422 · section not allowed in zone 422 · second unique 422 · 26 sections 422 · doc > 256 KB 413 · text too long 422 · `<script>` / `<b>` in text 422 · RLO character 422 · links `javascript:alert(1)`, `//evil.com`, `data:…`, `/\evil` 422 and `/category/x`, `https://x.ir` OK · media id of another tenant 422 · non-public collection 422 · normalization drops unknown setting keys.
Publish/versions: publish creates version 1, sets pointer, writes branding projection, busts `storefrontDesign` + `storefrontTenant`, audit · identical republish no-op · restore creates version n+1 with `restored_from_id` and resets draft · versions list paginated (TableView) · preview of another tenant's version id 404.
Lock: acquire free · acquire held 423 with holder name · heartbeat · expiry after 60 s lets another acquire · takeover moves lock + audit · old holder heartbeat 409 `E_COMPOSER_LOCK_LOST` · release.
Storefront design: no version → `data: null` · returns published not draft (draft edited after publish stays invisible) · schedule filter per request · cache cold-miss / warm-hit / invalidation after publish / spec assertion (the 4 mandatory cache tests) · locale segment.
RLS: with the `raayti_app` role, a query without the GUC sees zero composer rows; cross-tenant reads by id return nothing.
Members: `/auth/me` `user.role` is the membership role (`owner` / `admin` / `staff`) or `customer`, no owner flag and no permission list · the old staff endpoints 404 · an owner row is a membership linked to an account, with no credentials on the row.
Prune job: keeps ≥ 30 latest + current, deletes old.

Web (`node --test`): BFF allowlist + origin/`Sec-Fetch-Site`/header checks (pure function `checkEditorRequest`), cookie attribute builder (`__Host-` prefix, Strict, Secure, httpOnly, path), proxy matcher excludes `__editor`, `_cmp=frame` ignored without cookie, render plan (first 3 awaited, rest streamed; hidden classes; unknown type skipped), renderer ↔ manifest parity.
Package (vitest): every op + `can()` reason, validator tiers, hint rules, default compositions validate clean, text/link rules (fuzz table), migrations, theme projection.
Playwright (scripts, F + A): bundle check (§7.1), parity screenshots (§6.3), full handoff flow (admin click → editor loads → edit → publish → shopper sees it), takeover with two browser contexts, keyboard reorder in the outline with announcements.

---

## 9. Theme panel and branding migration

### 9.1 What moves

The admin **Branding** settings page (name, tagline, font, logo, favicon, 7-token OKLCH palette) is removed; its job moves to the composer **Theme** panel (top bar → "پوسته"):

| Theme field | Control | Stored (`DesignDocument.theme`) |
| --- | --- | --- |
| Identity: shop name, tagline | text (≤ 120 / ≤ 240, not localized — same as today) | `identity.name`, `identity.tagline` |
| Logo, favicon | image drop zone (media pipeline; SVG sanitized by the API as today) | `identity.logo`, `identity.favicon` (`{ media_id }`) |
| Palette preset | 6 preset cards (accent + neutral + corners + fonts bundles) | `preset` (informational) |
| Brand colour | 16 vetted swatches + "custom" (hex/OKLCH input) | `brand_color` (OKLCH string) |
| Neutrals | segmented `tinted` (today: ramp tinted with the brand hue) / `pure` / `warm` | `neutral` |
| Corners | segmented `sharp` / `soft` (today) / `round` with a live mini preview | `corners` |
| Fonts | 5 vetted pairings shown in their own type | `fonts` |

No other colour input exists anywhere. Sections only pick a `tone`.

### 9.2 Mapping onto the existing engine

- `brand_color` → `palette.accent`. The engine (`lib/tenant/branding.ts#accentFamily` + `templates/bazaar/lib/tokens.ts#bazaarThemeStylesheet`) already derives the neutral ramp, accent family, `accent-ink`, ring and the deal roles with AA. The panel shows the **derived** accent (what will actually render) and a contrast hint when the engine had to shift lightness.
- `neutral` → a new `neutrals(hue, mode)` parameter: `tinted` = today, `pure` = chroma 0, `warm` = fixed warm hue (≈ 70°) at today's tint chroma.
- `corners` → the bazaar radius tokens emitted in the theme stylesheet:

| token | sharp | soft (today) | round |
| --- | --- | --- | --- |
| `--radius-control` | 0.25rem | 0.5rem | 0.75rem |
| `--radius-card` | 0.25rem | 0.5rem | 1rem |
| `--radius-tile` | 0.375rem | 0.75rem | 1.25rem |
| `--radius-banner` | 0.5rem | 1rem | 1.5rem |
| `--radius-sheet` | 0.75rem | 1rem | 1.5rem |
| `--radius-pill` | 9999px | 9999px | 9999px |

- `fonts` → `data-font` on `<html>` + a `--font-sans` / `--font-heading` pair in `styles.css`; fonts declared with `next/font/google` in `lib/fonts.ts` (`preload: false` except the default, so only the chosen family downloads). v1 list (all on Google Fonts, all must be verified for Persian glyphs `پ چ ژ گ ک ی` and Persian digits before shipping):

| key | heading | body | character |
| --- | --- | --- | --- |
| `vazirmatn` (default, today) | Vazirmatn | Vazirmatn | clean, neutral |
| `lalezar` | Lalezar | Vazirmatn | bold bazaar headlines |
| `plex` | IBM Plex Sans Arabic | IBM Plex Sans Arabic | professional, tech |
| `kufi` | Noto Kufi Arabic | Noto Sans Arabic | classic, editorial |
| `readex` | Readex Pro | Readex Pro | modern, rounded |

Latin runs keep Inter as the fallback in every pairing. `font-heading` is applied by the shared section-title primitives only (rail titles, section `h2`s), not sprinkled across components.

- **Presets** (bundles): `teal_market` (electro's look), `amber_light`, `violet_fashion`, `terracotta_beauty`, `forest_organic`, `mono_minimal` — each `{ brand_color, neutral, corners, fonts }`. Applying a preset is one undoable command.

### 9.3 Publishing the theme (projection)

On publish, the API writes the `branding` settings group from the theme (`name`, `tagline`, `logo_media_id`, `favicon_media_id`, `font` = fonts key, `palette_accent` = brand colour, new keys `corners`, `neutral`; other palette keys untouched) **in the publish transaction**, then busts `CacheTags.storefrontTenant`. `StorefrontTenant.branding` gains optional `corners` and `neutral` (defaults `soft` / `tinted`) and the `font` enum grows to the pairing keys (the default template maps any non-`inter` key to Vazirmatn, so it renders as before). Result: the proxy's existing tenant fetch carries the published theme before first paint; the default template keeps working untouched.

The admin `PATCH /admin/settings/branding` is **retired** (returns `410 E_MOVED_TO_COMPOSER`) so nothing bypasses draft/publish; `GET` stays for any reader. The first materialized draft copies today's branding settings into `theme`, so nothing changes until the merchant edits.

### 9.4 Live preview

Theme edits apply instantly: the shell computes the stylesheet with the same pure functions (`bazaarThemeStylesheet(theme)`; they are DOM-free) and posts `theme { css }` to the frame, which replaces `<style id="shop-theme">`. A colour drag repaints the canvas at most every 80 ms (a theme swap restyles the whole page); the logo and the shop name trigger a frame render after autosave. In edit mode the bazaar root layout renders from the **draft** theme.

---

## 10. In-site banners, admin removals, the "Customize shop" entry

### 10.1 Editing banners on their section

Banner-bearing sections (`bazaar.hero`, `bazaar.promo_tiles`, `bazaar.banner_pair`, `bazaar.image_banner`) carry a `slides` field. The slides editor (E) in the settings popover:

- a **drag-and-drop strip of slide thumbnails** (dnd-kit sortable, keyboard accessible) + "Add";
- per slide: **drop an image** (desktop, required) and optional mobile image → uploaded through `POST /api/editor/media` → API `POST /composer/media` → the existing media pipeline (`ingestFile`: rotate, cap 2000px, WebP q80, metadata strip, SVG sanitize, object storage `tenants/{id}/media/…`), or pick from the media library; the drop zone shows the recommended size and a crop preview at the section's aspect (from the existing placement sizes);
- link (with shop-page suggestions), alt text (fa required, en optional), optional title/subtitle/CTA per locale, schedule (start/end with Jalali date picker; end exclusive like today), all validated by the same rules as `banner_validator.ts`;
- canvas: dropping an image file **onto** a banner section on the canvas adds a slide (overlay drop target).

Slides live in the design document, so they follow **draft → publish → versions** (the old banners table went live immediately, which the composer must not do).

### 10.2 Legacy banners (zero-change migration)

The default composition's banner sections carry `settings.source = { legacy_placement: "home_hero" | "home_promo" | "home_duo_1" | "home_duo_2" }` and no slides. Their renderers read `/storefront/placements` exactly as today (including the generated-hero and automatic-pair fallbacks). The first time an editor opens such a section's settings, E's **adoption** step copies the live + scheduled banners of that placement (media ids, link, translations, window, order) into `slides` and clears `source` — as a normal, undoable draft change. Published shops keep rendering from `banners` until that draft is published. The `dev:demo-banners` seeder keeps working for un-adopted shops.

After the Banners tab is removed, the admin banner **write** endpoints (`POST/PATCH/DELETE /admin/banners`, `/reorder`) are retired (`410 E_MOVED_TO_COMPOSER`); reads stay for adoption; the table is dropped in a later cleanup once every tenant has adopted (out of v1).

### 10.3 Admin removals and the entry point

- **Remove** from the admin: the Banners tab (`/banners` route, `views/settings/banners/**`) and the Branding tab (`/branding` route, `views/settings/branding/**`), their `SettingsNav` entries and message keys. Both old URLs redirect to `/design` (below).
- **Add**: a **"سفارشی‌سازی فروشگاه" (Customize shop)** button in the admin top bar (visible only with `design_storefront`), and a `/design` page under Online store ("طراحی فروشگاه"), the hub for the shop's look: a preview of the shop, the Customize button, what is live and waiting (`GET /admin/composer/status`: version, draft, who is editing, the last five versions), one entry tile per page type, the template and the admin pages that feed the design (see `apps/admin/AGENTS.md`, "Shop design"). Product data, deals, collections and the merchandising fallback switches **stay** where they are; sections only point at them.

---

## 11. Who may edit: owners only

**Superseded (owner decision, 2026-11-30): there are no staff, roles or permissions.** v1 shipped a `design_storefront` grant, a `user_permissions` table and a Staff page; all of it was removed by `1750020000000_owners_only`.

- A shop's staff are memberships of global accounts (`owner` / `admin` / `staff`); owners and admins may design it.
- The single check is `isShopOwner(user)` (`#services/shop_owner`) plus "the user belongs to this tenant": the admin middleware applies it to `POST /admin/composer/handoff`, the session exchange re-checks it, and the editor session middleware re-checks it on every request.
- `/auth/me` exposes the member's `user.role` (no permission list); `ComposerUser` is `{ id, name }`; `ComposerStatus` has no `can_design`. The admin shows "Customize shop" to everyone it signs in (owners and admins until P4-admin gates it by role).
- Members join through invitations (the admin's team routes or the console's Members panel) or the console's attach; removing a member is soft (`deleted_at`) and revokes their editor sessions in the same transaction, which releases their lock. The account lives on, and their published versions and audit rows keep naming them.

---

## 12. API surface (F defines all of it up front)

So the parallel builders never touch the OpenAPI files or regenerate the SDK concurrently, **F adds every v1 path + component schema**, implements them, regenerates the SDK, and lands it. A builder needing a spec change coordinates through F (or regenerates after merge — never hand-merge `src/generated`).

Storefront spec (`storefront.v1.yaml`):
- `GET /api/v1/storefront/design?template=` → `{ data: PublishedDesign | null }`
- `POST /api/v1/composer/sessions` `{ token }` → `{ data: { session_token, expires_at, user } }`
- `GET|DELETE /api/v1/composer/session`
- `GET /api/v1/composer/design` → `{ data: { document, revision, published_version, has_unpublished_changes, refs, legacy: { placements } } }`
- `PUT /api/v1/composer/design` `{ base_revision, document }` → `{ data: { document, revision, warnings } }`
- `POST /api/v1/composer/design/discard` `{ base_revision }`
- `POST /api/v1/composer/publish` `{ base_revision, note? }` → `{ data: Version }`
- `GET /api/v1/composer/versions` (TableView) · `GET /api/v1/composer/versions/{id}` · `POST /api/v1/composer/versions/{id}/restore`
- `POST /api/v1/composer/lock` · `POST /api/v1/composer/lock/heartbeat` · `POST /api/v1/composer/lock/takeover` · `DELETE /api/v1/composer/lock`
- `POST /api/v1/composer/media` (multipart) · `GET /api/v1/composer/media` (library, TableView)
- `GET /api/v1/composer/pickers/collections?q=` · `GET /api/v1/composer/pickers/categories?q=`
- `GET /api/v1/composer/samples` → `{ product: { slug }, category: { slug } }` (canvas sample URLs)
- security scheme `composerSession` (header `X-Raayti-Editor`).

Admin spec (`admin.v1.yaml`): `POST /api/v1/admin/composer/handoff`, `GET /api/v1/admin/composer/status` (published version summary for the `/design` page); `/auth/me` carries the member's `user.role` (v1 also had staff endpoints and a `permissions` list, and later an `is_shop_owner` flag, since removed, §11); `StorefrontTenant.branding` gains `corners`, `neutral`, wider `font`. Retired endpoints keep their spec entries with a `410` response documented.

Named component schemas (never inline): `DesignDocument`, `ThemeSettings`, `PageComposition`, `SectionInstance`, `Slide`, `PublishedDesign`, `DesignVersion`, `ComposerSession`, `ComposerLock`, `ComposerIssue`. The section `settings` object is `additionalProperties: true` in OpenAPI; the package is the precise schema.

---

## 13. Dependencies

### 13.1 Chosen (owner-approved)

| Package | Version | Where | Why | Added by |
| --- | --- | --- | --- | --- |
| `@dnd-kit/core` | catalog `^6.3.1` (installed 6.3.1) | `apps/web` (editor only, lazy) | Pointer + touch + **keyboard** sensors, localizable screen-reader announcements, overlay drag; already the admin's `SortableList` engine, so one DnD vocabulary across panels; React 19 OK; tree-shakeable. | F |
| `@dnd-kit/sortable` | catalog `^10.0.0` (10.0.0) | `apps/web` (editor) | Sortable outline lists + `sortableKeyboardCoordinates`. | F |
| `@dnd-kit/modifiers` | catalog `^9.0.0` (9.0.0) | `apps/web` (editor) | `restrictToVerticalAxis`, scrollable-ancestor restriction. | F |
| `@dnd-kit/utilities` | catalog `^3.2.2` (3.2.2) | `apps/web` (editor) | `CSS.Transform` for drag transforms. | F |
| `zod` | catalog `^4.6.7` (4.6.7) | `packages/composer` | Compiles the field descriptors into validators shared by API + editor; already the admin's schema library; zod 4 is fast and supports `zod/mini` if the editor chunk needs trimming. Never shipped to shoppers (server + lazy editor only). | F |
| `tsdown`, `vitest`, `typescript`, `@types/node`, `@raayti/typescript-config` | catalog | `packages/composer` (dev) | Same build/test toolchain as `@raayti/sdk`. | F |
| `@raayti/composer` | `workspace:*` | `apps/api`, `apps/web` | The shared contract (§4). | F |

**No change to `pnpm-workspace.yaml` is needed**: every package above is already in `catalogs.default`. F is the only phase that touches any `package.json` or the lockfile; builders A–E add no dependencies (if one becomes truly necessary, it goes through F/the integrator, never in parallel).

### 13.2 Considered and rejected

- `@dnd-kit/react` / `@dnd-kit/dom` (the new API): pre-1.0, would split the repo's DnD vocabulary from the admin's. Revisit when stable.
- `@atlaskit/pragmatic-drag-and-drop`: excellent for cross-frame native DnD but weaker built-in keyboard/a11y story; we avoid cross-frame drags by design.
- `immer` / `zundo` / `zustand`: snapshot history over tiny immutable documents + a `useSyncExternalStore` store is less code and no extra bytes.
- `driver.js` / `shepherd.js` (tours): own styling/positioning; Base UI `Popover` with an anchor does it within our primitives.
- `motion`: CSS `motion-*` utilities + dnd-kit transforms are enough for v1.
- A rich-text editor for plain text fields: they stay plain by rule (`contenteditable="plaintext-only"`). Formatted text (`rich_text`) is the one place tiptap is used, inside the editor's frame only.

### 13.3 Lint guards F adds (`toolings/lint`, `.oxlintrc.json` overrides)

- `raayti/composer-lazy-boundary`: outside `src/composer/editor/**`, no static import of `#/composer/editor/**` or `@dnd-kit/*` (only `next/dynamic(() => import(...))` in the two mount files).
- `raayti/composer-client-import`: no `"use client"` module outside `src/composer/editor/**` may import `@raayti/composer`.
- Base UI allowed in `src/composer/editor/**` (it is a storefront-side surface built on bazaar `ui/` + Base UI); the default template's restriction is unchanged.

---

## 14. Work split and strict file ownership

*Historical build plan.* The staff / permission pieces it assigns (`permissions.ts`, `user_permissions`, the staff endpoints and the Staff tab) were removed when Raayti went owners only (§11).

### 14.1 Order

**F (Foundation) lands first and is merged.** Then **A, B, C, D, E run in parallel** on branches off F. Ownership below is exclusive during the parallel phase: a builder edits only its paths; anything else is a request to the owner (or to the integrator after merge). Generated files (`packages/sdk/src/generated/**`, `database/schema.ts`) are regenerated by whoever merges last, never hand-merged.

### 14.2 F — Foundation (everything shared)

Owns (creates; afterwards frozen except for fixes, unless handed over below):

- `packages/composer/**` core: `src/core/{types,fields,document,validate,normalize,ops,constraints,hints,links,text,ids,theme-types}.ts`, `src/registry.ts`, `package.json`, `tsdown.config.ts`, tests. **Bazaar manifest skeleton** `src/templates/bazaar/{index,shared}.ts` (F) plus first versions of `home.ts`, `product.ts`, `listing.ts`, `theme.ts`, `banners.ts` (handed over, see below).
- API: migration (all tables §3 + owner flag), models, `app/services/composer/{design_service,publish_service,lock_service,session_service,handoff_service,ref_resolver,theme_projection(stub),prune_job}.ts`, `app/services/permissions.ts`, `app/middleware/composer_session_middleware.ts`, `app/controllers/composer/*`, `app/controllers/storefront/design_controller.ts`, `app/controllers/admin/{composer_handoff_controller,composer_status_controller,staff_controller}.ts`, abilities, `start/routes/composer.ts`, limiter entries, cache keys/tags + invalidation hooks, i18n error keys, OpenAPI for **all** §12 paths, SDK regen, all §8.6 Japa tests for its endpoints, `shopUrlFor` + env, log redaction of `t`.
- Web: `src/composer/runtime/**`, `src/composer/editor/state/**` (store, commands bridge, autosave, history, lock client, API client), `src/composer/editor/protocol.ts` (shell↔frame message schema), `src/composer/editor/shell.tsx` (skeleton: top bar with page switch, save status, undo/redo buttons, Publish/Versions/Exit wired to endpoints, read-only/takeover banner — functional but plain), `src/composer/editor/frame-agent/**` (rects, hover/select, order/hidden, theme swap, navigation block; inline text plumbing), `src/composer/editor/mounts/**`, `src/app/%5F%5Feditor/**` (start, page, end), `src/app/api/editor/[...path]/route.ts` (allowlist), `lib/api.ts` (editor client factory), `lib/data.ts` (`getPublishedDesign`, `getDraftDesign`), `proxy.ts` (matcher, frame param, headers, CSP), `lib/i18n/request.ts` (load `messages/composer/<locale>/*.json`), `messages/composer/{fa,en}/common.json`, `templates/bazaar/composer/registry.ts` + **home renderers as thin adapters** over today's components (parity), `views/home.tsx` + `(home)/page.tsx` migration, edit-mode hooks in `app/bazaar/[locale]/layout.tsx` (draft theme + agent mount), `scripts/composer-{parity,bundle-check}.mjs`, `apps/web/package.json`.
- Admin: `apps/admin/src/app/api/composer/launch/route.ts` only (handoff route handler). UI entry is E's.
- Lint: the §13.3 rules. Docs: this file + AGENTS.md pointers.

Extension points F must expose for builders:

| For | Extension point |
| --- | --- |
| A | `useEditor()` store selectors + `dispatch(command)`, `history.undo/redo`, `can(op)` with reasons, `saveState`, `lock` state + `takeover()`/`release()`, `publish()`, `versions` API client, frame bridge (`frame.on(...)`, `frame.send(...)`, section rects stream), `FieldRenderer` registry (`registerField(kind, Component)`), `editor/ui.ts` re-export module of bazaar `ui/` primitives, `messages/composer/<locale>/editor.json` file created empty. |
| B | Home section definitions in `templates/bazaar/home.ts` (complete for parity), renderer contract `SectionRenderer`, `editable(sectionId, field)` helper, `PageContext` (locale, now, shell brand/tree, edit flag), loaders memoized in `lib/data.ts`, `EmptySectionPlaceholder`. |
| C | `product.ts` / `listing.ts` manifests with parity defaults (zones defined, minimal settings), `<Zone>` usable from any view, `resolveDesign().pages.product/listing`, page-settings access (`pageSetting(page, key)`). |
| D | `theme.ts` manifest with today's values, `ThemeSettings` type + validator hooks in core, `theme_projection.ts` stub called inside publish, frame `theme { css }` message, draft-theme injection point in the bazaar layout (`themeCss(theme)` call site), Theme panel slot in the shell (`registerPanel("theme", …)`). |
| E | `slides` field kind registered with a placeholder control (`registerField("slides", …)`), `POST /composer/media` + library endpoints, `legacy.placements` in the design GET, legacy-source renderer path for banner sections, `/admin/composer/handoff` + launch route, staff endpoints, `/auth/me` permissions. |

### 14.3 A — Editor UX

Owns `apps/web/src/composer/editor/{canvas,outline,toolbar,gallery,panels,fields,history-ui,device,publish-ui,versions-ui,lock-ui,hints-ui,tour,shortcuts,a11y}/**` except `fields/slides/**` (E) and `panels/theme/**` (D); `composer/editor/editor.css`; `messages/composer/{fa,en}/editor.json`; `public/composer/**` gallery thumbnails; Playwright keyboard + takeover scripts. May restyle `shell.tsx` (handed over from F after F lands). Builds: on-canvas hover/selection/toolbar, "+" slots + gallery (thumbnails, groups, search, disabled reasons), canvas + outline dnd-kit, settings popover/sheet with all generic field controls (text with fa/en tabs, textarea, toggle, select, segmented, range, tone, collection/category pickers, link, image, icon items), undo/redo UI + shortcuts, device toggle + phone frame, publish dialog + versions panel + preview + restore, lock/takeover UI, hints UI + first-run tour, full keyboard + live-region a11y.

### 14.4 B — Home section catalogue

Owns `packages/composer/src/templates/bazaar/home.ts` (after F), `apps/web/src/templates/bazaar/composer/home/**`, `apps/web/src/templates/bazaar/home/**` **except** `banner-carousel.tsx`, `promo-tiles.tsx`, `banner-art.tsx` (E), `templates/bazaar/lib/home.ts` (+ tests), `messages/composer/{fa,en}/sections-home.json`, home section thumbnails under `public/composer/home/**` (coordinate names with A). Builds: every non-banner home section with full settings, defaults, presets, inline text (`editable`), empty placeholders, hints, skeletons; the new `collection_rail`, `category_rail`, `service_badges` types.

### 14.5 C — Product page + listing/category compositions

Owns `packages/composer/src/templates/bazaar/{product,listing}.ts`, `apps/web/src/templates/bazaar/composer/{product,listing}/**`, `templates/bazaar/views/{product,category,listing}.tsx`, `templates/bazaar/pdp/**`, `templates/bazaar/catalog/**`, the product/category/products `page.tsx` files under `app/bazaar/[locale]/(shop)/{product,category,products}/**`, `lib/page-models/{product,catalog*}.ts` if needed, `messages/composer/{fa,en}/sections-product.json` + `sections-listing.json`. Builds: PDP zones (`details`, `rails`) with the derived `SectionNav`, new PDP blocks (trust, badges), listing `landing` + `above_grid` zones, `cat_banner`, `default_sort` + `card_style` page settings (also honoured by `/products`, search/deals/collections card style), sample product/category in the canvas.

### 14.6 D — Theme panel + branding migration

Owns `packages/composer/src/templates/bazaar/theme.ts`, `apps/api/app/services/composer/theme_projection.ts`, `apps/api/app/controllers/admin/settings_branding_controller.ts` + its validator/transformer (retire PATCH), `apps/api/app/services/storefront_branding_service.ts`, `apps/web/src/lib/tenant/branding.ts` (+ test), `apps/web/src/lib/fonts.ts`, `templates/bazaar/lib/tokens.ts` (+ test), the theme-token block of `templates/bazaar/styles.css` (radius + font variables only), `apps/web/src/composer/editor/panels/theme/**`, `messages/composer/{fa,en}/theme.json`, and deletion of `apps/admin/src/app/[locale]/(authenticated)/(store-config)/branding/**` + `apps/admin/src/views/settings/branding/**`. Builds: theme panel (identity, presets, swatches + custom with contrast feedback, neutrals, corners, fonts), live preview, projection on publish, `StorefrontTenant.branding` extension consumption, font loading.

### 14.7 E — In-site banners + admin entry + permission UI

Owns `apps/web/src/composer/editor/fields/slides/**`, `packages/composer/src/templates/bazaar/banners.ts` (banner section definitions: `hero`, `promo_tiles`, `banner_pair`, `image_banner`), `apps/web/src/templates/bazaar/composer/banners/**`, `templates/bazaar/home/{banner-carousel,promo-tiles,banner-art}.tsx`, `templates/bazaar/lib/banners.ts` (+ test), `apps/api/app/services/composer/banner_adoption.ts`, `apps/api/app/controllers/admin/banners_controller.ts` (retire writes), `messages/composer/{fa,en}/banners.json`; in the admin: `components/SettingsNav.tsx`, `components/Topbar.tsx` (Customize button), sidebar entries, `app/[locale]/(authenticated)/(store-config)/{banners,design,staff}/**`, `views/settings/banners/**` (deletion), `views/settings/{design,staff}/**`, `messages/{fa,en}.json` (all admin key additions/removals, including the Branding keys after D's deletion), admin tests. Builds: slides editor (DnD strip, drop image, mobile art, link, alt/title/subtitle/CTA per locale, schedule), canvas image drop, legacy adoption, `/design` page + Customize button (form POST to F's launch route, page chooser), Staff tab with the permission switch, redirects from `/banners` and `/branding`.

### 14.8 Ownership conflicts deliberately resolved

- `SettingsNav` and admin messages: **E only** (D deletes route/view folders; E removes their nav entries and keys).
- Home banner sections vs other home sections: E vs B split by type (banner types E, everything else B); `home.ts` default composition references banner types by key only, so B and E don't edit the same file.
- `styles.css`: D edits only the theme-token block; nobody else touches it in the parallel phase.
- `lib/data.ts`, `proxy.ts`, `lib/api.ts`, bazaar root layout: **F only**; builders request additions.
- OpenAPI/SDK: F only (§12).

---

## 15. Risks and open questions

### Risks

1. **Resolved: no role system.** Owners only (§11); the v1 permission rows are gone.
2. **Resolved: owner backfill.** Every admin account is an owner; the owners-only migration deleted the non-owner admin accounts (promoting the lowest-id live admin first in a shop that had no owner), and owners are now managed from the platform console.
3. **API importing a workspace package** is new: the API Docker build (`pnpm deploy --prod --legacy`) must include `@raayti/composer`'s `dist`; turbo `^build` must build it before the API typecheck/build. F verifies the Docker image boots.
4. **Iframe canvas cost**: only changes that need server data are a server round trip (one page render after the save, ~0.3–0.9 s); moves, visibility, removals, texts and theme colours are patched in the frame instantly. A client-side preview path would duplicate rendering and is rejected; a per-section server render is the next step if data settings feel slow.
5. **SameSite=Strict + cross-site entry** relies on the interstitial same-site navigation; must be tested in Chrome, Firefox and Safari (Playwright's three engines).
6. **Audit volume**: auditing every autosave (owner requirement) can add hundreds of rows per session even with settle-debounce. Mitigation: summary payloads; if it hurts, coalesce to one row per session per 5 minutes (needs owner OK).
7. **Visual parity of the home migration** is the riskiest single change (streaming boundaries move from two groups to per-section). The parity screenshots + "first 3 awaited" rule are the guard.
8. **Fonts**: each added family must be verified for Persian glyph coverage and weight availability; a pairing that fails is dropped rather than shipped broken.
9. **Banner adoption** copies media ids into drafts; if a merchant deletes media in the library later, published slides referencing it disappear (the resolver drops missing media) — the editor shows a "missing image" hint.
10. **Next 16 specifics** (`proxy.ts`, `%5F` folders, `dynamic` with `ssr:false` only inside client components): builders must read `node_modules/next/dist/docs` before relying on memory.

### Open questions (not blocking F)

1. Per-category listing overrides (`listing:category:<id>`): v2?
2. Shop name/tagline/favicon moved into the Theme panel's identity group (because the Branding page is removed entirely) — confirm, or keep them in admin General settings.
3. ~~Read-only preview for staff without the permission~~ — moot: there are no staff (§11).
4. Version retention numbers (90 days / latest 30) — confirm.
5. Real-time lock notification via the existing Transmit SSE instead of 20 s heartbeats — worth it later if takeover latency matters.
6. Header/footer content editing (menus, footer contact block) — explicitly v2 per decision 4; the zone model already reserves `header`/`footer`.

---

## 16. Foundation as built (read before extending)

Where the shipped Foundation differs from, or makes precise, the plan above:

- **Package API.** Commands are one `Command` union applied by `applyCommand(doc, manifest, command)` / `canApply(...)` (the named wrappers of §4.7 exist too). Validation is `validateDocument()` (sync) + `validateDesign(…, resolver)` (async refs); `normalizeDesign()` is the read path. The shell ↔ frame protocol lives in the web (`composer/editor/protocol.ts`) with hand-written guards, not zod, so the frame agent stays tiny.
- **Home streaming.** The home awaits its first **5** sections (hero, promo strip, shortcuts, deals, promo tiles: the old above-the-fold group), not 3; `<Zone eager>` sets it per page. Renderers share the old loaders through React `cache` (`templates/bazaar/composer/home/context.ts`), so each API list is fetched once per render whatever the order.
- **Banner pairs.** No `fallback_slice` setting: the n-th `banner_pair` on the page takes automatic banners `2n…2n+1` (`SectionProps.ordinal`). Banner sections carry `source` (`legacy_source` field kind, hidden) and `slides`; the renderer reads the legacy placement while `source` is set, else the slides (`slidesToBanners`).
- **Lock + writes.** The tab id travels as `X-Composer-Tab` on every lock and write request. A write from a tab that does not hold a live lock gets 409 `E_COMPOSER_LOCK_LOST` (with the holder) when someone else holds it and 423 `E_COMPOSER_NO_LOCK` when nobody does. A heartbeat on an expired lock nobody took re-acquires it.
- **Edit mode** requires `?_cmp=frame` AND a valid editor session; an editor browsing the shop normally sees the published shop.
- **Published design payload** is `{ version, document, refs }` with `refs` resolved per locale (media url/size, collection / category slug + title); the draft GET carries the same `refs` plus `legacy.placements`.
- **Not in Foundation (open):** the prune job (§3.2 retention), log redaction of the `t` parameter, the Docker image check for `@raayti/composer` (`pnpm deploy`), the retired-endpoint 410s (D and E own those controllers), and the product / listing pages rendering from their compositions (C).

## 17. Integration notes (builders A–E merged)

- **Top-bar panels share the sidebar.** A registered panel (the theme) opens through `useEditorUi().panel` / `togglePanel` / `closePanel`; opening one closes the settings and the reverse. Superseded by §18: both drill into the single sidebar.
- **Slides live in the settings sheet.** E's `slides` control renders through A's schema-driven settings sheet like every other field; `<CanvasImageDrop/>` stays mounted in the shell.
- **Retired admin tabs redirect.** `/banners` and `/branding` both redirect to `/design`; the admin `Branding` message namespace is gone. `PATCH /admin/settings/branding` and the banner writes answer 410 `E_MOVED_TO_COMPOSER`; the GETs stay (order print views read branding).
- **Theme fonts.** The `readex` pairing became `baloo` (Baloo Bhaijaan 2): Readex Pro has no Persian letters or digits. `font-heading` applies to `SectionHeader` only.
- **Section types not yet unified.** The product and listing blocks keep their own types (`pdp_badges`, `pdp_note`, `pdp_collection`, `cat_collection`, `cat_text`, `cat_banners`, `cat_banner`) next to the home's shared `service_badges` / `collection_rail` and E's `image_banner`; merging them is follow-up work with a document migration.

## 18. Review fixes (security and UX review of the integration)

- **Entry is bound to the admin.** The admin launch route answers a self-submitting form that POSTs `t` (and `locale`) to `/__editor/start`; the token never sits in a URL. The shop forwards the browser's `Origin` to `POST /composer/sessions { token, origin }`, and the API exchanges only when it equals the one admin origin (`adminOrigin()`, every shop's admin lives at `dashboard.<domain>/<slug>`), before spending the token. A GET start link signs nobody in. Provisioning makes the first member the shop's `owner`.
- **Sessions end with the admin's.** Sign-out, a password reset and a password change that signs out other devices revoke the user's editor sessions.
- **Hardening.** Manifest lookups are own-property only (`sectionDefinitionOf`, `pageDefinitionOf`, `ownMap`). Links refuse control, bidi, invisible and `user:pass@` characters. Text treats U+2028/2029 as newlines and strips the BOM, soft hyphen and word joiner. Brand colours are range-checked, and a restore re-validates like a publish. The BFF streams bodies up to the route limit, refuses JSON nested deeper than 32, derives the expected `Origin` from `Host` only, and hands the API only the edge's `X-Real-IP`. A production build always sets `__Host-` + `Secure` (`RAAYTI_EDITOR_INSECURE_COOKIE=1` for a production build served over plain HTTP locally). `/__editor` is `frame-ancestors 'none'`; the edge appends `Vary: Cookie` to editor renders. Heartbeats are limited per session (12/min), uploads to 30/min per session.
- **One sidebar.** The outline, a section's settings (drill-in with a back arrow) and the theme panel share one fixed-width sidebar at the inline start, so the canvas never changes width or zoom. A phone-sized editor keeps bottom sheets, a full-bleed canvas and a bottom action bar with 44px targets.
- **The admin's language.** `raayti_editor_ui` (set by the start route) is the editor's interface language; the preview's content language starts the same, and labels drawn over the page follow the page's direction.
- **Quiet by default.** Opening a banner section previews the legacy banners without writing; the first real change adopts them in the same undo step. The carousel holds still in the frame and shows the slide being edited.
- **Versions.** Each version shows "what changed" against the one before it and opens a read-only preview (`?_cmp=frame&_cmpv=<id>`); restoring over unpublished changes warns first.

## 19. The site-wide footer (decision 4's v2: header stays locked)

The bazaar footer is no longer a locked zone. It is ONE site-wide region of the design, rendered on every page of the shop (composed pages and the rest: cart, account, …) and edited once, from any page, Draft → Publish like everything else.

- **Document (schema 2).** `DesignDocument.site: { zones, settings }` sits beside `pages`. The manifest declares the region (`TemplateManifest.site`: `zones`, `settings`, `maxSections`, `defaultComposition()`); a page shows a site zone by listing the same `ZoneDefinition` with `site: true` (bazaar: every page ends with `FOOTER_ZONE`). Site sections name the pseudo page `SITE_SCOPE` (`"site"`) in their `pages`. One id space covers pages and the site.
- **Validation.** The same walk checks each page and the site (`walkScope`). A page holding a site zone, or the site holding a page type, is refused; a missing `site` is the default (like a missing page). Paths of site issues start `["site", "zones", "footer", i]`.
- **Migration.** `upgradeDocument()` turns a schema-1 document into schema 2 with the default footer (= the hand-written one), on every read and write, so an old tab's save still works. The API migration `1750031000000_composer_design_site_scope` rewrote every stored draft and published version the same way and recomputed their hashes, so "unpublished changes" stays false where it was.
- **Commands.** Unchanged shapes: a command still names `page` + `zone` (+ `id`); `isSiteZone(manifest, page, zone)` routes the write to `doc.site` (`writeZone`), counts and caps use the site's scope, and a move between a page zone and a site zone is refused. `findSection(doc, page, id)` finds footer sections from any page. Readers use `pageView(doc, page)` (a page's zones plus the site's, memoized per document so selectors stay stable).
- **Editor.** Every page's outline lists the footer zone ("Footer (every page)") with its rows draggable; the canvas selects footer blocks (the frame agent no longer reports a locked footer box when the footer holds sections); hints and server warnings map site paths (`sectionPathOf`); the publish summary lists footer changes once, under the site, whatever page they were made on.
- **Blocks (bazaar).** `footer_contact` (`phones`, `email`, `hours`, `address`), `footer_promises` (`icon_items`; empty = the five default promises), `footer_links` (`link_columns`: titled columns of structured links, or the shop's top categories; columns and links reordered by drag and drop), `footer_social` (`social_links`: nine networks, a handle per network), `footer_about` (`textarea` `long`, read more on the storefront; empty = the tagline), `footer_seals` (`trust_seals`: eNamad, Samandehi, Ecunion identifiers). All unique, hideable per device, insertable from the gallery.
- **Trust seals.** The storefront never loads anything from a provider: artwork is the shared registry's local copy (`@raayti/shared/provider-logos`), the tile links to the provider's verification page built from a fixed template (`sealVerifyUrl`) with `referrerpolicy="origin"`, never `noreferrer`. A pasted official snippet is parsed by the API (`POST /composer/seals/parse`, `parseSealSnippet`): only `{ provider, id, code }` come out; the text is never stored or rendered. Formats (checked 2026-12-01 against live seals): eNamad `https://trustseal.enamad.ir/?id=<3–9 digits>&Code=<16–40 alphanumerics>`; Samandehi `https://logo.samandehi.ir/Verify.aspx?id=<digits>&p=<4 lower-case letters per digit>`; Ecunion `https://ecunion.ir/verify/<registered domain>?token=<16–32 hex>`. Risk: eNamad counts a seal as installed by its `logo.aspx` image loading from the shop's pages; a self-hosted image cannot show a revoked seal or a changed star rating, and an eNamad review may read the missing image request as "seal not installed".
- **Cache.** The footer renders from the design the page already resolved: zero extra requests per page view; a publish busts it with the rest of the design (`t:{slug}:design`).

## 20. Multi-language editing (one language at a time)

The settings forms never show a second-language input. The merchant edits ONE content language; the other languages live in a dedicated translations view.

- **Content language = the top bar's فا / EN switch.** One switch for the whole editor: the canvas loads that locale's page and every localized field binds to it, so the preview and the forms always speak the same language (and inline text on the canvas already commits in the frame's locale). It starts in the shop's primary language (Persian), whatever the editor's interface speaks. A per-field switch was rejected: it let the form and the canvas disagree about which language is being edited, and it put the language question into every row. State: `editor/i18n/context.tsx` (`EditorI18nProvider`, `useContentLocale`, `useOpenTranslations`), outside the undoable store.
- **Rules (package, `core/i18n.ts`).** `TEXT_LOCALES` (primary first) and `PRIMARY_TEXT_LOCALE`; `shownText(value, locale, "setting" | "label")` is the storefront's fallback (a setting: English shows the Persian text, Persian shows nothing of its own; a link label: each language falls back to the other, then the target's name); `withText` writes one language back (empty languages dropped, a `LocalizedText` keeps its `fa` key); `missingLocales`; `translatableTexts(fields, settings)` lists every translatable text of a section with its path and limits (text / textarea settings, slide alt + copy, promise title + line, column titles, link label overrides that exist) and `applyText` writes one at its path. The stored format did not change.
- **The localized field (web, `editor/i18n/`).** `model.ts` (pure, tested): `judgeDraft` (plain-text rule, an optional extra rule, "required" = some language has text, the validator's rule) and `localizedStatus` (own text, `missing`, what the shopper sees, which served languages are still untranslated). `useLocalizedText({ value, onChange, rule, locale? })` binds a value to one language (draft kept while focused, outside changes adopted otherwise, reset on a language switch; only valid, changed values reach `onChange`). `LocalizedControl` + `LocalizedNote` (for rows with their own label, `TextControl`) and `LocalizedInput` (both, for compact rows) render it: `dir` / `lang` per language, the shopper's fallback as placeholder, a quiet note when this language has no text, and a small dashed language tag at the input's end when another served language is missing (it opens the translations view on that text).
- **Every localized field uses it:** section `text` / `textarea` settings (`fields/text.tsx`, incl. the footer's hours, address and about text), slide alt / title / subtitle / button (`fields/slides/slide-form.tsx`), promises (`fields/icon-items.tsx`), footer column titles and link labels (`fields/footer/columns.tsx`: the per-locale link label from the link-picker work).
- **Translations view** (`i18n/translations-view.tsx`): a bottom sheet on a phone-sized editor, a centred dialog from `md`. Opened from the settings header's language button (with the count of texts waiting), from a field's language tag (focused on that text), from the "translate" hint and from the top bar's More menu (the whole page, footer included). Rows: the text's name ("Column «Help» · Link 2"), the source (the content language, read-only) and the target input, each in its own direction; swap flips the direction; "n of m translated". Only texts written in some language are listed (an empty one shows the template's own copy, already in every language). Each row writes the same `setting` command as the form (validated, undoable, autosaved) and is memoized on its own text.
- **Hint.** `translationHint` (package) adds a gentle `tip` (`translation_missing`, action `translate`) to a section with texts in one served language only; `runHints(…, { locales })` limits it to the languages the shop serves (one language = no tip). `runHints` now walks the site zones a page shows too, for this tip only (the footer's own empty-block rules stay off there, so the untouched default footer raises nothing).
- **Compact list rows.** `fields/list/list-row.tsx` (`ListRow`): drag handle · glyph · name in the content language (+ a quiet second line) · chevron; the row is a disclosure that opens its editor in place, so the resting list carries no remove / open buttons. Used by footer links and promises. Removing a link, a column or a promise is one undo step, offered back in a toast. A footer link shows its label override, else the target's name (the label field's placeholder), so most links need no typing.
