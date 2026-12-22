<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Links

**Links come from the routes table; never write a path string.** `routes` in `#/lib/routes` (`routes.tenants.detail.generate({ id }, { tab: "billing" })`), handed to the locale-aware `Link` / `router` / `redirect` / `getPathname` from `#/lib/i18n/navigation`; a link onto a shop's own origin is `absoluteHref(origin, createShopRoutes().…)` from `@raayti/shared/routes`. `raayti/no-raw-internal-path` enforces it and `src/lib/routes.test.ts` keeps the table equal to the app's pages ([`@raayti/shared/routes`](../../packages/shared/src/routes/README.md)).

## Navigation and payload performance

Measured in `docs/performance-round-2/a-dashboards.md`.

- **Visited pages are reused for 5 minutes** (`experimental.staleTimes`); data freshness stays with TanStack Query (30 s default). A query that comes back 401 sends the browser to `/login`.
- **No `loading.tsx`**: the console's pages render in tens of milliseconds, and a loading boundary held each first visit back by React's fallback reveal (measured slower). Revisit this only with numbers.
- **Sidebar links prefetch on intent** (`#/components/IntentLink`), not on sight.
- **The browser gets only the messages its client components use**: `CONSOLE_ROOT_MESSAGES` in the root layout, `CONSOLE_SHELL_MESSAGES` in the `(authenticated)` and `(print)` layouts (`#/lib/i18n/client-namespaces`), and each page wraps its view in `<ClientMessages namespaces={[…]}>`. `client-namespaces.test.ts` names the page that must ship a new namespace.
- **recharts loads lazily** (`InfraPlot`, `MetricsChart` through `lazyComponent` from `@raayti/panel-kit/lazy-module`, which never suspends: `next/dynamic` held each chart back by React's fallback-reveal throttle, about 300 ms). Both pass `{ preload: true }` because they mount once their data is in; keep recharts out of a page's static graph.

## Ops pages are English-only

Infrastructure (`/infrastructure`) and any future ops page (logs, deploys, job inspectors) render in **English, left to right, with Latin digits and English units, whatever the console's locale**. Their content is technical: hostnames, container names, image tags and digests, byte counts, durations, SQL and error text. Persian digits, Persian units and RTL make those values slower to read and compare during an incident, and the identifiers are English anyway. The rest of the console stays Persian-first, including the shell around these pages (sidebar, top bar, breadcrumbs, the nav label).

- **Mechanism:** the page wraps its view in `<EnglishOnly namespaces={[…]}>` (`#/lib/i18n/english-only`) instead of `<ClientMessages>`. It ships those namespaces from `messages/en.json` and renders `EnglishScope` (`#/lib/i18n/english-scope`): a `NextIntlClientProvider` with `locale="en"` (so `useLocale()`, every formatter in `#/lib/format` and `components/infrastructure/format.ts`, charts and relative times print English), Base UI's `DirectionProvider` set to `ltr`, and a `<div lang="en" dir="ltr">` that also swaps the font stack to Inter first (`globals.css`).
- **Links inside the island** use `RouteLink` (`StatTile` already does): a plain `Link` would read `en` and send the operator to `/en/…`. `useRouteLocale()` gives the URL's locale when something else needs it.
- **Copy:** the `Infra` namespace exists in `en.json` only. Never add it (or another English-only namespace) to `fa.json`; `client-namespaces.test.ts` fails if `Infra` appears there. Words shared with Persian pages (chart range, levels, severity legends) live in `Monitoring`, which both catalogs carry, and the components the shop page reuses live in `components/infrastructure/shared.tsx`.

## Shop members and accounts

A shop's team is memberships of global accounts, each `owner`, `admin` or `staff` (`docs/multi-workspace.md`). The shop page's **Members & access** tab lists them (`MembersPanel`, `useShopMembers`): role, verified email and phone, last sign-in, and the pending invitations (resend gives a fresh link and expiry, revoke kills it). The role select is settle-then-persist (`useSettleMutation` + `useFlushOnUnmount`); the sole owner's select and remove button are disabled, and the API answers 409 `E_LAST_OWNER` anyway. **Add member** either sends an invitation (email + role, the person accepts from the link, creating an account if they have none) or attaches an account whose email is already verified (409 `E_ACCOUNT_UNVERIFIED` otherwise). Removing is soft: the membership goes, the account and its other shops stay.

A member's name opens the **account sheet** (`?sheets=accounts.detail~<id>`, `components/accounts/`): every shop the account belongs to (closed ones too), the self-serve shop limit (`used / max`, with an override saved by a button; «برگشت به پیش‌فرض» sends `null`), deactivate / reactivate behind a confirm, and a password reset that shows the one-time password once and signs the account out of every shop. **Accounts** (`/accounts`, `views/accounts.tsx`, `G A`) lists every account with search by email, phone or name and opens the same sheet. Provisioning still hands a new owner a one-time password (`OwnerHandoffCard`); when the owner's email (else phone) already belongs to a verified account, the shop is attached to it and `OwnerAttachedCard` says so, with the admin URL and a hand-off message but no password. The shop header's owner invite and reset stay. Every admin link is the one admin host with the shop in the path (`dashboard.<domain>/<slug>`), and **Impersonate** opens the grant's `impersonate_url` (the admin's root-level `/api/impersonate`, `lib/impersonation.ts`), which lands on the pinned shop. Plans carry no staff cap. The console's own operator roles (`owner` / `staff` on `platform_users`) are a separate thing and unaffected.

## Overlays driven by a target

A dialog, sheet, alert or confirm that opens for *something* (a row being edited or deleted, a request, `"new"`) MUST mount through `OverlayTarget` from `@raayti/panel-kit`. Never write `{target ? <XDialog open … /> : null}`, never drive `open={target !== null}` while the content reads `target?.name`, and never put a `key` on an overlay root (or a wrapper around it) computed from live state.

```tsx
<OverlayTarget target={editing} identity={(row) => row.id}>
    {(row, { open }) => <TaxClassDialog open={open} taxClass={row} onClose={() => setEditing(null)} />}
</OverlayTarget>
```

It renders nothing before the first open, keeps the overlay mounted with the last target while it animates out, remounts once per opening so forms re-seed, and (with `identity`) remounts when another target is swapped in while open. It owns the React key and derives it only from the frozen target, so a param or state that clears on close can never remount the root mid-exit. Plain boolean overlays (`open={helpOpen}`) stay as they are. The URL-synced `?sheets=` stack has its own frozen layer and does not need it.

## Sheets

The console uses the admin's sheet system from the shared place (`@raayti/panel-kit/sheets`, bound in `#/lib/sheets`): a record or sub-task sheet (the plan editor, «ویرایش فروشگاه», record a payment, the invoice editor, the subscription editor, the account sheet) is a `?sheets=` layer declared with `defineSheet`, so Back closes it and a reload restores it; confirms stay local dialogs. All six are page-scoped: the page that opens one mounts its host (the account sheet is mounted by both the shop page and the accounts list). Rules, steps and API: `apps/admin/AGENTS.md` → Sheets and [`packages/panel-kit/src/sheets/README.md`](../../packages/panel-kit/src/sheets/README.md). The console has no record-page leave guard, so a sheet's unsaved-changes question is its own (`useSheetGuard` with the plan editor's discard dialog); Back from a dirty console sheet is not intercepted.

## Support

Raayti Support's operator side (`docs/support.md`) lives under `/support` (`views/support/`, `components/support/`, `lib/queries/support.ts`, pure helpers in `lib/support.ts`): the inbox (system views with counts, saved views, filters, bulk actions, Take next, the away switch), the three-column ticket page (fields, thread + composer, shop context), incidents, feature requests, reports and settings (hours and holidays, SLA targets, topics, macros, help snippets, teams). The shop page has a **Tickets** tab, the overview's attention card counts breached / urgent / unassigned tickets, and `G T` opens the inbox (`G S` stays Shops).

- **Persian-first, not an ops page.** Ticket text is the shop's own words: render it `dir="auto"` inside `<bdi>`. Ticket numbers go through `ticketNumber` (locale digits, never grouped).
- **Shortcuts read `event.code`**, so `R N A E S L P` and `J K X` work on the Persian layout too.
- **Field edits settle, the composer commits.** Ticket fields use `useSettleMutation` and send the ticket's `version`; a reply or note is a discrete send. A 409 `E_TICKET_STALE` on send shows who answered first, with send anyway / keep editing / discard. The draft lives in `sessionStorage` per ticket.
- **Topics are ordered by drag and drop** like every other order setting.
- **Attachments need the private support bucket.** Without it uploads answer 503 and the composer says storage is not set up; the API proxy passes `content-disposition` and the security headers through for downloads.

## Ordering is drag and drop

Any setting that controls display order is set by dragging rows via `<SortableList>` (`#/components/ui/sortable-list`, a console-local mirror of the admin primitive — never import admin components), persisted with `useSortableOrder` (`#/lib/queries/use-sortable-order`: optimistic, settle-then-persist, rollback) feeding a `POST …/reorder` mutation. **Never** a numeric "order" / «ترتیب» field. Keep the DB column; drop the field from forms.

## Third-party providers show their logo

Third-party providers (payment gateways, SMS providers, carriers, any integration a screen names) always appear with `<ProviderLogo>` from `#/components/ui/provider-logo` beside the name: list rows, cards, detail headers, segmented controls, select options, filter options. Pass the provider's machine code (`gateway.code`, the SMS driver id, a delivery's `provider`). The logo is decorative next to visible text; pass `alt` only when it stands alone. Raayti's own options (COD, bank transfer, the platform account, the mock gateway) resolve to icons, and unknown codes render a monogram, so it is always safe to render.

A new integration adds its official logo to `packages/shared/src/provider-logos/logos/` (the one registry the panels and the storefront share), a row in `logos/SOURCES.md` (source URL and retrieval date), and an entry in `packages/shared/src/provider-logos/index.ts`. Logos are bundled locally. Never hotlink a provider's asset or add a `next/image` remote pattern for it.

## Lists and count tabs never shift

- **List queries use `useListQuery`** (`#/lib/queries/list-query`) instead of `useQuery` — every list, table or chart whose key changes with tab / filter / sort / page / search / range. It bakes in keep-previous-data, so a switch keeps the old rows (and `meta.tab_counts`) on screen while the next page loads; dim them with `isPlaceholderData`. Skeleton rows only on the very first load (`isPending`). Lists that belong to one shop pass `scope: id` so another shop's rows are never borrowed. Never use it for single-record / detail queries or settings.
- **Load more is the next page, never a bigger `limit`.** The console has no "Load more" list today; the first one ports admin's `useInfiniteListQuery` (`apps/admin/src/lib/queries/infinite-list-query.ts`: `useInfiniteQuery`, fixed page size ≤ the API's 100 maximum, `fetchNextPage()` → `page=N+1`, id-deduped `items`, `hasNextPage` / `isFetchingNextPage`) instead of re-requesting page 1 with `limit + PER_PAGE`, which re-downloads everything and 422s past the cap.
- **Count tabs go through `TabStrip`**, whose badges are panel-kit's `TabCount` + `useStableCounts`: the slot is always rendered (muted placeholder until known), counts are remembered across refetches, and every tab keeps one weight and padding. **Never conditionally render a count badge** (`count !== undefined && …`) — use `TabCount` for any other count chip. `TabStrip.test.tsx` guards this.
- **Tables keep their height across switches.** Wrap a list's table *and* its empty / error state (never the pager) in `<ListFrame busy={isPlaceholderData} rows meta pending>` (`#/components/ListFrame`, built on panel-kit's `StableHeight`), and render rows through panel-kit's `SettledTableBody`. The frame dims the previous rows and freezes its height while the next view loads, takes the new height when it lands while the pager and everything below glide there by `transform` (`settle="slide"`, which the browser doesn't count as layout shift; instant under reduced motion), keeps a full page's height while the total exceeds one page, and keeps the replaced height when a switch lands empty — so the pager never jumps. Don't add your own dimming wrapper. `ListFrame.test.tsx` guards this.

## List pages fill the viewport

A list page renders `<Page fill>` (panel-kit `FillPage` underneath). On a screen at least `md` wide and 40rem tall the shell pins to one viewport (`fill-host:` on the frame and `<main>`), the `ListFrame` takes the height left under the header, tabs and filters, its table scrolls inside the panel under the sticky `.console-table` header, and the `Pager` below stays in view. Smaller screens scroll the page. A wrapper between the page and the `ListFrame` (a billing tab's root) carries `fillGrowClass`. Documents — the overview, shop detail, settings, infrastructure, invoice detail — stay plain `<Page>`. Rows keep one height (`.console-table tbody tr`); long text in a cell is one truncated line with a `title`. The shared rules live in `apps/admin/AGENTS.md` → "List pages fill the viewport".

## Pages sit in a content column

Like the admin, the console centres every page in a column of at most `--content-max` (96rem) for documents and 112rem for `<Page fill>` lists, through `contentShellProps` on `<main>` (panel-kit `content-width.css`; `<main>` keeps `px-4` for phones, and from `md` the column owns its inline padding). Below the cap nothing changes. A page opts out only with `contentWidthProps("document" | "list" | "full")`, and the first console page that does imports `content-width-options.css` in `globals.css` too (`content-width.test.ts` insists). The rules: `apps/admin/AGENTS.md` → "Pages sit in a content column".

## Leads

The leads list (`views/leads.tsx`) is the one console table an operator works from a phone, calling people back, so when its panel is narrower than 56rem (a phone, or a tablet beside the sidebar) its rows restack into cards through `.leads-table` in `globals.css` (a container query on the panel) (cells name their grid area with `data-cell`). It is the same DOM as the table, so every control exists once. The masked phone dials the full number through `tel:`, and the copy button copies it in Latin digits. A status pick still inside its settle window is flushed when the row unmounts (tab, page or search change). When a status change drops the focused row from a filtered tab, focus moves to the next row's status select.

**Open for the owner:** PLAN P5 task 8 asked for a "new leads in 24 h" KPI tile on the overview. It shows in the Leads page subtitle instead, because a seventh tile would sit alone in the overview grid. Another option is a secondary row of three tiles (leads 24 h plus the two that are there now).

## Browser tab titles and icon

People keep the panel open in a tab all day, so the tab is part of the UI. The code is `@raayti/shared/tab` (words, icon, the one writer) and `@raayti/panel-kit/tab` (hooks).

- **Shape:** `(news) lead page · کنسول`. The distinct word comes first («درآمد · گزارش»), digits are Persian, no `#`.
- **Every `page.tsx` names itself:** `export const generateMetadata = tabMetadata("key")` with the words in `Tab.page` (`lib/tab/titles.test.ts` fails otherwise). Server titles never carry a record or a state: metadata is cached with the route.
- **The view adds what it knows:** `useTabTitle(titleParts(titleValue(name, locale), status))` for a record, `useTabJobOf` / `useTabJob` for a run, `useTabProblem` when work is at risk. `TabStrip` names the open tab already. The invoice print page uses `useTabFileName`, since the title becomes the PDF name.
- **Never write `document.title`** or an icon `<link>` yourself: one controller owns both.
- **Never put a phone, an email or search text in a title**: tabs are seen over a shoulder and stay in the history.
- **The mark on the icon** means one thing each: red dot, something arrived; amber ring, a job runs; green tick, it finished while you were away; red square, work is not saved. Nothing blinks.
