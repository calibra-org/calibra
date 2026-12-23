# Multi-workspace staff accounts and the single admin host

Status: design, ready to implement. Owner decisions (2026-12-06) are final and are not re-argued here:
one admin host with the shop in the path, global staff accounts with per-shop memberships, the roles
owner / admin / staff, self-serve shop creation under a per-account cap, and email invitations.
**Nothing is live yet**, so this ships as one clean cutover: no expand/contract releases, no
legacy-login fallback, no soak. Only the old `<slug>.admin.<domain>` URLs are carried over, as 308
redirects.

> **Renamed 2026-12-07 (owner):** the single admin host is now `dashboard.<domain>`
> (`dashboard.raayti.com/<slug>/…`). Read every `admin.<domain>` below as `dashboard.<domain>`. The
> bare `admin.<domain>` answers a 308 to the same path on `dashboard.<domain>` (Caddyfile), and the
> old `<slug>.admin.<domain>` hosts 308 straight to `dashboard.<domain>/<slug>/…`
> (`legacyAdminRoots` in `apps/admin/src/lib/tenant/resolve-host.ts`). Dev and spin hosts keep
> `admin.` (`admin.localhost`, `admin.<spin>.raayti.localhost`).

This document is meant to be executed phase by phase (section 7) without re-research. File paths are
repo-relative. Line numbers come from `main` at `9e728002` and will drift, so search for the named
symbol when a line number no longer matches.

Revision 3 (2026-12-06) rewrites revision 2 for the clean cutover and folds in the owner's
follow-up decisions (section 8). Revision 2 had folded in two review passes; the points that were
rejected, and what revision 3 dropped, are listed in the appendix "Review notes".

---

## 1. Goal and non-goals

### Goal

- **One admin host:** `https://admin.<domain>/<shop-slug>/…`, following Shopify's
  `admin.shopify.com/store/<handle>`. The shop slug is the first path segment after the optional
  locale prefix: `/aurora/orders` for fa, `/en/aurora/orders` for en.
- **One login per person.** A global staff **account** (`accounts`) belongs to any number of shops
  through **memberships**. Today's `users` rows with a staff role become those memberships.
- **Roles per membership:** `owner`, `admin`, `staff`, enforced in the API and mirrored in the UI.
  Every shop always has at least one owner.
- **Invitations:** by email, with a hashed token, one live invite per email per shop, a 7-day TTL, and
  an accept page that handles a signed-in account whose email does not match.
- **Self-serve shop creation** from the shop switcher. Each new shop gets its own 14-day trial. Shops
  are capped per account (default 5), and platform operators can raise an account's cap in the console.
- **Legacy URLs keep working.** `<slug>.admin.<domain>/<path>?<query>` answers
  `308 → admin.<domain>/<slug>/<path>?<query>`.

### Non-goals (explicitly untouched)

- **Shoppers.** They keep their per-shop identity in `users` (`role = 'customer'`), per-shop SMS/email
  OTP (`otp_codes`, RLS), the shared `api` guard, and `auth_access_tokens`. No shopper ever gets an
  `accounts` row. `/api/v1/auth/*` keeps its current shopper behaviour.
- **Storefront hosts:** `<slug>.<shop-domain>`, `apps/web`, the Composer editor's storefront entry
  (`/__editor/start`), cart and checkout.
- **Custom domains:** `tenant_domains` and the TLS ask gate for shop domains. The admin's dead
  `admin.<custom-domain>` branch (`apps/admin/src/lib/tenant/resolve-host.ts:51-54`) is **dropped,
  not ported**. Caddy already sends every non-platform host to the storefront
  (`deploy/caddy/Caddyfile:378-383`), so that branch is unreachable today.
- **Dedicated database tier.** Still a TODO (`config/database.ts:114-130`). Section 3.12 records the
  seam this design keeps open; it does not build the tier.
- **Per-plan staff seat limits.** There is no `max_staff` today, and none is added in v1 (owner
  decision, section 8).
- **A live migration.** Nothing is live, so there is no expand/contract split, no dual-running of the
  per-host and single-host admins, no credential copies on membership rows, no legacy-login fallback
  and no soak (section 7).
- **Fine-grained permissions** beyond the three roles.

---

## 2. Target architecture

### 2.1 URL scheme on `admin.<domain>`

| Path | Scope | Notes |
| --- | --- | --- |
| `/` | account | **Resolver** (server component). Not signed in → `/login`. Otherwise, considering only memberships whose shop is `active` or in `maintenance` (suspended and archived shops are skipped): the last-used-shop cookie if the account is still a member → `/<slug>/dashboard`; else exactly one membership → that shop; else ≥2 → `/shops`; else zero memberships → `/shops` if invitations are pending or the account has memberships in unavailable shops, otherwise `/shops/new`. |
| `/login` | account | Global login: mobile + texted code first, email + password on the second tab (`ADMIN_PHONE_LOGIN=false` leaves the email form alone). `?next=` is honoured after validation (2.1.1). |
| `/forgot-password`, `/reset-password?token=` | account | Account-level. |
| `/invite/[token]` | account | Token intake only: a route handler stores the token in the short-lived httpOnly invite cookie (15 min, 2.3) and answers `303 → /invite`, so the token leaves the address bar, history and any later `Referer`. Answers carry `Referrer-Policy: no-referrer`. |
| `/invite` | account | Accept-invite page. Public; it reads the token from the cookie and branches on session state (5.2.6). |
| `/shops` | account | Shop picker ("All shops"): memberships with role, pending invitations, a "create shop" entry. |
| `/shops/new` | account | Create-shop form (cap-aware): the same questions as the public sign-up (kind, name, address checked live, samples). |
| `/account` | account | Profile: name, email, phone, avatar, password, locale. It moves here from `/profile`. |
| `/<slug>/…` | shop | Every page that exists today under `(authenticated)`, unchanged except for the prefix. `/<slug>` alone redirects to `/<slug>/dashboard`. |
| `/api/admin/<slug>/<path>` | shop | Same-origin BFF to `/api/v1/admin/<path>`. The slug is in the URL, so download anchors work. |
| `/<slug>/__transmit/*` → `/api/transmit/<slug>/*` | shop | SSE (rewrite in `next.config.ts`). |
| `/api/composer/<slug>/launch` | shop | Composer launch form target. |
| `/api/signup-handoff?code=` | account | Root level. The code itself names the shop. |
| `/api/impersonate?token=` | account | Root level. The token is pinned to one shop. |

**Reserved first segments.** These must never be shop slugs: every locale code in
`@raayti/shared/i18n` (today `en`, `fa`), `login`, `logout`, `forgot-password`, `reset-password`,
`invite`, `shops`, `account`, `api`, `dev`, plus anything already in `RESERVED_SLUGS` (`_next` cannot
match the slug regex at all). `shops`, `account`, `login`, `api` and `dev` are already reserved in
`RESERVED_SLUGS` and the Caddy `@platform_label` (`Caddyfile:283`). The missing ones are the locale
codes, `invite`, `logout`, `forgot-password` and `reset-password`. The console's slug validator allows
2-character slugs (`app/validators/platform/tenant_validator.ts:19`), which is how a locale code could
become a slug. P1-data adds them to `apps/api/app/services/platform/reserved_slugs.ts` (the locale codes
are listed there literally, and a unit spec asserts the list contains every code the shared registry
exports) and to the Caddy `@platform_label` mirror (the spec `tests/unit/platform/reserved_slugs.spec.ts`
keeps the two equal).

**All-digit slugs are forbidden.** `resolveTenantByRef` treats `^\d+$` as a tenant id
(`tenant_resolver.ts:62-66`), and `SLUG_RE` (`tenant_validator.ts:9`) and the signup slug policy accept
all-digit slugs. With the shop in the path, `/42/orders` would address tenant id 42. P1-data makes the
slug policy refuse `^\d+$` (console, CLI, signup and switcher all go through it), and the admin's
`[shop]` check and BFF regex refuse it too (`^(?!\d+$)[a-z0-9]+(?:-[a-z0-9]+)*$`).

`app/services/platform/reserved_slug_audit.ts` runs against spin and staging data in P1-data and
reports both reserved-label hits and all-digit slugs; any hit is renamed first.

**Why bare `/<slug>` and not `/store/<slug>`:** the owner decided on `admin.<domain>/<shop-slug>/…`.
Reserving roughly a dozen admin route names is cheap, and slugs are already policy-checked.

#### 2.1.1 `next` parameter

`sanitizeNext(raw)` (new, `apps/admin/src/lib/next-param.ts`, pure and unit-tested) restricts `next`
to **page routes**. It percent-decodes the value once and accepts it only if, both before and after
decoding: it starts with `/`; it does not start with `//` or `/\`; it contains no `\`, no C0 control
character (including `\t`, `\r`, `\n`) and no `%2f`/`%5c`; no segment is `.` or `..`; and its first
non-locale segment is either one of the account **page** segments (`shops`, `account`, `invite`) or a
shop slug (the slug regex, not all-digit, not in `ADMIN_RESERVED_SEGMENTS`). `api`, `_next`, `dev`,
`login`, `logout` and every `__transmit` path are refused, so `next=/api/signup-handoff?code=…` or
`next=/api/impersonate?token=…` cannot be bounced through login. Anything else becomes `/`. The unit
test covers each rule with an explicit case.

#### 2.1.2 Last-used shop cookie

`admin_last_shop` (built with the `name()` helper in `cookie-names.ts`, so it is `__Host-admin_last_shop`
in production builds and plain in dev, like every panel cookie): the slug only, httpOnly,
`SameSite=Lax`, `Path=/`, 1-year max-age. It is a
**hint, never authority**: the resolver re-checks membership. It is written **only** on an explicit
choice: the switcher, after shop creation, and after accepting an invite. It is never written on a
deep link. Server components cannot write cookies (`apps/admin/src/lib/auth.ts:110-117`), so writes
happen in server actions (`chooseShopAction`, `createShopAction`, `acceptInviteAction`).

### 2.2 How the API learns the shop on each request

**Keep the existing seam: the `X-Raayti-Tenant` header, now taken from the URL path by the BFF.**
`tenant_context_middleware.ts` already resolves a slug from that header, returns 404 for an unknown
ref, opens the request transaction and sets `set_config('app.current_tenant')`. `admin.<domain>` is a
platform host that never resolves through `Host` (`tenant_resolver.ts:52-96`), so on the single host
the header is the only source, which is what we want.

- The BFF route handlers (`/api/admin/[shop]/…`, `/api/transmit/[shop]/…`, `/api/composer/[shop]/launch`)
  and `apiServer(shop)` send `X-Raayti-Tenant: <slug>` taken from the route param, never from `Host`.
  The param must match the non-digit slug regex (2.1). The `[...path]` handlers also refuse any
  segment that is empty, `.` or `..`, or contains `/` or `\` after decoding, **before** building the
  upstream URL. Today `path.join("/")` (`api/admin/[...path]/route.ts:58`) would let `..%2F` climb out
  of `/api/v1/admin/` with the forwarded bearer attached.
- Rejected alternative: a path param on every API route (`/api/v1/shops/:slug/admin/...`). It would
  rewrite ~30 route files, every OpenAPI document and the generated SDK types, for no security gain:
  the boundary is the per-request membership re-check either way. Stridge uses the header form for
  routes that cannot take a path param (`middleware_authorize.go:466-500`).
- **The membership is re-read on every request**, inside the tenant transaction and after the GUC is
  set, by the new `staff` guard (2.3). It is never cached and never carried on the token. A demotion
  or removal takes effect on the next request.
- **Account-level endpoints** live under one new prefix, `/api/v1/staff/*`, which is added to the
  skip list at `tenant_context_middleware.ts:102-114` (`path.startsWith("/api/v1/staff/")`). These
  requests carry no tenant and open no tenant transaction, so cross-tenant reads there use
  `postgres_admin` without breaking the "never wait for a second connection while holding a
  transaction" rule (`apps/api/AGENTS.md`, Request transactions).
- `MAINTENANCE_PASS_THROUGH` (`tenant_context_middleware.ts:38`) keeps `/api/v1/admin`. `/api/v1/staff`
  needs no entry because it skips tenant resolution.
- **Suspended and archived shops** still answer `503 E_TENANT_UNAVAILABLE` before auth
  (`tenant_context_middleware.ts:135-158`). The admin handles that code explicitly (5.2.3): the shop
  layout renders a "shop unavailable" page (closed / suspended, with a link to `/shops`), the BFF
  passes it through without clearing cookies, and `AccountDirectory` returns `t.status` so the
  resolver, the picker and the switcher can skip or badge those shops.

### 2.3 Token and session model

**One global account token.** It carries no shop and no role. Switching shops is a pure navigation:
no token is re-issued and no "switch session" exists. Stridge's tenant-bound child sessions
(`service.session_management.go:440-540`) are the rejected alternative: they bring role-on-token
drift, switch races and per-tenant revocation machinery.

- **Table:** `account_access_tokens`, a copy of `platform_access_tokens`
  (`1750000400000_create_platform_access_tokens_table.ts`) with `tokenable_id → accounts(id) ON DELETE
  CASCADE`, prefix `act_` and 30-day expiry. **Every row has the single type `auth_token`.**
  `RequestAccessTokensProvider.verify` filters `where({ id, type: this.type })`
  (`access_tokens_provider.ts:89`), so a second type would be invisible to the provider and every
  impersonated request would 401. Impersonation is marked by abilities instead, exactly as
  `impersonation_controller.ts:43` does today. Tokens are minted by
  `Account.accessTokens = RequestAccessTokensProvider.forModel(Account, {table:'account_access_tokens', prefix:'act_', expiresIn:'30 days'})`,
  reusing `app/services/auth/access_tokens_provider.ts` (token reads go through the request
  transaction when one is open, and `last_used_at` writes are throttled). Outside a request
  transaction the provider for this table uses `postgres_admin` (3.1, grants).
- **Impersonation marker:** a token whose abilities contain `impersonated_by:<operatorId>` is an
  impersonation token, and it **must** also carry exactly one `tenant:<id>`. One helper,
  `impersonationOf(token): { operatorId, tenantId } | null | 'malformed'`, is the only reader. The
  staff guard and `account_auth_middleware` both use it, and `'malformed'` (marker without a tenant
  pin, or two pins) fails closed with 401.
- **Guard:** a new custom Adonis guard `staff` (`app/auth/staff_guard.ts`, registered in
  `config/auth.ts` next to `api`). **Its user type is `User`, the membership row**, so
  `ctx.auth.user` stays `User` across every controller, the bouncer, `adminWriteLimiter` and
  `recordAudit`. A second token guard on `Account` would widen it to a union, which is exactly what
  `platform_auth_middleware.ts:7-13` avoided. Behaviour:
  1. No `Bearer act_…` → `E_UNAUTHORIZED_ACCESS` 401. There is no fallback to the `api` guard: a
     shopper `oat_` token never authenticates on an admin route.
  2. Verify the token (`Account.accessTokens.verify`). Invalid or expired → `E_UNAUTHORIZED_ACCESS`
     401. `impersonationOf(token) === 'malformed'` → 401.
  3. Load the account (only the columns `raayti_app` may read, 3.1). `deactivated_at` set → 401.
  4. Require a tenant context (`maybeTenantId()`). If there is none, the guard is mounted on a
     tenant-less route, which is a programming error → 500.
  5. Read the membership on the request transaction with **an explicit tenant filter** (Japa runs as
     superuser and bypasses RLS, so never rely on RLS for this check):
     `User.query().where('tenant_id', tenantId).where('account_id', account.id).whereIn('role', ['owner','admin','staff']).whereNull('deleted_at').first()`.
  6. No row → write the **shared not-found response** and stop. `tenantNotFound(ctx)` (new,
     `app/services/tenant_not_found.ts`) writes exactly the raw body the tenant middleware writes
     today, `404 {errors:[{message:'Tenant not found',code:'E_TENANT_NOT_FOUND'}]}`
     (`tenant_context_middleware.ts:122`), and the middleware is switched to call the same helper. It
     is never an i18n `Exception`, because a translated message would make the two answers differ.
  7. Impersonation token whose `tenant:<id>` pin is not the current tenant → the same shared 404.
  8. Set `guard.user = membership`, `guard.account = account`, `guard.accessToken = token`, **and**
     `membership.currentAccessToken = token`. Code that reads `user.currentAccessToken` today (for
     example `impersonated_by` in `me_controller.ts:37`) keeps working, because an `AccessToken` from
     the account provider has the same shape.
     Activity bookkeeping (3.13) runs inside the request transaction.
  9. `authenticateAsClient(user)` mints an account token for `user.accountId`, so Japa's
     `.withGuard('staff').loginAs(member)` works.
- **Account-level auth:** `account_auth_middleware.ts`, a hand-rolled middleware shaped like
  `platform_auth_middleware`. It verifies `act_` and sets `ctx.account` and `ctx.accountToken`. It
  guards `/api/v1/staff/*` routes that need sign-in. It **refuses impersonation tokens** with
  `403 E_IMPERSONATION_SCOPE`, except on `GET /staff/me` (which then returns only the pinned shop),
  `POST /staff/auth/logout` and `POST /staff/auth/impersonation/stop`.
- **Impersonation scope on shop routes.** A pinned impersonation token is accepted on the pinned
  shop, but a second middleware option `member({ min, impersonation: 'refuse' })` answers
  `403 E_IMPERSONATION_SCOPE` on every route that could outlive the 30-minute grant or act as the
  person: all of `/admin/team/*` (invite, resend, role change, remove, leave, transfer-ownership),
  and `POST /admin/shop/close`. Profile writes live on `/staff/me`, where `account_auth_middleware`
  already refuses the token. `route_roles.spec.ts` asserts those routes carry the option. Every audit row written under an impersonation token records
  `impersonated_by` in its payload (`recordAudit` reads it from the token).
- **Role gate:** `member_middleware.ts` (new, named `member` in `start/kernel.ts`) runs after `auth`.
  Options: `{ min: 'staff' | 'admin' | 'owner', impersonation?: 'allow' | 'refuse' }`. It compares
  `ROLE_RANK[user.role] >= ROLE_RANK[min]` (`app/authz/roles.ts`) and otherwise answers
  `403 E_ROLE_REQUIRED` with `meta.required`. A 403 is correct here: the caller is a member, so the
  shop's existence is already known to them. It replaces `admin_middleware.ts`, whose
  `403 E_TENANT_MISMATCH` (`admin_middleware.ts:41-45`) would have been a 403-vs-404 oracle.
- **Route mounting** (replacing `.use(middleware.auth({guards:['api']})).use(middleware.admin())`):
  `.use(middleware.auth({ guards: ['staff'] })).use(middleware.member({ min }))`.
  `start/routes/admin_profile.ts` and its controller are **deleted**: account profile edits go
  through `/staff/me` (5.1), and a membership row has no password to verify.
- **Default guard and `ctx.auth.authenticate()`.** The default guard stays `api` (shoppers), so every
  `ctx.auth.authenticate()` call in a route mounted with `['staff']` would run the `api` guard and
  fail for an `act_` bearer. P2-auth replaces each with `ctx.auth.getUserOrFail()`:
  `admin_audit_log_service.ts:27` (today it swallows the error and writes a NULL actor),
  `customer_actions_controller.ts:157,210`, `customer_notes_controller.ts:27`,
  `customer_marketing_controller.ts:84`, `customer_status_controller.ts:60` and
  `customer_segments_controller.ts:15,26,55`. A lint-style spec greps `app/controllers/admin` and
  `app/services` for `auth.authenticate()` and fails on any hit.

**Impersonation** (operator → shop). Today the console mints an `oat_` user token and opens
`new URL('/api/impersonate', grant.admin_url)` on the shop's admin host
(`apps/platform/src/lib/queries/tenants.ts:198-201`). That mechanism is replaced outright:
`POST /api/v1/platform/tenants/:id/impersonate` mints an **account token
on the target member's account** (type `auth_token`), with a 30-minute expiry and abilities
`["impersonated_by:<operatorId>", "tenant:<tenantId>"]`. No schema change is needed. The guard enforces
the pin (step 7), `account_auth_middleware` refuses the token on account routes, and `member` refuses
it on the routes listed above, so an operator never gets the person's other shops, the switcher, shop
creation, invitations, team changes, profile changes or shop closure. The target defaults to the
shop's primary owner (3.6); the console may pass `target_user_id`.
`tenant_impersonation_events.target_user_id` stays the membership id. The response gains
`impersonate_url` (`${adminOrigin()}/api/impersonate`).

**Admin-side cookies** (every name goes through the `name()` helper in `cookie-names.ts:9-11`, which
adds the `__Host-` prefix only in production builds; prod cookies are host-only on `admin.<domain>`,
`Secure`, `Path=/`):

| Cookie | Content | Notes |
| --- | --- | --- |
| `__Host-admin_session` | `{ token, accountId, email, displayName }` | The global session. `tenantSlug` is gone. |
| `__Host-admin_csrf` | double-submit token | Unchanged. |
| `__Host-admin_impersonation` (new) | `{ token, shop, operatorId, expiresAt }` | **Separate from the session**, so impersonating never overwrites an operator's (or anyone's) own account session in the same browser. The BFF and `requireMembership` use it **only when the path shop equals `shop`**; on any other shop path the normal session applies. "Exit impersonation" clears only this cookie. |
| `__Host-admin_last_shop` (new) | slug | 2.1.2. |
| `__Host-admin_invite` (new) | invitation token | httpOnly, `SameSite=Lax`, `Path=/` (the `__Host-` prefix requires it, and it blocks a sibling host from tossing in its own token), 15-minute max-age. Cleared on accept, decline or mismatch-logout. |
| `__Host-admin_welcome` | unchanged | |

Cookie writes are consolidated into one helper, `apps/admin/src/lib/session-cookies.ts`
(`writeSession`, `clearSession`, `writeImpersonation`, `clearImpersonation`, `writeLastShop`,
`writeInviteToken`, `clearInviteToken`). Today the options are copy-pasted in five places. The new
names (`IMPERSONATION_COOKIE`, `LAST_SHOP_COOKIE`, `INVITE_COOKIE`) are built in `cookie-names.ts`
with the same `name()` helper.

### 2.4 Realtime (Transmit) channel auth

- `start/transmit.ts`: the `/__transmit` routes mount `auth({ guards: ['staff'] })` +
  `member({ min: 'staff' })`. Today they use plain `auth`, so a shopper token can
  open a stream. Tenant context comes from `X-Raayti-Tenant`, which the transmit BFF route sets from
  its `[shop]` segment.
- Channel authorizers:
  - `notifications/:tenantId/:userId`: `user.role !== 'admin'` becomes
    `isMemberRole(user.role) && String(user.id) === userId && String(user.tenantId) === tenantId`.
    `userId` stays the membership id.
  - `imports/:id`, `exports/:id`, `order-exports/:id`: unchanged (row owner = `user.id` membership);
    `order-exports` also checks the tenant.
- Admin client: `getTransmit(shop)` in `apps/admin/src/lib/transmit.ts` keeps one instance per tab
  and **recreates it when the shop changes**, because an EventSource's auth is fixed at handshake. The
  base URL is `${origin}/${shop}`, so the client hits `/${shop}/__transmit/events|subscribe`. The
  `next.config.ts` rewrite `/:shop/__transmit/:path*` → `/api/transmit/:shop/:path*` replaces the
  root rewrite.
- **Residual:** a stream that is already open survives a removal until it reconnects. New
  notifications stop at once, because `admin_notifier` fans out only to live memberships. Import and
  export channels are the member's own jobs. This is accepted and documented.
- The transmit BFF must **not** clear the session on 403 or 404 (it does at
  `api/transmit/[...path]/route.ts:86` today). Only 401 clears it.

### 2.5 The 404-for-non-member rule

- **API:** a valid account token on a shop where the account has no live membership →
  `404 E_TENANT_NOT_FOUND`, byte-identical to an unknown slug, because both are written by
  `tenantNotFound` (2.3 step 6). Removed members and foreign impersonation pins get
  the same bytes. Below the minimum role → `403 E_ROLE_REQUIRED`,
  which is fine because they are a member. The guard spec compares the raw response bytes (status,
  headers that matter, body) across unknown slug, non-member, removed member and foreign pin.
- **Admin app:** `requireMembership` maps 404 → `notFound()`. Next renders the **parent** segment's
  not-found boundary for a `notFound()` thrown in a layout, so the check cannot live in
  `[shop]/layout.tsx` if `[shop]/not-found.tsx` is to catch it. The layering is therefore:
  `[shop]/layout.tsx` only checks slug syntax (a malformed slug falls to `[locale]/not-found.tsx`,
  which is fine), and `requireMembership` runs in `[shop]/(authenticated)/layout.tsx` (the moved
  shell), so `src/app/[locale]/[shop]/not-found.tsx` ("This shop does not exist or you do not have
  access", linking to `/shops`) catches it. The copy is the same for both cases. Whole sections a
  role cannot use (settings, team, billing for staff) also render `notFound()` server-side via
  `requireCapability` in their pages. A `503 E_TENANT_UNAVAILABLE` renders the "shop unavailable"
  page from the same layout (2.2).
- Caveat, written down so nobody over-relies on it: shop **existence** is not secret. Storefronts are
  public at `<slug>.<shop-domain>`, and the tenant middleware's 503 for suspended or maintenance shops
  fires before auth. The 404 rule gives non-members a uniform answer about access; it does not hide
  that a shop exists. The legacy 308 redirects unconditionally for the same reason, so it is not an
  oracle either.
- **Account-existence oracles.** `POST /staff/auth/password/forgot` always answers `202` with the same
  body, whether or not an account matches, and does the mail work after the response in a queued job
  so timing does not differ. `POST /staff/invitations/lookup` answers 404 for every unreadable token,
  and its `account_exists` flag is returned only for a valid, live token (the token holder already
  knows the invited address). Login failures use one `E_INVALID_CREDENTIALS` 401 for unknown account
  and wrong password, and verify against a dummy hash when no account matches.

---

## 3. Data model

New migrations follow `latest = 1750044000000_normalize_owner_phones.ts`. They are anonymous
`BaseSchema` classes that run on `postgres_admin` and are immutable once shipped. New tenant tables
set their own GUC default, `ENABLE` + `FORCE` RLS and a `tenant_isolation` policy, following
`1750043000000_create_signup_tables.ts:89-96`.

**Cutover, not expand/contract.** `deploy/deploy.sh:13-14` normally requires expand → migrate →
contract, because migrations run while the previous release still serves (`deploy.sh:241-247`) and
`--rollback` restarts the previous images on the current schema (`deploy.sh:216-225`). Nothing is
live, so this design sets that rule aside **once**: all migrations below ship in P1-data and deploy
together with every other phase in one release. No transitional trigger, dual vocabulary or
credential copy is kept for an older image. The conversion (migration 6) strips credentials from
staff rows and cannot be undone by a down migration, so the rollback before go-live is restoring the
pre-cutover database snapshot together with the previous images (RUNBOOK, 5.7); on a spin it is a
re-seed.

| # | File | Content |
| --- | --- | --- |
| 1 | `1750045000000_create_accounts_table.ts` | `accounts` + column grants |
| 2 | `1750045100000_create_account_access_tokens_table.ts` | `account_access_tokens` + grants |
| 3 | `1750045200000_create_account_otp_codes_table.ts` | `account_otp_codes` |
| 4 | `1750045300000_tenants_created_by_account.ts` | `tenants.created_by_account_id` |
| 5 | `1750045400000_users_memberships_expand.ts` | `users.account_id`, `invited_by_user_id`, the old owner trigger and CHECK dropped, the widened role CHECK, relaxed contact and password checks, customer unlink (3.5) |
| 6 | `1750045500000_convert_staff_to_accounts.ts` | the account conversion: accounts, links, owner mapping, staff credentials stripped, staff tokens deleted (code in `database/sql/account_conversion.ts` so the spec can run it, 3.10) |
| 7 | `1750045600000_memberships_constraints.ts` | `users_tenant_account_unique`, the membership CHECKs, `is_shop_owner` dropped, the `users_remember_deleted_admin` trigger (3.5) |
| 8 | `1750045700000_create_invitations_table.ts` | `invitations` |
| 9 | `1750045800000_password_reset_tokens_account.ts` | `password_reset_tokens.account_id` |
| 10 | `1750045900000_display_name_sync.ts` | the `accounts → users.display_name` SECURITY DEFINER trigger |

After migrating on a spin, regenerate `database/schema.ts` (gitignored, written by
`node ace migration:run`) and point the models at the generated `AccountSchema`, `InvitationSchema`,
`AccountAccessTokenSchema` and the updated `UserSchema`.

### 3.1 `accounts` (global, no RLS, no `tenant_id`)

```sql
CREATE TABLE accounts (
  id                 bigserial PRIMARY KEY,
  email              citext NULL,
  phone              varchar(20) NULL,           -- normalized like 1750044000000 (phone util)
  password_hash      varchar(255) NOT NULL,      -- random unusable hash for OTP-only/phone-only accounts (today's behaviour)
  display_name       varchar(120) NULL,
  locale             varchar(8) NOT NULL DEFAULT 'fa',
  avatar             jsonb NULL,                 -- object key under accounts/{id}/avatar/…
  email_verified_at  timestamptz NULL,           -- NULL for every converted email (no staff email was ever verified); seeders may set it
  phone_verified_at  timestamptz NULL,           -- set from the signup record (3.10) or by a successful account OTP
  last_login_at      timestamptz NULL,
  max_shops          integer NULL CHECK (max_shops IS NULL OR max_shops BETWEEN 0 AND 1000), -- operator override; NULL = default
  deactivated_at     timestamptz NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounts_contact_check CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX accounts_email_unique ON accounts (email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX accounts_phone_unique ON accounts (phone) WHERE phone IS NOT NULL;
```

Why the account is keyed on email **or** phone: self-serve owners are often phone-only (signup email
is optional, `signup_service.ts:323`). An email-only design could not absorb them.

**Verified contacts are the only authority.** An email or phone on an account is only a login handle
until it is verified. Every lookup that *grants* something by contact requires the verified
timestamp: invitation listing and accept-by-id need `email_verified_at` (5.1), console attach by
email needs `email_verified_at`, and signup or provisioning by phone needs `phone_verified_at`. An
unverified contact never attaches a shop, a membership or an invitation to an account.

**Grants.** `raayti_app` would get full DML on every new table through default privileges
(`db_roles.ts:72-76`), and `accounts` has no RLS, so a SQL bug in any tenant request could read or
rewrite every staff hash. Before this design those hashes sat in FORCE-RLS `users`. The migration
therefore runs, after `CREATE TABLE`:

```sql
REVOKE ALL ON accounts FROM raayti_app;
GRANT SELECT (id, email, phone, display_name, locale, avatar, email_verified_at, phone_verified_at, deactivated_at)
  ON accounts TO raayti_app;
```

`raayti_app` never reads `password_hash` and never writes the table. Credential reads and every
account write (login, OTP, profile, password, cap, deactivation) happen in tenant-less `/staff/*` and
`/platform/*` code on `postgres_admin`. The display-name trigger (3.5) is SECURITY DEFINER, so it does
not need a write grant. `account_access_tokens` gets
`REVOKE ALL … ; GRANT SELECT, UPDATE (last_used_at) … TO raayti_app` (the guard verifies on the request
transaction); minting and deleting happen on `postgres_admin`. `account_otp_codes` gets
`REVOKE ALL … FROM raayti_app` and no grant. The RLS isolation spec
asserts these grants (`has_column_privilege`, `has_table_privilege`). Because a `SELECT *` on
`accounts` fails for `raayti_app`, every read of the model on a tenant request selects explicit
columns through one query scope, `Account.query().apply(s => s.summary())`, and no tenant model
declares a `belongsTo(() => Account)` relation (preloads select `*`). A spec runs the guard and
`ActorDirectory` on a `raayti_app` connection.

Every read of the table goes through **one service**, `app/services/accounts/account_service.ts`.
Tenant endpoints never serialize an account beyond the fields of the `AccountSummary` transformer:
id, display name, email, avatar.

Model: `app/models/account.ts` with `withAuthFinder(() => hash.use('scrypt'|current), { uids: ['email'], passwordColumnName: 'passwordHash' })`,
`static accessTokens`, and email lowercased in `beforeSave`. It has **no `tenantId`**, so
`start/tenant_scope.ts` skips it automatically. **An existing hash never goes through the model.**
`withAuthFinder`'s `beforeSave` hashes any dirty password column
(`@adonisjs/auth/build/src/mixins/lucid.js:59`), so assigning an existing hash to `passwordHash` and
calling `save()` double-hashes it and locks the person out. The only place that moves an existing
hash is the conversion (3.10), which inserts it into `accounts` with the query builder on
`postgres_admin`. Every other password write passes plaintext through `Account.save()`.

### 3.2 `account_access_tokens` (global, no RLS)

The shape of `platform_access_tokens`: `id`, `tokenable_id → accounts ON DELETE CASCADE`, `type`,
`name`, `hash`, `abilities text`, `created_at`, `updated_at`, `last_used_at`, `expires_at`, with
indexes on `tokenable_id` and `hash`.

### 3.3 `account_otp_codes` (global, no RLS)

Staff phone login has no tenant, and `otp_codes` is per-tenant with RLS
(`otp_service.ts:70-72`), so staff OTP needs its own table. The same table carries the codes that
verify a **contact change** (5.1, `PATCH /staff/me`), so a new email or phone becomes the account's
only after its owner proves it.

```sql
CREATE TABLE account_otp_codes (
  id bigserial PRIMARY KEY,
  account_id bigint NULL REFERENCES accounts(id) ON DELETE CASCADE, -- NULL for login codes
  channel varchar(8) NOT NULL CHECK (channel IN ('sms','email')),
  destination varchar(254) NOT NULL,  -- normalized phone or lowercased email
  code_hash varchar(128) NOT NULL,
  purpose varchar(16) NOT NULL CHECK (purpose IN ('login','phone_change','email_change')),
  attempts smallint NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((purpose = 'login') = (account_id IS NULL))
);
CREATE INDEX account_otp_codes_destination_idx ON account_otp_codes (destination, created_at DESC);
```

The code logic is lifted out of `otp_service.ts` into a parameterized helper. Limiter keys are global
per destination. A periodic prune runs next to the existing OTP prune.

### 3.4 `tenants.created_by_account_id`

`bigint NULL REFERENCES accounts(id) ON DELETE SET NULL`, with index
`tenants_created_by_account_idx`. It is the **source of the cap count**: shops the account *created*,
not shops it owns. Promotions and transfers therefore never consume quota
(`service.membership.go:868-883` is the stridge lesson; an explicit column beats its
`invited_by IS NULL` heuristic once transfer exists).

### 3.5 `users` becomes the membership row (decision: keep `users`, no new table)

Justification, from the FK list:

- ~14 live FKs point at `users.id`: `auth_access_tokens` (shoppers), `customers.user_id`,
  `password_reset_tokens`, `product_import_mapping_presets`, `product_export_filter_presets`,
  `customer_segments`, `product_favorites`, `order_exports`, `admin_notifications`,
  `email_verification_tokens`, `composer_handoff_tokens`, `composer_sessions`, `composer_locks` (×2),
  `signup_handoff_tokens`.
- ~20 FK-less actor columns also hold `users.id`: `admin_audit_log.actor_user_id`, `*_history.actor_user_id`,
  notes `author_user_id`, `media.uploaded_by_user_id`, `order_refunds.refunded_by_user_id`,
  `storefront_design*`, `shop_page*`, imports and exports, `tenant_impersonation_events.target_user_id`, ….
- About 24 models `belongsTo(() => User)` for actor rendering.
- A separate `memberships` table would mean re-pointing all of that, or a permanent dual id.
  Keeping `users.id` as the membership id moves nothing. RLS on memberships stays
  (`users` is FORCE-RLS'd), and `ctx.auth.user` stays `User`.

The conversion runs in three migrations (section 3 table), in one release.

**Migration 5, `1750045400000_users_memberships_expand.ts`**, prepares the columns:

1. `ALTER TABLE users ADD COLUMN account_id bigint NULL REFERENCES accounts(id) ON DELETE RESTRICT;`.
2. Add `users.invited_by_user_id bigint NULL` (FK-less, like the other actor columns).
3. Drop the trigger `users_sync_shop_owner`, its function, and `users_admin_is_owner_check`
   (`1750020000000_owners_only.ts:117-134`). Replace `users_role_check` with
   `CHECK (role IN ('customer','owner','admin','staff'))`. The column is `varchar(16)` and stays so.
4. Drop `users_contact_check` and make `password_hash` nullable; migration 7 adds the final checks
   once the conversion has run.
5. **Unlink customers from staff rows**, as `1750020000000_owners_only.ts:102-105` did:
   `UPDATE customers SET user_id = NULL WHERE user_id IN (SELECT id FROM users WHERE role <> 'customer')`.
   Customer endpoints act on the linked `users` row (impersonate, delete, convert, merge, reset), so a
   customer linked to an owner row is an escalation path (5.1, customers).

**Migration 6, `1750045500000_convert_staff_to_accounts.ts`**, runs the account conversion (3.10),
which also does the **role mapping**: per tenant, the lowest-id live `role='admin'` row (today's
implicit owner) → `'owner'`; every other `role='admin'` row stays `'admin'` (the same word, now
meaning the non-owner admin role). Soft-deleted admin rows → `'admin'`. These console-added
co-owners never had billing, close-shop or transfer powers in the admin, because those did not
exist, so they lose nothing they used. Operators can promote them in the console.

**Migration 7, `1750045600000_memberships_constraints.ts`**, locks the shape in:

1. `CREATE UNIQUE INDEX users_tenant_account_unique ON users (tenant_id, account_id) WHERE account_id IS NOT NULL`.
   It is **not** partial on `deleted_at`: there is exactly one membership row per (shop, account)
   forever, and re-joining reactivates it (3.5.1).
2. `CHECK ((role = 'customer') = (account_id IS NULL))`.
3. **Staff rows carry no credentials:**
   `CHECK (role = 'customer' AND password_hash IS NOT NULL AND (email IS NOT NULL OR phone IS NOT NULL) OR role <> 'customer' AND email IS NULL AND phone IS NULL AND password_hash IS NULL)`.
   Shoppers keep their required hash and contact; a membership's contacts and password live only on
   the account.
4. Drop `users.is_shop_owner`. Its readers move to the role in P1-data (`shop_owner.ts` is deleted).
5. Change the `users_remember_deleted_admin` trigger to `WHEN (OLD.role <> 'customer')` and read the
   email and display name from `accounts a` by `OLD.account_id` (`coalesce(OLD.display_name,
   a.display_name)`). Hard deletes are now rare (tenant purge); soft removal is the norm.

**No credential copies.** From the cutover, membership rows carry no email, phone or password, so
there is nothing to keep in sync and the shopper collision on `(tenant_id,email)` and
`(tenant_id,phone)` ends at once: `E_EMAIL_IS_SHOPPER` and `E_STAFF_ACCOUNT` are deleted, and a
shopper and a staff member may share an email or phone in one shop. The shopper auth controllers
(`/api/v1/auth/*`) become shopper-only in the same phase, so a membership row can never obtain an
`oat_` token.

**One credential writer.** `AccountService.setPassword(accountId, plaintext, { reason, keepTokenId? })`
is the only writer of `accounts.password_hash`. In one `postgres_admin` transaction it hashes once
(through `Account.save()`), deletes every `act_` token of the account except `keepTokenId`, and marks
every unused account reset token used. After commit it revokes Composer sessions across the
memberships. Callers: account password change and reset, and the console's account-wide reset.
`AccountService.deactivate(accountId)` deletes the same tokens and Composer sessions; the staff guard
and `account_auth_middleware` refuse a deactivated account.

**`display_name` is mirrored** onto membership rows, so the ~24 actor preloads, `deleted_admins` and
`actor.ts` keep working without joining `accounts`. Migration `1750045900000` adds
`accounts_sync_display_name AFTER UPDATE OF display_name ON accounts` calling a **SECURITY DEFINER**
function owned by `raayti_admin`:
`UPDATE users SET display_name = NEW.display_name WHERE account_id = NEW.id`. It is cross-tenant, so it
must bypass RLS, which is why it is SECURITY DEFINER with `SET search_path = public`. Email, phone,
locale and avatar are **not** mirrored; readers that need them join `accounts`.

**Actor labels.** Several readers fall back to `users.email` when `display_name` is empty, and that
column is NULL for every membership from the cutover:
`admin_audit_log_transformer.ts:10`, `customer_status_history_transformer.ts:14`,
`customer_note_transformer.ts:15`, `composer/lock_service.ts:26-30` (`personName`, also used by
`toComposerUser`), `admin/media_controller.ts:361`, plus notification senders, the team list and the
actor email in exports. One helper, `ActorDirectory.labels(tenantId, userIds)`
(`app/services/members/actor_directory.ts`), returns
`coalesce(u.display_name, a.display_name, a.email)` and the account email per id, joining `accounts`
on `u.account_id` (columns `raayti_app` may read) and falling back to `deleted_admins`. Every reader
above switches to it in P1-data. `personName` takes the label instead of a `User`.

#### 3.5.1 Removal and re-join

- **Removal is soft:** `UPDATE users SET deleted_at = now() WHERE id = ? AND deleted_at IS NULL`. The
  row keeps its role for history. Soft removal keeps the member's saved views (`customer_segments`),
  exports and presets, and keeps actor names resolvable from the row itself. A hard `DELETE` would
  cascade all of them.
- **Re-join:** accepting a new invite for an account that has a removed row in that shop sets
  `deleted_at = NULL, role = <invite role>, invited_by_user_id = …`. FK continuity is kept: their old
  audit rows and the new ones belong to the same membership id.
- Every membership UPDATE is a targeted query-builder update that carries
  `AND deleted_at IS NULL`, writes only the columns it changes, and checks the affected row count
  (stridge `membership_repository.go:124-187`). Never `model.merge().save()` on a row read earlier.
- Removal and demotion also revoke the member's **pending invitations whose role the member can no
  longer grant** (`revoke_reason='inviter_removed'` on removal, `'inviter_demoted'` on demotion), and
  accept re-checks the inviter anyway (3.7).

### 3.6 Owners: invariant and the "primary owner"

- **Invariant:** every shop has ≥1 live `role='owner'` row. Every write that can reduce the owner
  count takes `pg_advisory_xact_lock(hashtextextended('raayti.memberships.tenant:' || tenant_id, 0))`
  inside its transaction, re-reads the target inside the lock, then counts the other live owners and
  answers 409 `E_LAST_OWNER` at zero. Those writes are: role change, removal, leave, transfer, and
  console removal. Keys are prefixed, as in `page_service.ts:119`, so tenant and account lock spaces
  cannot collide.
- **Primary owner** is used where today's code picks "the lowest-id admin": the billing email
  fallback, trial SMS, the impersonation default and the console's owner card. It is defined by
  `ShopMembers.primaryOwner(tenantId, client)` (`app/services/members/shop_members.ts`) = the live
  owner with the lowest `users.id`. That rule is deterministic and moves naturally on transfer (the
  old owner is demoted). `subscriptions.billing_email` and `billing_phone` remain explicit overrides.
  No `tenants.primary_owner_user_id` column is added.

### 3.7 `invitations` (tenant-scoped, RLS)

```sql
CREATE TABLE invitations (
  id                           bigserial PRIMARY KEY,
  tenant_id                    bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                                 REFERENCES tenants(id) ON DELETE CASCADE,
  email                        citext NOT NULL,
  role                         varchar(16) NOT NULL CHECK (role IN ('owner','admin','staff')),
  token_hash                   char(64) NOT NULL,                 -- sha256 hex of the 32-byte base64url token
  invited_by_user_id           bigint NULL,                       -- membership id (FK-less actor column), NULL when an operator invited
  invited_by_platform_user_id  bigint NULL REFERENCES platform_users(id) ON DELETE SET NULL,
  accepted_by_account_id       bigint NULL REFERENCES accounts(id) ON DELETE SET NULL,
  expires_at                   timestamptz NOT NULL,              -- now() + INVITATION_TTL_HOURS (168)
  accepted_at                  timestamptz NULL,
  revoked_at                   timestamptz NULL,
  revoke_reason                varchar(24) NULL CHECK (revoke_reason IN ('revoked','expired','declined','superseded','inviter_removed','inviter_demoted','member_exists')),
  last_sent_at                 timestamptz NOT NULL DEFAULT now(),
  send_count                   smallint NOT NULL DEFAULT 1,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitations_token_hash_unique ON invitations (token_hash);
CREATE UNIQUE INDEX invitations_one_live ON invitations (tenant_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX invitations_pending_email ON invitations (email) WHERE accepted_at IS NULL AND revoked_at IS NULL;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY; ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invitations USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint);
```

- **RLS, not control-plane.** The shop's team endpoints get isolation by construction. The two
  cross-tenant reads, lookup by token and "my pending invitations", go through
  `InvitationService` on `postgres_admin` with explicit filters. `start/tenant_scope.ts` auto-binds
  the `Invitation` model to the request transaction, which is correct for admin requests. The global
  `/staff/invitations/*` routes have no transaction, so they **must** pass
  `{ client: db.connection('postgres_admin') }`. Without it they run as `raayti_app` with no GUC and
  silently see zero rows.
- Expiry cannot sit in the partial index (`now()` is not immutable). A lapsed row therefore keeps
  holding its slot, and three things clean it up: `invite()` revokes a lapsed pending row
  (`revoke_reason='expired'`) **in the same transaction** as the insert; accept retires an expired
  row on read; and the scheduled job `invitations:sweep` (hourly) revokes expired rows.
- The table is empty at creation, so a plain `CREATE INDEX` is fine (no `CONCURRENTLY`).
- **The inviter's authority is re-checked at accept.** Inside the redeem transaction, a member-sent
  invitation is honoured only if `invited_by_user_id` is still a live member whose current role may
  grant the invited role (owner → any role; admin → admin or staff). Otherwise the invitation is
  revoked with `inviter_removed` or `inviter_demoted` and accept answers like any revoked invitation
  (404 `E_INVITATION_NOT_FOUND`).
  Operator-sent invitations (`invited_by_platform_user_id`) are exempt. Demotion and removal also
  revoke such invitations eagerly (3.5.1).

### 3.8 Account password reset tokens

`password_reset_tokens` gains `account_id bigint NULL REFERENCES accounts(id) ON DELETE CASCADE`.
`user_id` becomes nullable, with `CHECK (num_nonnulls(user_id, account_id) = 1)`. Staff resets mint
`account_id` rows; shopper resets keep `user_id`. The conversion deletes every staff-keyed `user_id`
token (3.10), so no old reset or owner-invite link survives the cutover. The account reset endpoint
sets the password through `AccountService.setPassword` (3.5), which also marks every other unused
reset token of that account used.

### 3.9 Per-account shop cap

- **Effective cap** = `COALESCE(accounts.max_shops, env ACCOUNT_MAX_SHOPS)`. The env default is `5`
  (`start/env.ts`, `app/services/platform/signup_config.ts` → `accountMaxShops`).
- **Count** = shops the account created that are not archived, **plus** shops it created that were
  archived within the last `ACCOUNT_SHOP_COOLDOWN_DAYS` (default 30, read from the `archived`
  lifecycle event's timestamp). It is taken under
  `pg_advisory_xact_lock(hashtextextended('raayti.accounts.shops:' || account_id, 0))`. The cooldown
  stops a close → create loop from minting endless 14-day trials.
- **Shop creation requires a verified phone.** `POST /staff/shops` answers
  `403 E_PHONE_VERIFICATION_REQUIRED` unless `accounts.phone_verified_at` is set. Accounts minted by
  `registerAndAccept` (email only) therefore cannot create shops until they verify a phone, and since
  a verified phone belongs to exactly one account (`accounts_phone_unique`), the per-account cap is
  also a per-verified-phone cap. Switcher creation keeps signup's anti-abuse: the per-IP limiter
  (`SIGNUP_LIMITS`, `start/limiter.ts:277`) plus `shopCreate` per account, signup's review mode
  (maintenance + lifecycle event) and the lead checks signup runs.
- **One cap governs both** marketing signup and switcher creation. `SIGNUP_MAX_SHOPS_PER_PHONE` (default
  2) is retired: a verified phone resolves to exactly one account, so the per-account cap subsumes the
  per-phone one. Remove the setting from `signup_config.ts`, `signup_console_service.ts:210`, env docs
  and compose in P1-data: the per-phone count reads `users.phone`, which the conversion strips from
  staff rows.
- **Provenance stamp.** Switcher shops are stamped under the **same** key signup uses,
  `tenants.attributes.signup = { source: 'switcher', account_id, created_at }`. Trial expiry selects
  `t.attributes -> 'signup' IS NOT NULL` (`trial_service.ts:85`), and the console's self-serve filter
  (`platform/tenants_controller.ts:65`) and `tenant_transformer.ts:52` (`signupSummaryOf`) key on it
  too. A separate `attributes.source` would give switcher shops a trial that never ends.
  `signupSummaryOf` and the console's `GET /tenants/:id/signup` card must tolerate a `signup` object
  with no signup-record fields (`source: 'switcher'`), and a spec covers trial expiry for a switcher
  shop.
- **Conversion:** `tenants.created_by_account_id` = the owner's account for tenants with
  `attributes ? 'signup'` (self-serve). Console-provisioned shops stay `NULL`: operator-made shops do
  not count against a person's quota.
- **Operator override:** `PATCH /api/v1/platform/accounts/:id { max_shops: number|null }`, audited via
  `platform_audit`.

### 3.10 Account conversion (`1750045500000`, run in `this.defer`)

The code lives in `database/sql/account_conversion.ts` as one exported function,
`runAccountConversion(client)`, so `tests/functional/foundation/account_conversion.spec.ts` can seed
`users` and run exactly what the migration runs. It runs on `postgres_admin`, which bypasses RLS, and
moves hashes with the query builder only (3.1).

**Why the rules can be simple.** Nothing is live, so every existing staff row is spin, demo or staging
data that the team or a seeder created. Merging those rows by email cannot hand a real person's shops
to someone else. The verified-contact rules (3.1) govern every runtime path from the cutover on:
signup attaches by verified phone only, operator attach needs a verified email, invitations need the
token or a verified email, and contact changes are two-step. The conversion never marks an email
verified, so a converted email grants nothing until its owner proves it.

**Rules**

1. **Staff rows** = `role <> 'customer'`, including soft-deleted ones, because a removed person may
   come back.
2. **Groups.** Rows with an email are grouped by lowercased email. Rows without an email are grouped
   by normalized phone; such a group joins the email group whose rows carry that phone, if exactly one
   does. Every remaining row is its own account. If a group would put two rows of one tenant on one
   account, the migration **aborts** with an error naming the rows, so they are fixed by hand (on a
   spin: re-seed). That cannot happen with seeded data.
3. **Contacts per account:** `email` = the group's email. `phone` = the phone of the group's most
   recently used row, kept only if no other account claims it (a phone carried by two groups goes to
   neither). `phone_verified_at` = the signup's verification time when the phone equals the phone
   recorded in `signups` for one of the group's self-serve tenants (OTP-verified at signup), else
   NULL. `email_verified_at` is NULL for every account. `accounts_contact_check` holds because
   `users_contact_check` guaranteed each row an email or a phone, and a group that loses its phone
   still has its email.
4. **Credentials and profile.** The account's `password_hash`, `display_name`, `locale` and `avatar`
   come from the group's most recently used row (`last_login_at DESC NULLS LAST, id DESC`). The other
   rows' passwords are discarded: their owners use "forgot password" or an operator reset.
5. **Link and strip.** `UPDATE users SET account_id = …` for every staff row, then the role mapping
   (3.5), then `UPDATE users SET email = NULL, phone = NULL, password_hash = NULL WHERE role <>
   'customer'`.
6. **Tokens.** Delete every staff row's `auth_access_tokens` (`oat_`) and every unused
   `password_reset_tokens` row keyed on a staff `user_id`. Nobody can redeem them after the cutover.
7. Set `tenants.created_by_account_id` per 3.9 and print counts (accounts created, rows merged by
   email, by phone, singletons, phones dropped).

Seed expectation: about 60 seeded admin rows become about 22 accounts. The migration prints the
counts above. After the cutover the dev seed creates accounts directly (5.1), so the conversion only
matters for databases that already hold data (spins, staging).

### 3.11 RLS stance and the isolation spec

- Global tables with no RLS and no `tenant_id`: `accounts`, `account_access_tokens`,
  `account_otp_codes`. Add them to `GLOBAL_TABLES` in
  `tests/functional/foundation/rls_isolation.spec.ts:28-49`, and assert their `raayti_app` grants
  (3.1).
- `invitations`: tenant RLS. The spec's "every tenant_id table has RLS" rule covers it automatically.
- Cross-tenant membership listing (`/staff/me`, the resolver, signup's existing shops) is done by one
  service, `AccountDirectory.memberships(accountId)` (`app/services/accounts/account_directory.ts`), on
  `postgres_admin`, and only on tenant-less `/api/v1/staff/*` and platform paths:
  `SELECT u.id, u.role, t.id, t.slug, t.name, t.status, … FROM users u JOIN tenants t … WHERE u.account_id = ? AND u.role <> 'customer' AND u.deleted_at IS NULL`.

### 3.12 Dedicated-DB implications (seam only)

`accounts`, `account_access_tokens`, `account_otp_codes` and `tenants` are control-plane and stay in
the shared database. On a future dedicated tenant (`tenants.connection_name` set):

- `users.account_id` cannot be a real FK.
- `AccountDirectory` cannot JOIN the tenant database. It would need a global
  `account_memberships(account_id, tenant_id, user_id, role)` directory kept in sync on membership
  writes. Because `AccountDirectory` is the only reader, that change stays local.
- The staff guard must read token and account on the shared `postgres` connection while the request
  transaction sits on the tenant connection. Cache token verification (60 s, keyed by token hash) to
  avoid the two-connection pool deadlock (`access_tokens_provider.ts:57-73`).

None of this is built now. The guard asserts `resolveTenantConnection(tenant) === 'postgres'` and
fails loudly otherwise.

### 3.13 Activity bookkeeping

A global login has no tenant, so `recordAdminLogin(tenantId)` (`login_controller.ts:46`, which feeds
the health score's `admin_logins_14d`) moves to the guard: **once per (tenant, account, UTC day)**,
deduped with Redis `SET NX EX 86400` on `admin_seen:<tenant>:<account>:<yyyymmdd>`. On first sight
it calls `recordAdminLogin(tenantId)` and updates `users.last_login_at` on the membership row, which
keeps its per-shop meaning in the console members list. The update runs **on the request
transaction**, inside the guard, where `app.current_tenant` is set. After commit there is no GUC, and
on `raayti_app` a FORCE-RLS update would silently match zero rows. If the request rolls back, that
day's bookkeeping is lost, which is acceptable for an activity hint. `accounts.last_login_at` is
written at login, on `postgres_admin`.

---

## 4. Authorization matrix

### 4.1 Model

- `app/authz/roles.ts`: `ROLE_RANK = { staff: 1, admin: 2, owner: 3 }`, `isMemberRole(role)`,
  `atLeast(role, min)`.
- `app/authz/capabilities.ts`: `CAPABILITY_MIN_ROLE: Record<Capability, MemberRole>`, the **single
  matrix**. The route `member({min})` options are set to match it, and
  `tests/functional/authz/route_roles.spec.ts` asserts that **every** `/api/v1/admin/*` route carries
  `member` with a declared minimum. The route table is walked with `router.toJSON()`, and an explicit
  map compares sensitive routes against the matrix.
- `GET /api/v1/admin/membership` returns
  `capabilities: Record<Capability, { allowed: true } | { allowed: false, required: 'admin' | 'owner' }>`
  computed server-side. The admin UI gates **only** on this. Keeping the matrix in the API (it does not
  depend on `@raayti/shared`, and adding that dependency would need owner approval) makes drift
  impossible.
- `app/abilities/main.ts`: `isAdmin` becomes `atLeast(user.role, 'admin')`, and `viewProduct`
  accepts any member role. The never-called abilities (`refundOrder`, `editOrder`, `viewCustomer`,
  `editCustomer`, `impersonateCustomer`, `mergeCustomer`, `editProduct`, `deleteProduct`, `adminOnly`)
  are **deleted**: role gating lives at the route level, and row-ownership abilities stay as they are.

### 4.2 Matrix

Legend: ✔ allowed · ✖ refused (API 403 `E_ROLE_REQUIRED`; UI hidden section + server `notFound()`, or
disabled with a reason inside a visible screen).

| Capability | Covers (route files) | owner | admin | staff | UI mirror |
| --- | --- | --- | --- | --- | --- |
| `analytics.view` | `admin_insights`, `admin_reports`, dashboard | ✔ | ✔ | ✔ | — |
| `catalog.manage` | `admin_catalog`, `admin_merchandising`, `merchandising.ts`, `admin_recommendations`, `admin_review_replies`, `admin_links`, product imports/exports | ✔ | ✔ | ✔ | — |
| `orders.manage` | `admin_orders`, `admin_refunds`, `admin_notes`, order exports, `account_area.ts` admin returns, payment attempts (read) | ✔ | ✔ | ✔ | — |
| `customers.manage` | `admin_customers`, `admin_customer_notes`, `admin_customer_tags`, `admin_customer_segments`, customer actions except the ones below; create a customer **without** a password; send a password-reset link | ✔ | ✔ | ✔ | — |
| `customers.impersonate` | `admin_customer_actions` impersonate (shopper token), **and every path where the operator chooses a shopper's password**: create-with-password and convert-to-account with a password. Knowing the password is the same power as impersonating. | ✔ | ✔ | ✖ | button disabled with reason; staff convert sends a set-password link instead |
| `marketing.manage` | `admin_coupons`, segments, `messaging.ts` delivery log (read) | ✔ | ✔ | ✔ | — |
| `content.manage` | `admin_pages`, banners, `admin_media`, `admin_posts` (posts, drafts, post categories and tags) | ✔ | ✔ | ✔ | — |
| `posts.publish` | `admin_posts` publish, schedule, unschedule, visibility, version restore, pin order (per-route gate, `mcp: "refuse"`); trash, bulk trash and live-affecting meta of a live or scheduled post (checked in the service) | ✔ | ✔ | ✖ | staff write drafts: no publish primary, live meta read-only |
| `design.manage` | `composer.ts` (handoff, sessions), storefront templates (`admin_shop` template), branding settings | ✔ | ✔ | ✖ | "Design" nav hidden, routes 404; "Customize shop" disabled with reason elsewhere |
| `settings.view` | settings **GETs without secrets** that day-to-day screens need. Order detail and new order read `GET /admin/shipping-carriers` (`shipping-card.tsx`, `orders-detail.tsx`, `order-dialogs.tsx`); list scope reads tax classes (`components/list-scope/scope-records.ts`). So: `GET /admin/settings/datetime`, `GET /admin/settings/general`, `GET /admin/settings/branding`, `GET /admin/shop`, `GET /admin/shipping-carriers`, shipping methods/zones index, tax classes/rates index, payment gateways **index as a names-only projection** (key, display name, enabled, logo), and the registry groups `GET /admin/settings/merchandising` (deals, collections) and `GET /admin/settings/products` (product quick edit). Before P2-auth enforces the matrix, grep `apps/admin/src` for every settings query a non-settings screen calls and add any other GET here, after confirming its response carries no credential. | ✔ | ✔ | ✔ | — |
| `settings.manage` | every write in `admin_settings`, `admin_store_config`, messages templates, SMS settings (GET too: carries provider config) | ✔ | ✔ | ✖ | Settings nav and tabs hidden, routes 404 |
| `payments.manage` | `admin_payments` gateway show/update/reorder, and the gateway index's `maskedSettings` (merchant and terminal ids, `payment_gateway_transformer.ts:43-65`). The transformer omits `settings` unless the caller holds this capability. | ✔ | ✔ | ✖ | hidden with settings |
| `team.manage` | new `/admin/team/*` (list, invite, resend, revoke, role change, remove) | ✔ | ✔ (not owners) | ✖ | Team tab hidden for staff; inside the roster an act the role cannot do is **absent**, one an invariant blocks is **disabled with a reason** |
| `owners.manage` | grant/revoke the owner role, invite as owner, remove an owner | ✔ | ✖ | ✖ | owner options absent for admins |
| `billing.view` | `GET /admin/usage` (Settings → Plan and usage) and the `GET /admin/subscription` **summary** the shell's trial banner needs: status, plan name, trial end, the system pause | ✔ | ✔ | ✔ | — |
| `billing.manage` | the `open_invoices` and payment-instruction fields of `GET /admin/subscription`. Today `subscription_controller.ts:20-49` returns everything on one endpoint; the controller now includes those fields only when the caller holds this capability, so the endpoint keeps one shape. Plan change and invoice payment do not exist yet; when they are built they join this row. | ✔ | ✖ | ✖ | Subscription page 404 for non-owners; the banner CTA is disabled with "Only owners manage billing" |
| `domains.manage` | `/admin/domains`: list, connect, check, make main, remove (Settings → Domains); at most 5 custom domains per shop. The console keeps its own screen over the same service. | ✔ | ✔ | ✖ | Domains tab hidden for staff |
| `shop.close` | new `POST /admin/shop/close` (danger zone). Requires a `reauth_token`. Refused under impersonation. | ✔ | ✖ | ✖ | Danger zone section shown to owners only |
| `ownership.transfer` | new `POST /admin/team/transfer-ownership`. Requires a `reauth_token`. Refused under impersonation. | ✔ | ✖ | ✖ | owner-only action |
| `profile.self` | `/staff/me` profile, password, avatar; `admin_notifications` (own) | ✔ | ✔ | ✔ | — |

Role-change rules, enforced in `MembershipService` and not just by route:

- **Owner** may set any member's role (including owner), remove anyone, and invite any role, subject
  to the last-owner invariant.
- **Admin** may invite `admin` or `staff`, switch non-owners between admin and staff, and remove
  admins and staff. Admins never touch owner rows (`403 E_ROLE_REQUIRED`, `required: 'owner'`).
- **Nobody changes their own role** (`409 E_CANNOT_CHANGE_OWN_ROLE`), except through transfer.
  Anyone may **leave** unless they are the last owner.
- **Transfer ownership** sets target := owner and self := admin in one locked transaction.
  "Promote to owner" without self-demotion is just a role change by an owner.
- **Same-role PATCH is a no-op:** 200, no audit row (settle-then-persist backend rule, AGENTS.md).
- **Imports and exports** stay per-member: row ownership is unchanged, and colleagues do not see each
  other's jobs.

- **Impersonation:** every `team.manage`, `owners.manage`, `ownership.transfer`, `shop.close` and
  profile write is refused for an impersonation token (`403 E_IMPERSONATION_SCOPE`, 2.3), whatever the
  impersonated member's role.

- **Re-authentication** for `shop.close` and `ownership.transfer`: the hash is not readable on the
  request transaction (3.1), and a tenant request must not wait on a second connection. So the admin
  first calls tenant-less `POST /staff/auth/reauth { password }` (or `{ code }` after
  `POST /staff/auth/reauth/code` texts one to the verified phone), which verifies on `postgres_admin`
  and returns a 5-minute, single-use `reauth_token` (stored hashed in Redis, bound to the account and
  the calling `act_` token). The two shop routes require it and consume it with `GETDEL`.

`shop.close`: `POST /api/v1/admin/shop/close { confirm_slug, reauth_token, reason }` calls
`TenantLifecycleService` `archive` with a new actor kind `{ kind: 'owner', userId }` (today the
service takes an operator actor). It voids open invoices per the existing option and logs a lifecycle
event. Unarchive stays operator-only.

---

## 5. Touchpoints by package

### 5.1 `apps/api`

**Auth and identity (new)**
- `app/models/account.ts`, `app/models/account_access_token.ts`, `app/models/invitation.ts`,
  `app/models/account_otp_code.ts`.
- `app/auth/staff_guard.ts` (2.3) plus its registration in `config/auth.ts`. The default guard stays
  `api`.
- `app/middleware/account_auth_middleware.ts`, `app/middleware/member_middleware.ts`, registered in
  `start/kernel.ts` (`accountAuth`, `member`). `admin_middleware.ts` is **deleted in P2-auth**: every
  route moves to `member`.
- `app/authz/roles.ts`, `app/authz/capabilities.ts`.
- `app/services/accounts/account_service.ts` (all on `postgres_admin`, called only from tenant-less
  code):
  - `resolveForSignup({ verifiedPhone, email? })`: matches **only** an account whose `phone` equals the
    OTP-verified phone **and** has `phone_verified_at`. If an account holds that phone unverified, the
    phone is removed from it (logged, and that account's owner is told by email if it has one) and a
    new account is created: an unproven phone never attaches a shop. The email is attached, unverified,
    only if no account holds it; otherwise it is dropped. It never matches by email.
  - `resolveForOperator({ email?, phone? })` (console provisioning, console attach): matches an
    account by email only if `email_verified_at` is set, or by phone only if `phone_verified_at` is
    set. An existing account whose contact matches but is unverified → `409 E_ACCOUNT_UNVERIFIED`,
    and the console offers an invitation instead.
  - `verifyLogin(email | phone, password)` with a dummy-hash verify when nothing matches (2.5).
  - `setPassword` and `deactivate` (3.5), the only writers of credentials.
  - `changeEmail` / `changePhone`: two steps. The request requires the current password (or a fresh
    OTP for a passwordless phone account) and sends a code to the **new** address (`account_otp_codes`,
    `email_change` / `phone_change`). The confirm step, within 15 minutes, swaps the contact and sets
    its verified timestamp. Global uniqueness is checked at both steps; a collision answers the
    existing `E_EMAIL_TAKEN` / `E_PHONE_TAKEN` 422. The old address gets a notice. The account's
    current address is accepted while it is unverified, so the same two steps verify it in place
    (confirm then only stamps the timestamp: no notice, no burned links); a verified current address
    answers `E_CONTACT_UNCHANGED`.
  - `revokeAllSessions(accountId, reason)` (deletes all `act_` tokens and loops memberships with
    `revokeUserSessions`).
- `app/services/accounts/account_directory.ts` (3.11).
- `app/services/members/shop_members.ts`: `primaryOwner`, `owners`, `members`, `countOwners` (inside
  the lock).
- `app/services/members/membership_service.ts`: `changeRole`, `remove`, `leave`, `transferOwnership`,
  `reactivate`, all under the tenant advisory lock. **Removal, in one transaction:** lock → re-read
  the target `FOR UPDATE` → last-owner check → revoke Composer sessions, locks and handoffs for
  (tenant, user) **on the same transaction**. Add an in-transaction variant next to
  `revokeUserSessions` in `app/services/composer/session_service.ts:74-90`:
  `revokeUserSessionsInTrx(trx, tenantId, userId, reason)`. **Keep** today's `revokeUserSessions`,
  which commits on its own `postgres_admin` connection on purpose: refusal paths whose request
  transaction rolls back (the composer session middleware's 403, the editor's role re-check) must
  still kill the session. Removal, demotion and leave use the in-transaction variant (the revoke must
  roll back with them); refusals keep the committing one. Then soft-delete, revoke invitations sent by
  the removed member (`revoke_reason='inviter_removed'`), and write the audit row `member.removed` /
  `member.left`. A revoke failure aborts the removal.
- `app/services/members/invitation_service.ts`: `invite`, `resend` (new token, `send_count+1`,
  `last_sent_at`), `revoke`, `lookup(token)`, `accept(token, account)`,
  `registerAndAccept(token, {password, displayName})`, `decline(id, account)`, `pendingFor(account)`.
  Tokens are `randomBytes(32).toString('base64url')`; only `createHash('sha256')` hex is stored
  (node:crypto, no new dependency). The plaintext goes only into the email body, never into logs or
  responses.
  - **Accept state machine** (stridge `service.invitation.go:642-905`): unknown hash → 404
    `E_INVITATION_NOT_FOUND`; revoked → 404; accepted → 409 `E_INVITATION_ACCEPTED`; expired → 410
    `E_INVITATION_EXPIRED` (retire on read); email ≠ account email → 403 `E_INVITATION_EMAIL_MISMATCH`.
    An account whose email matches but is unverified is treated as matching: the token proves the
    mailbox, so accept also sets `email_verified_at`. **Exception:** if the account has no email and
    the invite email is not held by another account with `email_verified_at`, accept **attaches** the
    email (the token proves the mailbox) and marks it verified; an unverified holder loses it (logged).
    The redeem transaction (`postgres_admin`, explicit `tenant_id`) takes the tenant advisory lock,
    does `SELECT … FOR UPDATE` on the invitation, re-checks the inviter's authority (3.7) and
    already-member **inside** the transaction (live row → 409 `E_ALREADY_MEMBER`; removed row →
    reactivate), inserts or reactivates the membership, then sets `accepted_at` and
    `accepted_by_account_id` and writes the audit row.
  - **`registerAndAccept`:** one transaction creates the account with the email **taken from the
    invitation, never from the client**, marks it verified, then creates the membership and the
    acceptance. If an account holds that email **verified** → 409 `E_ACCOUNT_EXISTS` (the UI sends the
    user to log in). If it holds it **unverified**, the email moves to the new account (the token
    proves the mailbox; the old holder is logged and notified), so a squatted, unproven email cannot
    block the real invitee.
  - **Accept by id** (the picker's "accept", `POST /staff/invitations/:id/accept`) is allowed only when
    the account's email equals the invitation email **and** `email_verified_at` is set. Otherwise the
    picker offers decline plus "use the link in your email".
  - **Invite:** requires `team.manage` (and `owners.manage` for role owner). A live member with that
    email → 409 `E_ALREADY_MEMBER`. A redeemable pending invite → 409 `E_INVITATION_PENDING`. A lapsed
    one is revoked in the same transaction. A unique violation on `invitations_one_live` maps to 409
    as a backstop. The email is sent after commit through the existing mail queue; a send failure is
    logged, and the UI offers "resend".
- `app/services/accounts/account_shop_service.ts`: `createShop(account, {name, slug})`. Requires
  `phone_verified_at` (3.9), takes the account advisory lock, counts against the cap
  (`422 E_SHOP_LIMIT_REACHED`, `meta: {used, max}`), applies `signup_slug_policy` (which refuses
  all-digit slugs), then calls
  `TenantProvisioningService.provisionInTrx({ ownerAccountId, createdByAccountId, trialDays: signupConfig().trialDays, setupFee: 0, plan: <signup default plan> })`.
  It reuses signup's mode handling (review mode → maintenance plus lifecycle event) and lead checks,
  and stamps `tenants.attributes.signup = { source: 'switcher', … }` (3.9).
- `app/jobs/invitations_sweep_job.ts` (or a scheduler entry next to the existing prune jobs): hourly.

**Controllers and routes (new)** in `start/routes/staff.ts`, all under `/api/v1/staff`:

| Method + path | Auth | Purpose |
| --- | --- | --- |
| `POST /auth/login` | — | `{email, password}` → `{ token, account, memberships }`. One `E_INVALID_CREDENTIALS` 401 for every failure, dummy-hash verify when nothing matches. Limiters: per IP 5/min, per email 5/min (global key). |
| `POST /auth/reauth` | accountAuth (not impersonation) | `{password}` or `{code}` → `{ reauth_token }`, 5 minutes, single use (4.2). |
| `POST /auth/reauth/code` | accountAuth (not impersonation) | Texts a re-auth code to the account's verified phone (4.2; P3-team review fixes). |
| `POST /auth/otp/request`, `/auth/otp/verify` | — | Account phone login over `account_otp_codes`. A successful verify sets `phone_verified_at`. Uniform `202` on request whether or not an account holds the phone, and `503 E_STAFF_SMS_UNAVAILABLE` for every phone when no SMS can leave. Limiters per phone and IP. |
| `POST /auth/logout` | accountAuth | Deletes the current token and revokes Composer sessions for all memberships. Under an impersonation token it deletes only that token and does **not** revoke the member's Composer sessions: today `logout_controller.ts:21-23` does, which cuts off the real member's open editor when an operator leaves. An editor session the operator opened during impersonation lives until its own expiry (documented residual). |
| `POST /auth/password/forgot`, `/auth/password/reset` | — | Account-level. Forgot always answers `202`, mail in a queued job (2.5). Reset goes through `AccountService.setPassword` (account hash written, every `act_` token deleted, Composer sessions revoked). |
| `POST /auth/handoff/exchange` | — | `{code}` → reads `signup_handoff_tokens` by hash on `postgres_admin`, resolves `user.account_id`, mints an account token, returns `{ token, account, shop: {slug,name}, owner_phone_masked, new_shop }`. Any live member may use it, because `POST /signup/enter` mints codes for shops a person already belongs to. Keeps the 404/410 split. Safe only because signup resolves the account by verified phone alone (`resolveForSignup`); a spec proves that a signup carrying another account's email gets its own account and the handoff never yields the other account. |
| `POST /auth/impersonation/stop` | accountAuth (impersonation) | Closes `tenant_impersonation_events` and deletes the token. |
| `GET /me` | accountAuth | `{ account, memberships: [{ membership_id, role, shop: {id, slug, name, logo, status} }], pending_invitations: n, shops: { used, max }, impersonated_by }` |
| `PATCH /me`, `POST /me/password`, `PUT/DELETE /me/avatar` | accountAuth (not impersonation) | Profile at account level: display name, locale, avatar apply at once. **Email and phone changes are two-step** (`POST /me/email`, `POST /me/email/confirm`, `POST /me/phone`, `POST /me/phone/confirm`): current password (for the email, a `reauth_token` works too: a phone signup has no password) plus a code sent to the new address (`AccountService.changeEmail` / `changePhone`). `POST /me/password` requires the current password and goes through `setPassword` with `keepTokenId` = the current token. The avatar goes to `accounts/{id}/avatar/<random>.webp` on the media disk (WebP pipeline). |
| `GET /invitations` | accountAuth (not impersonation) | My pending invitations (shop name/logo, role, inviter name, expiry), **only when `email_verified_at` is set**; otherwise an empty list plus `email_unverified: true`, so the picker can prompt verification. |
| `POST /invitations/lookup` | — | `{token}` → `{ status, shop: {name, logo}, inviter, email, role, expires_at, account_exists }`. A POST body keeps the token out of URLs and logs. Every unreadable token collapses to 404. |
| `POST /invitations/accept` | accountAuth (not impersonation) | `{token}` |
| `POST /invitations/:id/accept` | accountAuth (not impersonation) | Accept by id, only with a verified matching email (5.1, InvitationService). |
| `POST /invitations/register-and-accept` | — | `{token, password, display_name}` → also returns a token. |
| `POST /invitations/:id/decline` | accountAuth | Only invitations addressed to me (others → 404). |
| `POST /shops` | accountAuth (not impersonation) | Create shop (verified phone, cap). Returns `{ shop, admin_url }`. |

Shop-scoped additions (tenant header, `staff` guard):
- `GET /api/v1/admin/membership` (min staff) → `{ membership: {id, role}, account: AccountSummary, shop, capabilities, impersonated_by }`.
- `start/routes/admin_team.ts` (min admin): `GET /admin/team/members`, `GET /admin/team/invitations`,
  `POST /admin/team/invitations`, `POST /admin/team/invitations/:id/resend`,
  `DELETE /admin/team/invitations/:id`, `PATCH /admin/team/members/:id {role}`,
  `DELETE /admin/team/members/:id`. Plus `POST /admin/team/leave` (min staff) and
  `POST /admin/team/transfer-ownership {member_id, reauth_token}` (min owner). Every team route
  carries `impersonation: 'refuse'` (2.3).
- `POST /admin/shop/close` (min owner, `impersonation: 'refuse'`).
- `GET /admin/subscription` filters its invoice fields by `billing.manage` (4.2).

**Existing files to change**
- `start/routes/admin_*.ts`, `composer.ts`, `messaging.ts`, `merchandising.ts`, `account_area.ts`:
  swap `auth(api)+admin()` for `auth(['staff'])+member({min})` per 4.2. `admin_profile.ts` and
  `profile_controller.ts` are deleted; the profile lives on `/staff/me` (2.3).
- `start/transmit.ts` (2.4). `start/limiter.ts`: new limiters `staffLoginIp`, `staffLoginEmail`,
  `staffOtp`, `staffReauth` (5/min per account), `contactChange` (5/h per account, 3/h per
  destination), `invitationCreate` (20/h per tenant + 5/min per member), `invitationLookup`
  (10/min/IP), `shopCreate` (3/h per account, plus the signup per-IP limits). `adminWriteLimiter` keeps its key on the membership id.
- `app/middleware/tenant_context_middleware.ts`: add `/api/v1/staff/` to the skip list, and write
  its unknown-ref 404 through `tenantNotFound` (2.3). A spec proves `/api/v1/staff/../admin/orders`
  (and its percent-encoded form) never reaches an admin route without a tenant.
- `app/services/admin_audit_log_service.ts:27` and the eight controller call sites of
  `ctx.auth.authenticate()` (2.3): switch to `ctx.auth.getUserOrFail()` / `ctx.auth.user`, and record
  `impersonated_by` in the payload when the current token carries it.
- `app/services/shop_owner.ts` is deleted with the `is_shop_owner` column (P1-data). Callers:
  `admin_middleware.ts:24` (→ `member`), `composer_session_middleware.ts:40` (→
  `atLeast(role,'admin')` + account live), `composer/sessions_controller.ts:71` (same),
  `signup_handoff_controller.ts:57` (the shopper-host `POST /api/v1/auth/handoff/exchange`,
  `start/routes/auth.ts:31`, **deleted with its route** in P2-auth; the staff handoff replaces it),
  `me_controller.ts:42` (field dropped), `abilities/main.ts:23`.
- `app/controllers/composer/sessions_controller.ts:52`: the origin check compares against
  `adminOrigin()`. The tenant-bound single-use token plus the membership re-check carry the shop
  binding. Invert `tests/functional/composer/handoff_session.spec.ts:145,164`: another shop's admin
  URL now has the **same** origin, so the "wrong origin" case becomes a foreign origin such as
  `https://evil.example`. Update the docblock of `apps/admin/src/app/api/composer/launch/route.ts`
  in the same change: it says the browser's Origin binds the shop, and on one host only the
  tenant-bound token does.
- `app/controllers/platform/impersonation_controller.ts:17-76`: mints the pinned `act_` token and
  adds `impersonate_url = ${adminOrigin()}/api/impersonate` (2.3). `auth/impersonation_stop_controller.ts`
  is replaced by the staff route `POST /staff/auth/impersonation/stop`.
- `app/controllers/auth/login_controller.ts`, `otp_controller.ts`, `logout_controller.ts`,
  `password_forgot_controller.ts`, `password_reset_controller.ts`, `account/me_controller.ts`: they
  lose their admin branches (`recordAdminLogin`, `audience:'admin'`, `findOwnerByPhone`, Composer
  revoke when the role is admin, `is_shop_owner`, `E_STAFF_ACCOUNT` for staff phones) in P1-data, when
  staff rows lose their credentials. They become shopper-only.
- `app/services/tenant_provisioning_service.ts:265-277`: takes `ownerAccountId` **or** owner
  credentials, resolved by the caller's rule: signup → `resolveForSignup` (verified phone only),
  console and CLI → `resolveForOperator` (verified contacts only), seeders → by email (dev data).
  Inserts `users {tenant_id, account_id, role: 'owner', display_name}` with no email, phone or hash
  (3.5). A new account gets the plaintext through `Account.save()`. Stamps `created_by_account_id` when told to. Generates a password only when it
  creates a new account. Callers: `platform/tenants_controller.ts:209-298`,
  `signup_service.ts:349`, `commands/tenant_create.ts:52-60`, `demo_tenants_seeder.ts:103-119`,
  `dev_demo_shop/importer.ts:221-229`, `db_bulk_seed`.
- `app/services/platform/signup_service.ts`: after phone verification,
  `AccountService.resolveForSignup({ verifiedPhone, email? })`. It never matches by email. If an
  account already holds that phone **verified**, the new shop is attached to it (owner decision) and
  its password and email are never overwritten; the person signs in with their existing account. The cap moves to
  the per-account count (3.9) under the account lock, replacing the per-phone lock and count
  (`:155-168, :276, :335-337`). `mintHandoff` is unchanged (`user_id` = membership).
  `handoffUrlFor = ${adminOrigin()}/api/signup-handoff?code=`. `replay` finds the owner through the
  account's membership (`:449-490`).
- `app/services/platform/signup_verification_service.ts:195-207`: `existingShopsFor(phone)` goes
  account → `AccountDirectory`, with `admin_url = adminShopUrl(slug)`.
- `app/services/platform/admin_url.ts`: replace with
  `adminOrigin()` (= `ADMIN_ORIGIN` env, else `https://${ADMIN_DOMAIN_SUFFIX}`) and
  `adminShopUrl(slug, path = '')` (= `ADMIN_URL_TEMPLATE` with `{slug}`, else `${adminOrigin()}/${slug}`, then `path`).
  `adminUrlFor(slug)` is removed, not aliased. `adminOrigin()` lands in P2-auth (impersonation);
  the switch of every other caller is P4-admin. Callers: `shop_urls.ts:47-50` (`adminOriginFor` → `adminShopUrl`), `order_notifications.ts:109`,
  `account_emails.ts:38-40`, `owner_credentials_service.ts:124,160`, `shop_owners_service.ts:117`,
  `signup_service.ts:114,440,486`, `signup_verification_service.ts:207`, `tenants_controller.ts:298`,
  `impersonation_controller.ts:73`, `composer/sessions_controller.ts:52`.
- `app/services/platform/domain_suffixes.ts`: **no semantic change.** `ADMIN_DOMAIN_SUFFIX` stays
  `admin.<domain>`, which *is* the admin host. `platformDomain()` still drops the first label, and
  `isPlatformHost` still treats `<slug>.admin.<domain>` as platform (non-resolving), which the
  redirect needs. Update `start/env.ts:179-195` docs and add `ADMIN_ORIGIN` (optional; spin sets it
  because of the port), `ACCOUNT_MAX_SHOPS`, `ACCOUNT_SHOP_COOLDOWN_DAYS` and `INVITATION_TTL_HOURS`.
- **"Lowest-id admin" sites → `ShopMembers`:** `impersonation_controller.ts:32-39`,
  `owner_credentials_service.ts:64-75`, `subscription_service.ts:279-286` (billing email = override,
  else primary owner's account email), `subscription_backfill.ts:51-53`, `trial_service.ts:187-197`
  (phone = `billing_phone`, else primary owner's `account.phone`), `order_notifications.ts:99-110`
  (recipients: live **owners and admins** whose account has an email; locale from the account; link
  `adminShopUrl(slug, '/orders/'+id)`).
- `app/services/notifications/admin_notifier.ts:71-75`: fan out to live members
  (`role IN ('owner','admin','staff')`), with an optional `minRole` per notification type. Billing and
  subscription notifications use `owner`.
- `app/services/messaging/account_emails.ts`: shopper-only path. New `app/mails/staff_reset_mail.ts`,
  `staff_invitation_mail.ts` and `shop_created_mail.ts` (fa first, en kept compiling) link to
  `${adminOrigin()}/reset-password?token=` and `${adminOrigin()}/invite/<token>`.
  `mails/owner_invite_mail.ts` is retired in P3-team (console owner invites become invitations).
- `app/services/platform/owner_credentials_service.ts`: `findOwner` → primary owner.
  "Reset credentials" is **account-wide**: it calls `AccountService.setPassword` with the generated
  password, so every `act_` token of the account dies. The response and the console copy must say it
  signs the person out of **every** shop. The owner invite becomes an `invitations` row (role owner,
  `invited_by_platform_user_id`) in P3-team.
- `app/services/platform/shop_owners_service.ts`: becomes `platform/shop_members_service.ts`, a thin
  wrapper over `MembershipService` and `InvitationService` with the operator as actor. Add means
  attach an existing account by **verified** email (direct membership, audited) or invite. An
  unverified match answers `409 E_ACCOUNT_UNVERIFIED`. Remove and role change go through the same
  locked code as the admin endpoints. The `E_EMAIL_IS_SHOPPER` refusal is deleted in P1-data.
- New platform routes in `start/routes/platform.ts`: `GET /platform/tenants/:id/members`,
  `POST …/members` (invite or attach), `PATCH …/members/:userId {role}`, `DELETE …/members/:userId`,
  `GET /platform/accounts?q=`, `GET /platform/accounts/:id` (memberships, cap used/max),
  `PATCH /platform/accounts/:id {max_shops, deactivated}`, `POST /platform/accounts/:id/reset-credentials`.
  The old `/owners` routes are deleted in P5-edges, when the console switches to the Members panel.
- `app/services/platform/usage_rollup_service.ts:62`, `fleet_metrics_service.ts:268`: gauge
  `owners` = count of `role='owner'` (`tenant_transformer.ts:143` reads it), plus a new gauge
  `members` = count of `role <> 'customer' AND deleted_at IS NULL`. No history is copied: the
  existing series hold only spin and staging data.
  `infrastructure/tenant_usage.ts:158-163` (customers = `role='customer'`) needs no change; add a test.
- `app/controllers/admin/customers_controller.ts` + `app/validators/admin/customer_validator.ts:22,33,68,105`:
  **drop `'admin'` from the role enum in P1-data.** It is a hidden staff-creation path that would bypass
  accounts and violate the new CHECKs. Fix the list's role filter (`customer` only;
  `customers_controller.ts:152-160` opts admins back in today).
- **Customer endpoints never touch a staff row (P1-data).** `findOrFail` (`customers_controller.ts:601-616`)
  and `findCustomerOrFail` add `whereNull('user_id').orWhereHas('user', q => q.where('role','customer'))`,
  so update, destroy and batch delete (`:384-441`, `:533-545`), impersonate (`customer_actions_controller.ts:144-190`,
  which mints an `oat_` token for the linked row with no role check), convert-to-account, merge and
  send-password-reset all 404 on a customer linked to a staff row. Combined with the unlink step
  (3.5, migration 5 step 5), a member cannot impersonate or delete an owner through the customers screen. A
  spec covers each action.
- `app/transformers/actor.ts:15-20`: `kind = isMemberRole(role) ? 'user' : 'customer'`.
  `app/services/deleted_admins.ts`: role `'admin'` becomes any member role.
  `app/services/product_io_notifier.ts:160-169`: email via the account.
- `app/controllers/checkout/phone_verification_controller.ts:82`: refuses a non-customer `users` row
  found by phone. Staff rows have no phone after the conversion, so the branch is dead; delete it in
  P1-data.
- `app/controllers/admin/customer_actions_controller.ts:144-190`: the role filter above, plus the
  route gate (`customers.impersonate`, min admin) on impersonate and on convert-to-account /
  create-customer **when a password is supplied** (4.2). Without a password, convert sends a
  set-password link.
- `apps/api/AGENTS.md`: replace the "Owners only" and "Auth" bullets (lines 174-175) and the
  LOCAL-DEV seed row (line 188).
- Docs: `docs/api/reference/openapi/**` for every new or changed endpoint (`ImpersonationGrant.yaml`,
  `PlatformOwnerCredentials.yaml`, `SignupResult.yaml` examples → `https://admin.raayti.com/aurora`),
  then regenerate SDK types. **`/api/v1/staff/*` is documented in `admin.v1.yaml`** (tag `Staff`),
  because `packages/sdk` exposes only the three generated namespaces (`src/generated/{admin,storefront,platform}.d.ts`)
  and the admin app already uses the admin client. A fourth document would be a new SDK client, which
  is an API-surface change.

**Dev seed:** `database/seed_modules/dev/demo_tenants_seeder.ts` keeps the three per-shop owners
(they become three accounts) and adds a shared account, `team@raayti.dev` / `Passw0rd1!`, that is
owner of aurora, admin of mehr and staff of kasra. Seeded accounts get `email_verified_at` and, where
they have a phone, `phone_verified_at`, so invitations and shop creation can be exercised. It upserts
accounts by email (`updateOrCreate`) and memberships by `(tenant_id, account_id)`, so it stays
idempotent.

### 5.2 `apps/admin`

#### 5.2.1 Routing tree

```
src/app/[locale]/
  page.tsx                         resolver (2.1)
  (account)/layout.tsx             minimal account shell (logo, AccountMenu); requireAccount()
  (account)/shops/page.tsx         picker + pending invitations
  (account)/shops/new/page.tsx     create shop
  (account)/account/page.tsx       profile (views/profile moved, account-level queries)
  login/  forgot-password/  reset-password/  invite/   (public)
  invite/[token]/route.ts          token intake → cookie → 303 /invite (2.1)
  not-found.tsx                    generic 404 (malformed slug, unknown account route)
  [shop]/layout.tsx                slug syntax check only (non-digit slug regex); notFound() here falls to [locale]/not-found
  [shop]/not-found.tsx             uniform "no shop / no access" 404 (2.5)
  [shop]/page.tsx                  redirect → dashboard
  [shop]/(authenticated)/layout.tsx  requireMembership → ShopProvider + QueryProvider key={shop}; 503 → shop-unavailable view
  [shop]/(authenticated)/…         every existing page, moved verbatim
src/app/api/admin/[shop]/[...path]/route.ts
src/app/api/transmit/[shop]/[...path]/route.ts
src/app/api/composer/[shop]/launch/route.ts
src/app/api/signup-handoff/route.ts      (root; exchange via /staff/auth/handoff/exchange)
src/app/api/impersonate/route.ts         (root; writes __Host-admin_impersonation)
```

Delete `unknown-shop/` and `(authenticated)/profile/` (moved to `/account`). `[locale]/layout.tsx:56`
keeps forcing dynamic rendering (which the nonce CSP in 5.7 also needs).

#### 5.2.2 Proxy and host handling

- `src/proxy.ts`:
  1. `legacyRedirectTarget(host, pathname, search)` (new, `src/lib/tenant/legacy-redirect.ts`,
     pure and unit-tested). If the host is `<slug>.<ADMIN_ROOT>` or the spin form
     `<slug>.admin.<spin>.raayti.localhost`, answer **308** with `Cache-Control: no-store` and
     `Referrer-Policy: no-referrer`. Targets are in section 6. This check runs **for every path**,
     including `/api/*` and `/__transmit/*`, so the matcher widens to
     `/((?!_next/static|_next/image|favicon.ico).*)` and the old exclusions move into code for the
     canonical host.
  2. Canonical host: `/api/*`, `/__transmit/*`, `/<seg>/__transmit/*` and files → pass through.
  3. Everything else → next-intl middleware (`localePrefix: 'as-needed'` is unchanged). `en` and `fa`
     as the first segment are locales, never shops; they are reserved slugs from P1-data.
  4. `/invite/*` answers carry `Referrer-Policy: no-referrer`; every admin response gets the CSP
     nonce header (5.7).
- `src/lib/tenant/resolve-host.ts` becomes a legacy-host classifier only: subdomain → `{legacy, slug}`;
  the bare root, bare `localhost`, `127.0.0.1` and `[::1]` → **canonical** (perf runs on
  `localhost:<port>`, and today `resolve-host.ts:28-29` classifies them as platform); the custom
  branch (`resolve-host.ts:51-53`) is removed. `current-tenant.ts` is deleted.
  `constants.ts` keeps `TENANT_HEADER`, `ADMIN_ROOT` (= admin host) and `CONSOLE_URL`, and adds
  `ADMIN_RESERVED_SEGMENTS`. A test asserts it equals the account-level directory names under
  `src/app/[locale]`.

#### 5.2.3 Session, BFF, server API

- `src/lib/auth.ts`:
  - `getSession()` returns `{token, accountId, email, displayName}`.
  - `requireAccount(locale)`: session present, else redirect `/login?next=`.
  - `requireMembership(locale, shop)` (cached per request with React `cache`): picks the token (the
    impersonation cookie if its `shop === shop`, else the session), calls
    `GET /api/v1/admin/membership` with `X-Raayti-Tenant: shop`; 404 → `notFound()`, 401 → login.
    In parallel it calls `GET /api/v1/staff/me` for the switcher. These must be **two calls**: listing
    memberships needs `postgres_admin` and must not run inside the tenant transaction. `/staff/me` is
    a cross-tenant query on every shop-page render next to the four existing layout reads, so the API
    caches the switcher payload in Redis for 30 s per account (`staff_me:<accountId>`), invalidated by
    every membership, invitation, shop-create and profile write for that account. Membership and
    capabilities are never cached (2.2). `503 E_TENANT_UNAVAILABLE` → the shop-unavailable view.
  - `requireCapability(membership, cap)`: refused → `notFound()`. Called from pages, not layouts
    (2.5).
- `src/lib/auth-actions.ts`: `loginAction` and `verifyLoginCode` post to `/staff/auth/login` and
  `/staff/auth/otp/*` with **no shop header**, write the session through the helper, and redirect to
  `sanitizeNext(next)`, else `/`. The `role !== 'admin'` checks (`:90`, `:287`) are deleted.
  `logoutAction` calls `/staff/auth/logout` and redirects to `/login`. `stopImpersonationAction`
  calls stop with the impersonation token, clears **only** that cookie and redirects to the console
  URL. New actions: `chooseShopAction(slug)` (verifies membership via `/staff/me`, writes the
  last-shop cookie), `createShopAction`, `acceptInviteAction`, `registerAndAcceptAction`,
  `declineInviteAction`, plus team actions or server repos. **Every action that needs a shop receives
  it as an explicit argument or hidden field and never reads `Host`.** The API re-validates it anyway.
- `src/lib/cookie-names.ts`: add `IMPERSONATION_COOKIE`, `LAST_SHOP_COOKIE` and `INVITE_COOKIE`
  through the `name()` helper. `src/lib/session-cookies.ts` (new) holds the single write helper.
  `logoutAction` also clears the last-shop cookie and tells the client to delete every
  `raayti-admin-query-cache:<accountId>:*` IndexedDB store (a `?signedOut=1` flag on `/login` runs
  `indexedDB.databases()` and deletes the matching names).
- `src/lib/api.ts`: `apiServer(shop?: string)`. With a shop it sends `X-Raayti-Tenant` and uses the
  impersonation-aware token; without one it is account-level. Callers pass `shop` from layout params:
  `lib/shop/server.ts`, `lib/shop/subscription.ts`, `lib/currency/server.ts`,
  `lib/datetime/server.ts`. `forgot-password-action.ts` and `reset-password-action.ts` become
  account-level (no shop).
- `src/app/api/admin/[shop]/[...path]/route.ts`: validates the non-digit slug regex and every path
  segment (2.2), forwards `X-Raayti-Tenant`, checks CSRF on mutations, clears cookies **only on
  401**, and passes 403/404/503 through.
- `src/lib/queries/api-client.ts`: a module-level active shop (`setActiveShop(slug)`, called
  synchronously by `ShopProvider` before children render). `buildUrl` and `adminProxyUrl` produce
  `/api/admin/${shop}/${path}`. **Mutations capture the shop when they are created, not when they
  fire:** `useSettleMutation` (`use-settle-mutation.ts:65,82,140-150`) can flush on unmount, after a
  new `ShopProvider` has already set another shop, which would PATCH the other shop's singleton
  settings. So `apiMutate` and `apiUpload` take a required `shop` option, and every mutation hook
  (including `useSettleMutation`'s `mutate` closure) reads it from `useShop()` at hook time; only
  `apiGet` falls back to the module-level value. In addition every cross-shop link is a full navigation (5.2.5), so no React
  tree ever outlives its shop. Hand-built URLs move onto `adminProxyUrl`:
  `lib/exports/api.ts:44,189`, `lib/imports/api.ts:50,231,235`, `lib/order-exports/api.ts:35`,
  `views/coupons/list/coupons-list.tsx:598`, `views/analytics/components/export-csv.ts:14`.
  `step-done.tsx:44` copies a link that includes the shop.

#### 5.2.4 Navigation (the lever that keeps ~300 call sites unchanged)

`src/lib/i18n/navigation.ts` wraps `createNavigation(routing)`:
- **Client:** `Link`, `useRouter().push/replace/prefetch` prefix `/${shop}` from `ShopContext`
  (`useShop()`). `usePathname()` **strips** the shop segment, so `activeNavId`, `SettingsNav`,
  `SubTabs`, analytics-shell and command matchers keep matching shop-less hrefs. `AccountLink` /
  `useAccountRouter()` skip the prefix (login, `/shops`, `/account`). `crossShopHref(slug, href)`
  serves the switcher. The wrapper **never double-prefixes**: an href that already starts with
  `/${shop}/` (or `/<locale>/${shop}/`) is passed through, and a dev-only warning names the call site.
  `views/media/media-view.tsx:191-192` passes the raw `window.location.pathname` (already
  `/<shop>/…`, plus `/en`) to `router.replace`; it switches to the wrapper's stripped `usePathname()`.
- **Server:** `redirect({ href, locale, shop })` and `getPathname({ href, locale, shop })` require
  `shop` for shop-scoped hrefs, enforced by an overload type. That covers the redirect pages
  `settings/page.tsx:9`, `shipping/page.tsx:6`, `tax/page.tsx:6`, `banners/page.tsx:17`,
  `branding/page.tsx:18` and `media/[id]/page.tsx:19`.
- `src/lib/routes.ts` stays **shop-relative**. Add `accountRoutes` (login, shops, shopsNew, account,
  invite) and `routes.settings.team`. The module-level constants in `nav-config.ts`,
  `settings-tabs.ts` and the command palette keep working through the wrapper.
- `src/lib/routes.test.ts:27-48`: teach the scanner that `[shop]` is transparent for the shop table,
  and map `(account)` and the public account dirs to `accountRoutes`.
- `LocaleSwitch.tsx`, `AccountMenu.tsx` and `commands.tsx:100,187` build the other-locale URL with
  the shop-aware `getPathname`, so the shop segment is kept.

#### 5.2.5 Shell, switcher, caches

- `[shop]/(authenticated)/layout.tsx` takes over everything today's `(authenticated)/layout.tsx` (138
  lines) does, plus `requireMembership` (2.5). Its four reads get `shop`. It renders
  `<ShopProvider value={{ shop, membership, capabilities, memberships, account, impersonation }}>`
  and `<QueryProvider key={shop} storeName={\`raayti-admin-query-cache:${accountId}:${shop}\`}>`.
- **Per-person UI state is re-keyed** from the membership id to the account. Today
  `(authenticated)/layout.tsx:53,62-63` passes `session.userId` to `parseNavCookie`,
  `CommandMenuProvider` and `NavCollapseProvider`, and `nav-state.ts:13-14` /
  `nav-collapse-provider.tsx:31,80` key storage on it. The new session has no `userId`: nav collapse
  keys on `accountId`, command memory on `${accountId}:${shop}`.
- **Switching is a full navigation:** `chooseShopAction` runs, then
  `window.location.assign(crossShopHref(next, carryPath))`. `carryPath` keeps id-free list routes
  (`/orders`, `/products`), and detail pages fall back to `/dashboard`. A full navigation drops the
  React Query, router-cache and transmit state in one step. **Every** cross-shop link (switcher,
  picker, a notification about another shop) is rendered as a plain `<a>` with a full navigation,
  never a soft `Link`, so no mutation closure or settle timer survives into the other shop.
  `QueryProvider key={shop}` stays as a second guard.
- `components/ShopSwitcher.tsx` (new) replaces `SidebarBrand` in `Sidebar.tsx:61-73, 304-322` and
  `MobileNav.tsx:38`. It is built on panel-kit `DropdownMenu` + `Tooltip` (Base UI `render` prop,
  never `asChild`). Contents: the current shop name and logo; the account email as heading;
  memberships with a role badge and a check on the current one; a pending-invitations badge linking
  to `/shops`; "All shops" → `/shops`; "Create shop", **disabled with a reason** at the cap. While
  impersonating, the switcher is replaced by the shop name only.
- **Storage keys** gain a shop namespace: `views/orders/list/use-tracked-order-export.ts:17`,
  `lib/queries/links.ts:171`, `lib/products/product-picker.ts:215`,
  `components/media-picker/scope-memory.ts:4`, `views/analytics/lib/use-analytics-params.ts:41`, and
  command memory (`components/command/memory.ts:13-14`, key `${accountId}:${shop}`). Nav collapse
  (`nav-state.ts`) stays per account, keyed on `accountId`.
- `lib/transmit.ts` → `getTransmit(shop)` (2.4).
- `QueryProvider.tsx:64-71`: the 401 redirect goes to `/login?next=<current>`. **Stale role UI:**
  `staleTimes: { dynamic: 300 }` (`next.config.ts:104`) reuses the shell's server render, including
  the capabilities in `ShopContext`, for 5 minutes on soft navigation. So `QueryProvider` also reacts
  to `404 E_TENANT_NOT_FOUND` and `403 E_ROLE_REQUIRED` from the BFF with one full reload of the
  current URL (the server render then shows the 404 page or the narrowed shell). A `sessionStorage`
  marker allows at most one such reload per 60 s, so a screen that legitimately probes a refused
  endpoint cannot loop. `QueryProvider.tsx:49-50` `storeName()` takes the account and shop instead of
  `window.location.host`.

#### 5.2.6 New screens

- **Team** (`[shop]/(authenticated)/(store-config)/settings/team`, a `settings-tabs.ts` entry,
  capability `team.manage`):
  - Members table: avatar, name, email, role, last seen (membership `last_login_at`).
  - Invitations table: email, role, expiry, resend, revoke.
  - Invite dialog: email and role. The role options come from capabilities; owner appears for owners
    only.
  - Role select (admin ↔ staff) uses `useSettleMutation`, per AGENTS.md. Grant or revoke owner,
    remove and transfer go through an explicit confirm dialog: they are decisions.
  - Row actions follow the stridge rule: an act the role forbids is **absent**; an act an invariant
    blocks (last owner, own role) is **disabled inside a Tooltip** with the reason.
  - Owners see a "Danger zone" card here or under settings general: close shop (type the slug and
    re-enter the password or a code texted to the verified phone, which fetches a `reauth_token`),
    and transfer ownership (same re-entry).
    The card is hidden while impersonating.
- **Accept invite** (`invite/page.tsx`): the server reads the token from the invite cookie (2.1) and
  computes the arrival before first paint from `lookup` + the session. `arrivalFor(lookup, session)`
  is a pure function in `src/lib/invitations/arrival.ts`, a direct copy of stridge `team-arrival.ts`.
  No URL ever carries the token or the invited email. States:
  - `notFound` (also when the cookie is missing or expired)
  - `expired`
  - `accepted`
  - `signedOut(accountExists)`: login with `next=/invite` (the login page pre-fills the invited email
    server-side from the cookie's lookup), or the register form (password + name; email fixed).
  - `mismatch(signedInAs)`: a warning callout, the join button withheld, a primary "switch account"
    action (logout, keeping the invite cookie → `/login?next=/invite`) and a secondary "go to my
    shops".
  - `attachEmail`: a phone-only account with no email, offered "join and add this email to your
    account".
  - `ready`
  Success writes the last-shop cookie and goes to `/<slug>/dashboard`. Persian copy keeps
  "email"/"ایمیل" natural, per the fa-copy rule.
- **Shops picker** (`/shops`): membership cards (name, logo, role, status; suspended and closed
  shops are shown with a status badge and are not links), pending invitations and create-shop.
  Invitations are listed only for a verified email; then "accept" uses accept-by-id. Without a
  verified email the picker shows a "verify your email" prompt and offers only "use the link in your
  email".
- **Create shop** (`/shops/new`): name plus slug, with suggestions from the existing signup slug check
  if one is exposed, otherwise only the server-side policy error. Shows the cap meter (`used / max`)
  and, when at the cap, a disabled form with the reason and "contact support". Without a verified
  phone the form is replaced by "verify your phone" (the phone-change flow).
- **Account** (`/account`): the old profile view, now on `/staff/me`. Password, email and phone
  changes say they apply to every shop. Email and phone changes are two-step (current password, then
  a code sent to the new address).

#### 5.2.7 Role gates in the UI

`useCan(cap)` and `useRefusal(cap)` read `ShopContext.capabilities`, resolved server-side, so nothing
flashes. `nav-config.ts` items get `capability`, and the sidebar, mobile nav, command palette and
settings tabs filter on it. Server pages for gated sections call `requireCapability`. Inside visible
screens, refused actions render disabled with `t('roles.requires', { role })`.

#### 5.2.8 Other admin files

- `next.config.ts`: the root-level static redirects (`next.config.ts:62-91`: `/reports/:path*`,
  `/settings`, `/shipping`, `/tax`, `/branding`, `/banners`, `/settings/branding`) are **removed**,
  not kept next to the new ones: on the single host they would hijack shops whose slug is `reports`,
  `settings`, `shipping`, `tax`, `branding` or `banners`. They come back only in shop-prefixed form,
  `/:locale(en|fa)/:shop/<from>` and `/:shop/<from>`, with `:shop` constrained to the non-digit slug
  regex minus the reserved segments. The transmit rewrite moves (2.4). `allowedDevOrigins` adds the
  bare admin host and keeps `*.admin.*` so legacy redirects work in dev.
- **Bare shop route names typed out of habit** (`/orders`, `/products` on the canonical host): when
  `requireMembership` misses and the segment is one of the shop's top-level route names (from
  `routes.ts`), the layout redirects to `/<last-shop>/<segment>/…` if the last-shop cookie names a shop
  the account belongs to; otherwise the normal 404. It reveals nothing a non-member could not learn.
- `components/composer/customize-shop.tsx:43` **and** `components/composer/launch-composer.ts:39`
  (which hard-codes `form.action = "/api/composer/launch"`): the form action becomes
  `/api/composer/${shop}/launch`.
- `src/lib/signup-handoff.ts` + `api/signup-handoff/route.ts`: exchange through the staff endpoint,
  write the session, then redirect to `/<slug>/dashboard?welcome=1`. The failure fallback is
  `/login?from=signup&next=/<slug>`. **Login CSRF guard:** on one host the session is global, so a
  planted `?code=` link would replace the victim's whole session. If the browser already holds a
  session for a **different** account, the route does not exchange the code; it renders a confirm
  interstitial ("You are signed in as A. Continue as the new shop's owner?") whose POST form (CSRF
  checked) performs the exchange. Signed-out browsers exchange directly, and the welcome banner keeps
  naming the shop and the masked owner phone (`WELCOME_COOKIE`), as today.
- `api/impersonate/route.ts`: exchange through `/staff/me` with the token (pinned shop,
  impersonated flag), write the impersonation cookie, redirect to `/<shop>/dashboard`. The
  `role !== 'admin'` check (`route.ts:44`) and the `/auth/me` call are deleted.
- `apps/admin/AGENTS.md`: rewrite "Owners only", "Auth is a real bearer token", the proxy notes and
  the links rule (shop-relative routes plus the navigation wrapper, `accountRoutes`).
- Unit tests to update: `resolve-host.test.ts`, `signup-handoff.test.ts`, `topbar.test.tsx`,
  `sidebar.test.tsx`, `composer-entry.test.tsx`, `routes.test.ts`.

### 5.3 `apps/platform` (console)

- `src/lib/queries/tenants.ts:177-202`: `openImpersonationTab` uses `grant.impersonate_url` (2.3).
  `new URL("/api/impersonate", admin_url)` would also still work, because the route is root-level,
  but use the explicit field.
- Owners panel → **Members**: list with role, invite (email + role), attach an existing account,
  change role, remove (last-owner 409 surfaced). Every member links to an **Account drawer**:
  memberships across shops, shop cap `used / max` with an editable override, reset credentials
  (copy: "signs this person out of all their shops"), deactivate, and the verified state of email and
  phone. Attach-by-email offers only accounts with a verified email; otherwise the operator invites.
- `components/OwnerHandoffCard.tsx` and `messages/{fa,en}.json:528,541`: no code change; `admin_url`
  becomes the path form. For console-created shops with a **new** account, the temporary password
  remains. For an **existing** account, the card shows "added to the existing account" without a
  password.

### 5.4 `apps/marketing`

- `src/lib/site.ts:29-34`: the default template becomes `https://admin.${host}/{slug}`. Add
  `adminOriginFor()` = the origin of the template with `{slug}` substituted.
- `src/lib/signup/flow.ts`: `isHandoffUrl` requires `url.origin === adminOrigin`, `pathname === '/api/signup-handoff'`
  and exactly one `code` key. The structure is the same as today; only the origin's source changes.
  The handoff is root-level and the code binds the shop, so origin + exact path is correct and no
  other shop's path can sneak in. `readShop` / `shopLinkFrom` build `/<slug>` links. The ready view
  uses `${adminOrigin}/login?from=signup&next=/<slug>`.
- `src/app/[locale]/signup/actions.ts`, `page.tsx`, `components/signup/signup-flow.tsx`: the
  existing-shops step shows one primary "sign in to your account" (`${adminOrigin}/`) plus per-shop
  links.
- Tests: `.env.example`, `playwright.signup.config.ts`, `tests/signup/api-stub.mjs`, `signup.spec.ts`,
  `live.spec.ts`, `flow.test.ts`, `actions.test.ts`. Hostname assertions become pathname assertions,
  and a case rejecting a foreign origin with a valid path replaces the "another shop host" case
  (`flow.test.ts:152`).
- `apps/marketing/AGENTS.md:158`: reword the open-redirect rule as "admin origin + exact handoff
  path".

### 5.5 `packages/sdk`

No structural change: `X-Raayti-Tenant` still travels in `headers`. Regenerate
`src/generated/*.d.ts` after the OpenAPI updates (staff, team, membership, invitations, shops,
platform members and accounts). The `/api/v1/staff/*` paths live in `admin.v1.yaml` (5.1), so they
appear in the existing `admin` namespace and no new client is added. Add one line to `packages/sdk/AGENTS.md` saying the admin passes the
shop as `X-Raayti-Tenant`. A typed `tenant` option is not added: that would change the SDK's API
surface, which is out of scope.

### 5.6 `packages/spin`

- `src/core/env-render.ts`:
  - `adminUrlTemplate()` → `https://admin.<spin>.raayti.localhost:<https>/{slug}`, with the fallback
    `http://localhost:<adminPort>/{slug}`.
  - Write `ADMIN_ORIGIN` for the API.
  - Admin env: `NEXT_PUBLIC_ADMIN_ROOT=admin.<spin>.raayti.localhost`. The redirect classifier needs
    the spin form, so the spin root is passed as well.
  - Drop the per-tenant admin entries from `nextDevAllowedOrigins`; keep the wildcard.
  - Caddy: an exact `admin.<spin>` block. **Keep** the `*.admin.<spin>` on-demand block proxied to
    the admin app, which issues the 308 (parity with prod).
- `src/core/catalog.ts:100-106`: keep `tenantWildcard` (legacy redirect parity). Export
  `TEAM_LOGIN = { email: 'team@raayti.dev', password: 'Passw0rd1!' }`.
- `src/core/snapshot.ts:110-122`: `adminUrl = https://admin.<slug>.raayti.localhost:<p>/<tenant>/`.
  `src/core/probes.ts:74-90`: the admin probe uses host `admin.<slug>…` and path `/<tenant>/login`,
  or any 200/30x. Optionally add a legacy 308 probe.
- `src/core/handoff.ts:17-35`: print the resolver URL, `/<tenant>` per shop, and the shared team
  login.
- Tests: `test/env-render.test.ts`, `test/snapshot.test.ts`. Docs: `README.md:176-184`, `AGENTS.md:19`.

### 5.7 Infra (`deploy/`, CI, perf, docs)

- `deploy/caddy/Caddyfile`:
  - **New exact site** `admin.{$RAAYTI_DOMAIN}` carrying today's `*.admin` block (baseline,
    no-framing, block-internal, 25 MB body, `reverse_proxy admin:3001` with X-Real-IP) and non-wild
    `tls-{$CADDY_TLS_MODE}`. The SSE matcher becomes
    `@sse path_regexp ^/(?:[a-z0-9-]+/)?(?:__transmit|api/transmit)/`. **Log redaction**
    (`Caddyfile:159-162` logs the full URI as JSON): a `format filter` wrapping the JSON encoder
    that (a) replaces `request.uri` with its path for `/invite/*` (the token is a path segment) and
    (b) deletes the `token`, `code` and `next` query values (`query` filter action `delete`) on every
    admin request, which covers `/reset-password?token=`, `/api/impersonate?token=`,
    `/api/signup-handoff?code=` and any `next` that carries a path. The same filter goes on the
    legacy `*.admin` block, which still receives those URLs and 308s them. The Referer request
    header is deleted from admin logs too.
  - **CSP on the single origin (P4-admin).** Today the admin's only CSP is `frame-ancestors 'self'`
    (`Caddyfile:165-170`). With every shop on one origin, a stored XSS planted by a member of shop A
    runs with the viewer's session on every shop they belong to, through the same-origin BFF. So the
    new admin ships a strict policy set by the admin app's `proxy.ts` (not Caddy, because it needs a per-request
    nonce): `script-src 'self' 'nonce-<n>' 'strict-dynamic'; object-src 'none'; base-uri 'none';
    frame-ancestors 'self'; form-action 'self'`, with `style-src` matching what Tailwind and Base UI
    need. Next reads the nonce from the request header and stamps its own scripts; the root layout is
    already dynamic. The same phase audits the remaining raw-HTML sink
    (`components/ui/code-block/index.tsx:45-47`, shiki output: inputs must be developer-controlled
    snippets only) and confirms no upload or media object is ever served from the admin origin
    (media stays on the media host).
  - **Keep** `*.admin.{$RAAYTI_DOMAIN}` proxied to `admin:3001` with `tls-wild`. The admin app issues
    the 308 (decision: one implementation that also runs in spin and perf).
  - Keep `@admin_host` in the on-demand ask mapping (http mode): the legacy redirects stay (6.1).
  - `admin` stays in `@platform_label` and `RESERVED_SLUGS`. The new reserved labels are added to both
    in P1-data.
  - Update the header comments at lines 5, 12, 23 and 30.
- `deploy/compose.yaml:57,62-64`: `ALLOWED_ORIGINS` adds `https://admin.${RAAYTI_DOMAIN}`. A wildcard
  does not match the bare host (`lib/cors_origins.ts:5-8`). `ADMIN_DOMAIN_SUFFIX` is unchanged. Add
  `ACCOUNT_MAX_SHOPS`, `ACCOUNT_SHOP_COOLDOWN_DAYS` and `INVITATION_TTL_HOURS` to the api env;
  `SIGNUP_MAX_SHOPS_PER_PHONE` is already gone (P1-data).
- `deploy/.env.production.example:27-34,67-70`: host list and CORS comments.
- `.github/workflows/images.yml:106-110` and `deploy/rehearsal/rehearsal.sh:117`:
  `NEXT_PUBLIC_ADMIN_ROOT=admin.$DOMAIN` keeps its name and value (it is the admin host); update the
  comments only.
- `deploy/bootstrap.sh`: `dns_records()` (1335-1345) adds an explicit `admin.$DOMAIN A`. Under RFC
  4592 the `*.$DOMAIN` wildcard does **not** answer `admin.$DOMAIN`, because `*.admin.$DOMAIN` makes
  it an empty non-terminal. Keep `*.admin.$DOMAIN`. The health gate checks `admin.$DOMAIN/$slug/` and
  a legacy 308. The credentials file and summary print the path URL, and the DNS check resolves
  `admin.$DOMAIN`. `deploy/lib/diagnose.sh:79` changes the same way.
- `deploy/rehearsal/smoke.sh`: new probes for `admin.$DOMAIN/` (200/30x), `admin.$DOMAIN/$SLUG/`
  (200/30x), `$SLUG.admin.$DOMAIN/orders?x=1` → 308 with `Location: https://admin.$DOMAIN/$SLUG/orders?x=1`,
  and `/api/signup-handoff?code=x` on the legacy host → 308 to the root path. The reserved-label 404
  loop skips `admin` when `SHOP_DOMAIN == DOMAIN`. Keep the TLS gate checks.
- `deploy/rehearsal/edge-layouts.sh:124-155`: in `single()` add `expect admin.$d app=admin`, remove
  `admin` from the 404 loop, and keep `aurora.admin.$d app=admin` (the app redirects). In `split()`
  add `admin.$d app=admin`; `admin.$s` stays 404.
- `deploy/RUNBOOK.md`: architecture table, DNS (`admin.raayti.com A`, `admin.staging.raayti.com A`),
  TLS notes (dns/files: `*.<d>` covers `admin.<d>`; http: an exact start-up cert), smoke steps, and
  the cutover steps: add the DNS A records first, take a database snapshot, deploy the single release
  (migrations included), run the smoke. Rollback is restoring that snapshot with the previous images,
  because the conversion strips staff credentials and has no down migration (3). Everyone signs in
  once; old host cookies are left behind.
- `scripts/perf/{lib,stack,runtime-panel,routes}.mjs` + `README.md`: admin host `localhost:<port>`,
  every route prefixed `/${SHOP}`, the new template, BFF prefix `/api/admin/${SHOP}/`.
- `AGENTS.md:5` and `README.md:3`: "each shop's admin at `admin.raayti.com/<slug>`". Run
  `pnpm lint:brand` afterwards.

---

## 6. Redirects and back-compat

### 6.1 Legacy host → path (308, admin app `proxy.ts`)

`legacyRedirectTarget({ slug, locale?, rest, search })`, where `ADMIN = https://admin.<root>`:

| Legacy request | Target |
| --- | --- |
| `/<locale?>/login`, `/forgot-password` | `ADMIN/<locale?>/login?next=/<slug>` (same idea for forgot-password; no `next`) |
| `/<locale?>/reset-password?…` | `ADMIN/<locale?>/reset-password?…` (query kept) |
| `/api/signup-handoff?code=…` | `ADMIN/api/signup-handoff?code=…` |
| `/api/impersonate?token=…` | `ADMIN/api/impersonate?token=…` |
| `/api/*` (other), `/__transmit/*` | `404` JSON `{code:'E_MOVED'}`. These come from stale tabs; their cookies are host-bound, so they would fail anyway. |
| `/<locale?>/unknown-shop` | `ADMIN/` |
| `/<locale?>/profile` | `ADMIN/<locale?>/account` |
| anything else `/<locale?>/<rest>` | `ADMIN/<locale?>/<slug>/<rest>` + original query |

- **308, not 301,** so POSTs keep their method and body.
- `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, because tokens ride in the query.
- **Building `Location` safely.** The slug from `Host` must match the non-digit slug regex, or the
  answer is 404. `Location` is built by string concatenation from the **configured** admin root
  (`NEXT_PUBLIC_ADMIN_ROOT`, or the spin root passed in), never from `Host` and never with
  `new URL(rest, base)` (a `rest` of `//evil.com` would escape the origin). `rest` is normalized to
  start with exactly one `/`. The unit test includes `//evil.com`, `/\evil.com` and a percent-encoded
  variant.
- The redirect is **unconditional**: no slug existence check, so it is not an oracle.
- Spin legacy hosts (`<shop>.admin.<spin>.raayti.localhost`) use the same function, with the spin
  root passed in.
- **Retention:** the `*.admin` DNS records, the wildcard certs and the redirect **stay** (owner
  decision). No removal is planned; dropping them would be a separate, later decision.

### 6.2 Tokens, cookies and links from before the cutover

Nothing is live, so there are no users to carry over. What exists on spins and staging is handled by
the conversion and the redirect, with no compatibility path in code:

- **Cookies** are host-only on `<slug>.admin.<d>`, so they never reach `admin.<d>`. Everyone signs in
  once on the new host.
- **Staff `oat_` tokens** and **staff-keyed reset tokens** are deleted by the conversion (3.10).
  The staff guard accepts only `act_` tokens, so nothing else could use them anyway.
- **Composer editor sessions** survive (`composer_sessions.user_id` is the membership), and
  re-checking the membership role on use keeps them correct.
- **Links in emails and SMS** that point at `<slug>.admin…/orders/:id` (order notifications, trial
  and billing SMS) 308 to `/<slug>/orders/:id`; signed out, the resolver sends them through
  `/login?next=/<slug>/orders/:id`. An old `…/reset-password?token=` link 308s to the new reset page,
  which answers "link expired" because the token was deleted.
- **Console impersonation and the marketing signup handoff** are minted on demand and short-lived, so
  every grant and handoff after the deploy already carries the new URLs. API, admin, console and
  marketing deploy in the same release.

---

## 7. Implementation phases

Nothing is live, so this is **one clean cutover**. The five phases are steps on the
`spin/multi-workspace` branch, not separate releases. Each phase ends green for what it touches
(`pnpm lint`, typecheck, Japa, vitest) and is committed, but the branch merges to `main` and deploys
**once**, after P5-edges. There is no expand/contract split, no feature flag held for a later
release, no legacy-login fallback, no soak and no cleanup phase.

The per-host admin is **not** kept working between phases: from P1-data on, staff rows carry no
credentials, so the old admin login stops working on the branch until P4-admin ships the new one.
That is accepted because nobody depends on it.

### P1-data — Data model

**Files**
- Migrations 1–10 (section 3) and `database/sql/account_conversion.ts` (3.10). Models `Account`,
  `AccountAccessToken`, `AccountOtpCode`, `Invitation`; regenerate `database/schema.ts`.
- `reserved_slugs.ts` + the Caddyfile `@platform_label` mirror (locale codes, `invite`, `logout`,
  `forgot-password`, `reset-password`); the slug policy refuses all-digit slugs. Run
  `reserved_slug_audit` on spin and staging data and rename any hit.
- `app/authz/roles.ts` and the new role vocabulary everywhere. Every `role = 'admin'` /
  `role === 'admin'` / `is_shop_owner` / `isShopOwner` read becomes `isMemberRole` / `atLeast` /
  `role <> 'customer'` as appropriate: `abilities/main.ts`, `start/transmit.ts:59`,
  `composer_session_middleware.ts`, `composer/sessions_controller.ts`, `actor.ts`,
  `deleted_admins.ts`, `usage_rollup_service.ts`, `fleet_metrics_service.ts` (the `owners` and new
  `members` gauges, 5.1), `admin_notifier.ts`, `signup_service.ts`, `signup_verification_service.ts`,
  `shop_owners_service.ts`. `shop_owner.ts` is deleted. `admin_middleware.ts` accepts `owner` and
  `admin` until P2-auth deletes it. Writes use `'owner'` for owners.
- **Credentials leave staff rows**, so the shopper auth controllers become shopper-only now:
  `login_controller.ts`, `otp_controller.ts`, `logout_controller.ts`,
  `password_forgot_controller.ts`, `password_reset_controller.ts` and `account/me_controller.ts`
  lose their admin branches (`recordAdminLogin`, `audience:'admin'`, `findOwnerByPhone`,
  `E_STAFF_ACCOUNT`, the admin Composer revoke, `is_shop_owner`), and their staff specs are deleted.
  The staff branch of `checkout/phone_verification_controller.ts:82` and the `E_EMAIL_IS_SHOPPER` /
  `E_STAFF_ACCOUNT` refusals are deleted: a shopper and a staff member may now share an email or a
  phone in one shop.
- `app/services/accounts/account_service.ts` (`resolveForSignup`, `resolveForOperator`,
  `setPassword`, `deactivate`), `account_directory.ts` (3.11), `members/shop_members.ts` with every
  "lowest-id admin" site switched to `primaryOwner` and reading contacts from the account
  (impersonation default, owner credentials, subscription, subscription backfill, trial SMS, order
  notifications), and `members/actor_directory.ts` with every actor-label reader (3.5).
  `product_io_notifier.ts` reads the email from the account.
- Provisioning per 5.1: `tenant_provisioning_service.ts` inserts the owner membership with
  `account_id` and no contacts or hash, and stamps `created_by_account_id`. Signup resolves the account
  by verified phone (an existing account with that verified phone gets the new shop attached), counts
  shops per account with the 30-day cooldown (3.9), and reads existing shops and `replay` through
  memberships. `SIGNUP_MAX_SHOPS_PER_PHONE` is removed (config, console service, env docs, compose);
  `ACCOUNT_MAX_SHOPS` and `ACCOUNT_SHOP_COOLDOWN_DAYS` are added. The console's add-owner attaches an
  account with a verified email (`409 E_ACCOUNT_UNVERIFIED` otherwise) or creates one, and its
  credential reset goes through `AccountService.setPassword`.
- **Customers never touch staff rows:** drop `'admin'` from the customer role enum (validator,
  controller, list filter) and add the `role = 'customer'` filter to every customer read, write,
  impersonate, merge, convert and reset path (5.1). The unlink is in migration 5.
- `rls_isolation.spec.ts` `GLOBAL_TABLES` and the grant assertions (3.1, 3.11).
- Test infrastructure: `database/factories/account_factory.ts`; `UserFactory`'s `admin` state is
  replaced by `member(role)`, which creates an account plus a linked membership;
  `tests/helpers/members.ts` exports `createMember(tenant, { role, email?, phone?, password? })`.
  **Spec sweep:** the ~53 files that call `User.create({ role: 'admin', … })` (for example
  `tests/functional/admin/customer_actions.spec.ts:8-14`, `admin/settings_general.spec.ts:13`,
  `tests/helpers/composer.ts:81`) switch to `createMember(tenant, { role: 'owner', … })`, because the
  new CHECKs refuse a staff row without an account. A grep spec fails on any `role: 'admin'` literal in
  `tests/` outside `createMember`.
- Dev seed (5.1): accounts for the three per-shop owners plus `team@raayti.dev`.
- `apps/api/AGENTS.md`: the "Owners only" bullet and the LOCAL-DEV seed row.

**Tests (Japa)**
- `tests/functional/foundation/account_conversion.spec.ts`: staff rows sharing an email across shops
  collapse into one account; email-less rows group by phone; a phone carried by two accounts goes to
  neither; two rows of one tenant landing on one account abort the migration with an error naming
  them; the most recently used hash survives; soft-deleted rows link; the lowest-id live admin row per
  shop becomes `owner` and the rest `admin`; `created_by_account_id` is set for signup shops only;
  `phone_verified_at` comes only from signup records and `email_verified_at` is NULL; every staff row
  ends with an `account_id` and NULL `email`, `phone` and `password_hash`; staff `oat_` tokens and
  user-keyed staff reset tokens are gone.
- `tests/functional/foundation/users_membership_constraints.spec.ts`: a staff row without
  `account_id`, or with an email, phone or hash, is refused; a customer without `password_hash` is
  refused; `(tenant, account)` is unique; the role CHECK; display-name sync crosses tenants under a
  `raayti_app` connection (SECURITY DEFINER, not only as superuser); `raayti_app` cannot select
  `accounts.password_hash`; the `deleted_admins` trigger captures the account's email and name on hard
  delete; a shopper and a staff member share an email and a phone in one shop.
- `tests/functional/accounts/credentials.spec.ts`: `setPassword` stores a hash that verifies (never
  hashed twice through the model), deletes every `act_` token except `keepTokenId` and revokes
  Composer sessions across memberships; `deactivate` does the same.
- Provisioning specs: a new account is created; signup with a phone already verified on an account
  attaches the shop without touching its password or email; signup with an existing account's email
  but a new phone creates a new account without that email; an account holding the phone unverified
  loses the phone and does not get the shop; console provisioning with an unverified-email match →
  409.
- Signup specs: the per-account cap, including a shop closed 10 days ago (counts) and 40 days ago
  (does not); `existing_shops` comes from memberships.
- Customer specs: every customer action on a customer linked to a staff row → 404; the customers API
  refuses `role: 'admin'` (422); the list never shows staff.
- Shopper auth specs: a staff email or phone no longer signs in through `/api/v1/auth/*`.
- `tests/unit/platform/reserved_slugs.spec.ts`: new labels mirrored, every shared locale code
  reserved, all-digit slugs refused.

**Acceptance**
- On the spin: `node ace migration:run` on the existing database, then the dev seed, gives about 22
  accounts; `SELECT count(*) FROM users WHERE role <> 'customer' AND (account_id IS NULL OR
  password_hash IS NOT NULL OR email IS NOT NULL OR phone IS NOT NULL)` = 0. A fresh database
  migrates and seeds too.
- `pnpm lint` passes, including `lint:brand`.

### P2-auth — Auth and roles

**Files**
- `app/auth/staff_guard.ts` + `config/auth.ts`, `account_auth_middleware.ts`, `member_middleware.ts`
  (`min` and `impersonation`, 2.3), `start/kernel.ts`, `app/services/tenant_not_found.ts` (the tenant
  middleware switches to it), the `/api/v1/staff/` skip list.
- `start/routes/staff.ts` for auth and profile: login, OTP request/verify, logout, password
  forgot/reset, handoff exchange, impersonation stop, `GET /me` (with its Redis cache), `PATCH /me`,
  the two-step email and phone changes, password, avatar. The account OTP service.
  `staff_reset_mail.ts`.
- `app/authz/capabilities.ts` and `GET /api/v1/admin/membership`. **The matrix is enforced here:**
  every admin route group mounts `auth({ guards: ['staff'] })` + `member({ min })` per 4.2, with
  `impersonation: 'refuse'` where 2.3 says so (the team and close routes get it when they land in
  P3-team). The subscription invoice-field filter, the payment gateway transformer without
  `settings`, and the `customers.impersonate` gate on impersonate and password-setting
  create/convert ship with it. `abilities/main.ts` loses its unused abilities.
- Deleted: `admin_middleware.ts`, `start/routes/admin_profile.ts` and the legacy profile controller,
  the legacy `POST /api/v1/auth/handoff/exchange` route with `signup_handoff_controller.ts`, and the
  legacy impersonation stop route.
- `ctx.auth.authenticate()` → `getUserOrFail()` at the nine sites, plus the grep spec (2.3);
  `recordAudit` stamps `impersonated_by`.
- `start/transmit.ts` guard and channel authorizers (2.4). Limiters `staffLoginIp`,
  `staffLoginEmail`, `staffOtp`, `contactChange`. Activity bookkeeping in the guard (3.13).
- Composer: `composer_session_middleware.ts` and `composer/sessions_controller.ts` check the
  membership role (owner or admin) and account liveness. The origin check waits for P4-admin.
- Impersonation: `impersonation_controller.ts` mints the pinned `act_` token and returns
  `impersonate_url`. `adminOrigin()` is added to `admin_url.ts` here; the other link callers flip in
  P4-admin.
- Japa sweep: admin specs move from `.withGuard('api')` to `.withGuard('staff')`, mechanically.
- OpenAPI: the `Staff` tag and the membership endpoint in `admin.v1.yaml`, `ImpersonationGrant.yaml`;
  regenerate SDK types. `apps/api/AGENTS.md` "Auth" bullet; the `packages/sdk/AGENTS.md` line (5.5).

**Tests**
- `tests/functional/staff_auth/login.spec.ts`: a global login with no tenant header; an account in 3
  shops gets 3 memberships; wrong password and unknown account give identical 401s; a deactivated
  account cannot log in; limiters.
- `staff_auth/otp.spec.ts`: global phone OTP; the code is single-use; attempts are capped; a verify
  sets `phone_verified_at`; request answers are uniform.
- `staff_auth/profile.spec.ts`: an email change needs the current password and a code sent to the
  new address, and the account email changes only on confirm; same for phone; an impersonation token
  is refused on every profile route.
- `staff_auth/guard.spec.ts`: the same `act_` token works on shop A and shop B. **A non-member shop,
  an unknown slug, a removed member and a foreign impersonation pin answer byte-identical 404s.** A
  deactivated account → 401. A shopper `oat_` token → 401 on admin routes. An impersonation-marked
  token without a tenant pin → 401; on `/staff/shops` and `/staff/invitations` → 403.
  `/api/v1/staff/../admin/orders` and its encoded form never reach an admin route. Run once as
  `raayti_app` (non-superuser) to prove the explicit tenant filter, not RLS, does the work.
- `tests/functional/authz/route_roles.spec.ts`: every `/api/v1/admin/*` route declares `member` and
  only the `staff` guard; a table of representative routes × roles gives the expected 200/403 (staff →
  settings PATCH 403; `GET /admin/settings/datetime`, `/settings/general`, `/settings/branding`,
  `/shipping-carriers`, tax classes → 200; `GET /admin/subscription` 200 with no invoice fields; the
  gateway index without `settings`; customer create with a password 403; admin → subscription without
  invoice fields; owner → all, with invoice fields).
- `staff_auth/audit_actor.spec.ts`: an audit row written under an `act_` token has the membership as
  actor (not NULL); under impersonation it records `impersonated_by`.
- `staff_auth/password_reset.spec.ts`: a reset revokes every `act_` token and every Composer session
  across memberships; forgot is uniform.
- `staff_auth/handoff.spec.ts`: an `sgh_` code exchanges to an account token; the 404/410 split;
  prefetch 204; a signup carrying another account's email never yields that account.
- `staff_auth/impersonation.spec.ts`: the pinned token works on the pinned shop only; account routes
  refuse it; stop closes the event and deletes only that token.
- `staff_auth/me.spec.ts`: memberships with shop status, the cap meter, the pending count (0 while the
  email is unverified); the Redis cache is invalidated by a membership write.
- Extend `auth/token_verify.spec.ts` with concurrent `act_` requests (2×`pool.max`), proving the
  guard does not wait on a second connection.
- `tests/functional/events/transmit_auth.spec.ts`: a shopper cannot open the stream; a member can; the
  notifications channel requires the matching membership.
- Composer `handoff_session.spec.ts` membership checks.

**Acceptance**
- `curl` against the spin: `POST /api/v1/staff/auth/login` as `team@raayti.dev` returns 3
  memberships. `GET /api/v1/admin/orders` with `X-Raayti-Tenant: kasra` → 200; a settings PATCH on
  kasra → 403; a shop without membership → 404; a shopper token → 401.

### P3-team — Team, invites, shops

**Files**
- `members/membership_service.ts` (change role, remove, leave, transfer, reactivate, under the
  tenant lock) with `session_service.revokeUserSessionsInTrx` next to the committing variant.
- `members/invitation_service.ts` (inviter re-check at accept, verified-email rules, accept-by-id,
  register-and-accept) and the `invitations:sweep` job.
- `start/routes/admin_team.ts` (with `impersonation: 'refuse'`), the staff invitation routes,
  `POST /staff/auth/reauth`, `POST /admin/team/transfer-ownership`, and `POST /admin/shop/close` with
  the owner actor in `TenantLifecycleService`.
- `accounts/account_shop_service.ts` and `POST /staff/shops` (verified phone, cap with cooldown,
  provenance stamp, signup's review mode and lead checks).
- Mails `staff_invitation_mail.ts` and `shop_created_mail.ts`; `owner_invite_mail.ts` is retired
  (console owner invites become invitation rows). Limiters `staffReauth`, `invitationCreate`,
  `invitationLookup`, `shopCreate`. i18n keys in `resources/lang/{fa,en}/messages.json` (fa first) for
  every new error code.
- Platform: `shop_members_service.ts` (attach by verified email, invite, role change, remove) and the
  members and accounts routes (cap override, deactivate, account-wide reset credentials), audited.
- OpenAPI (`admin.v1.yaml` for team, invitations, shops; `platform.v1.yaml` for members and
  accounts) and SDK regeneration.

**Tests**
- `tests/functional/team/invitations.spec.ts`: one live invite per email (409); a lapsed invite is
  revoked and re-invited in one transaction; resend rotates the token; revoke; the lookup states
  (404/410/409); accept with a matching email (an unverified email becomes verified); **email
  mismatch 403**; a phone-only account attaches the email; register-and-accept takes the email from
  the invite (a client-sent email is ignored), takes over an unverified holder's email and 409s on a
  verified one; accept-by-id needs a verified matching email; `GET /staff/invitations` is empty for an
  unverified email; **an invite from an admin later demoted to staff, or an owner invite from a
  former owner, is refused at accept**; **two concurrent accepts** → one 200, one 409, no 500;
  re-join reactivates the removed row with the same `users.id`; the token never appears in a response
  body or the access log; the sweep job.
- `tests/functional/team/members.spec.ts`: an admin cannot touch owners; nobody changes their own
  role; same-role PATCH → 200 with no audit row; **two concurrent demotions of the last two owners**
  → exactly one succeeds and ≥1 owner remains; removal revokes Composer sessions in-transaction (a
  forced revoke failure rolls the removal back); removal and demotion withdraw sent invitations the
  member can no longer grant; leave; transfer needs a valid single-use `reauth_token`; team routes
  refuse impersonation tokens.
- `tests/functional/shops/create.spec.ts`: a shop with a 14-day trial and an owner membership;
  `created_by_account_id` is set; `attributes.signup.source` is `switcher` and trial expiry picks it
  up; no verified phone → 403; the cap gives 422 at 5; the `max_shops` override raises it; a shop
  closed 10 days ago still counts, one closed 40 days ago does not; **concurrent creates at cap−1** →
  one succeeds; promotion to owner elsewhere does not consume quota; review mode holds the shop.
- `tests/functional/platform/members.spec.ts`, `platform/accounts.spec.ts`: cap override audited;
  attach by unverified email → 409; reset credentials revokes every account token; deactivate.
- `tests/functional/admin/shop_close.spec.ts`: owner only; `confirm_slug` mismatch → 422; a missing
  or reused `reauth_token` → 403; refused under impersonation; lifecycle event recorded.

**Acceptance**
- On the spin with `curl`: an invitation from aurora lands in Mailpit and its token accepts through
  `/staff/invitations/accept`; `team@raayti.dev` creates a shop with a 14-day trial; the sixth shop
  answers 422.

### P4-admin — Admin app single host

**Files**
- **Admin:** everything in 5.2: routing tree, proxy and legacy 308, session cookies, BFF and server
  API, navigation wrapper, `ShopProvider`, the `QueryProvider` key and store name, transmit per shop,
  storage namespaces, per-account UI state keys, shop-captured mutations, `ShopSwitcher`, team screen,
  accept-invite (token intake + cookie), shops picker, create shop, account page, role gates, the
  shop-unavailable view, the handoff route with the login-CSRF interstitial, the impersonation route,
  the root static redirects removed, the stale-role reload, and the nonce CSP in `proxy.ts` plus the
  raw-HTML sink audit (5.7). fa and en messages for every new string.
- **API link flip:** `admin_url.ts` becomes `adminOrigin()` / `adminShopUrl()` and every caller in
  5.1 moves; the Composer origin check compares against `adminOrigin()` (and the launch route
  docblock).
- **Spin** (5.6): the exact `admin.<spin>` Caddy block, `ADMIN_ORIGIN`, the admin URL template,
  snapshot, probes and handoff output. This changes spin routing, so restarting the spin is allowed.
- Docs: `apps/admin/AGENTS.md`, `packages/spin/{README,AGENTS}.md`.

**Tests**
- **Admin vitest:** `legacy-redirect.test.ts` (every row of 6.1, locale handling, query kept, the
  spin root, a non-slug `Host`, `//evil.com` and `/\evil.com` rests); `next-param.test.ts` (one case
  per rule in 2.1.1); `navigation.test.tsx` (prefixing, no double prefix, stripped `usePathname`,
  `AccountLink`, `getPathname` across a locale switch); `query-provider.test.tsx` (one reload on 404
  `E_TENANT_NOT_FOUND` / 403 `E_ROLE_REQUIRED`, never two within 60 s);
  `settle-mutation-shop.test.tsx` (a settle pending on shop A that flushes after shop B is active
  still targets A); `routes.test.ts`; `arrival.test.ts`; `shop-switcher.test.tsx`;
  `capability-gate.test.tsx`; `api-client.test.ts`; updated `resolve-host`, `signup-handoff`,
  `topbar`, `sidebar` and `composer-entry` tests.
- **Admin Playwright** (`playwright.config.ts` baseURL `http://admin.localhost:<port>`):
  `multi-shop.spec.ts` replaces `tenant.spec.ts` (log in once as `team@raayti.dev` → picker → aurora
  → switch to mehr → no aurora query served from cache, asserted on network → the last-shop cookie
  makes `/` land on mehr); a non-member slug and an unknown slug render the identical 404; the legacy
  host `aurora.admin.localhost/orders?x=1` → 308 to `/aurora/orders?x=1`; staff (kasra) has no
  settings nav and `/kasra/settings` → 404; admin (mehr) gets 404 on the subscription page and no
  owner options; the invite flow through Mailpit (token gone from the address bar, mismatch branch,
  switch account, register-and-accept); the signup handoff interstitial while signed in as another
  account; a suspended shop badged in the switcher with the shop-unavailable page; the CSP header with
  a nonce and no CSP violation; impersonation shows the banner on the pinned shop only and "exit"
  clears only the impersonation cookie. The other specs' paths gain the shop prefix.
- **API:** the Composer origin spec inverted (5.1); the `adminShopUrl` unit spec (with and without
  `ADMIN_URL_TEMPLATE` and `ADMIN_ORIGIN`); signup `handoff_url` and impersonation `impersonate_url`
  shapes; the order notification link; `tests/unit/platform/domain_suffixes.spec.ts`.
- **Spin** vitest (`env-render`, `snapshot`).

**Acceptance (on the spin)**
- `https://admin.multi-workspace.raayti.localhost:<p>/` → login → the switcher lists 3 shops with
  roles; every former page works under `/<shop>/…`; downloads (exports, coupons CSV, analytics CSV)
  and SSE import progress work under the shop path; Composer launch from `/aurora/design` opens the
  editor on aurora's storefront; create-shop lands in the new shop; the legacy spin host 308s.

### P5-edges — Infra and surfaces

**Files**
- **Edge** (5.7): the Caddyfile's exact `admin.{$RAAYTI_DOMAIN}` site, SSE matcher and log
  redaction on both admin blocks, with `*.admin` kept for the 308; compose CORS and env;
  `.env.production.example`; `images.yml` and `rehearsal.sh` comments; `bootstrap.sh` DNS record and
  health gate; `diagnose.sh`; `smoke.sh`; `edge-layouts.sh`; `deploy/RUNBOOK.md` (architecture, DNS,
  TLS, smoke and the cutover steps).
- **Console** (5.3): the Members panel and Account drawer, `impersonate_url`, `OwnerHandoffCard`.
  The old `/platform/tenants/:id/owners` routes are deleted with the panel switch.
- **Marketing** (5.4): the admin URL template, the handoff validator, the existing-shops step and its
  tests.
- **Perf** scripts (5.7). Repo `AGENTS.md` and `README.md`, `apps/marketing/AGENTS.md`; run
  `pnpm lint:brand`.

**Tests and acceptance**
- Marketing vitest and the Playwright signup suites; console tests; `edge-layouts.sh` single and
  split pass.
- Before deploying: the DNS A records for `admin.raayti.com` and `admin.staging.raayti.com` exist.
- Merge the branch to `main` and deploy to staging: `smoke.sh` passes (`admin.staging.raayti.com/`
  has a valid cert and serves the resolver; `/<slug>/` answers; the legacy host 308s with path and
  query kept); a marketing signup lands in `/<new-slug>/dashboard?welcome=1`; console impersonation
  opens the pinned shop. Then production, following the RUNBOOK cutover steps.

---

## 8. Risks, mitigations, owner decisions

### Risks

| Risk | Mitigation |
| --- | --- |
| A forgotten admin route is left without a role gate, or with the wrong one. | `route_roles.spec.ts` walks the router and fails on any `/api/v1/admin/*` route without `member`; the matrix test covers sensitive routes per role. |
| The membership check relies on RLS and passes in superuser tests but breaks under `raayti_app`, or the reverse. | The guard filters `tenant_id` explicitly. The guard spec runs a case on a `raayti_app` connection. |
| Cross-shop data bleed in the admin UI (React Query, IDB, localStorage, transmit). | Full-navigation switch; `QueryProvider key={shop}`; IDB store per account+shop; namespaced storage keys; per-shop transmit instance; a Playwright isolation test that asserts on network traffic. |
| Account takeover by planting a victim's email (signup, profile edit). | The conversion runs only on team-made spin and staging data and verifies no email (3.10); signup resolves accounts by verified phone only; operator lookups need verified contacts; email and phone changes are two-step with a code to the new address; invitation listing and accept-by-id need a verified email. |
| Old credentials survive a password change, reset, operator reset or deactivation. | Membership rows hold no credentials (CHECK, 3.5); the single writer `AccountService.setPassword` deletes every other `act_` token; deactivation is checked by the guard and `account_auth_middleware`. |
| The cutover migration cannot be rolled back by a down migration. | Nothing is live; RUNBOOK takes a database snapshot before the single deploy and restores it with the previous images if needed; spins re-seed. |
| One admin origin turns a stored XSS in shop A into access to every shop of the viewer. | Nonce-based `script-src` CSP in P4-admin, raw-HTML sink audit, no uploads served from the admin origin, shop-captured mutations. |
| An impersonating operator keeps access past 30 minutes (invites self, transfers, closes). | Team, ownership, close and profile writes refuse impersonation tokens; audit rows record `impersonated_by`. |
| Login CSRF through the signup handoff replaces a global session. | Confirm interstitial when a different account is signed in; the welcome banner names the shop. Residual: a signed-out browser that opens a planted link is signed into the attacker's new shop, as today. |
| Customer endpoints act on an owner's `users` row (impersonate, delete). | Unlink migration plus a `role='customer'` filter on every customer path, in P1-data. |
| Email/phone conflicts in the conversion. | A phone carried by two groups goes to neither; two rows of one tenant on one account abort the migration with the rows named; counts are printed; operators fix accounts in the account drawer. |
| An operator impersonation leaks the target's other shops. | Pinned `tenant:<id>` ability enforced in the guard (a marker without a pin fails closed); account routes refuse impersonation tokens; a separate cookie; specs on both. |
| Last-owner races. | Tenant advisory lock + re-read inside the lock; a concurrent-demotion spec. |
| Pool deadlock from a second connection inside the tenant transaction. | Cross-tenant reads only on tenant-less `/staff/*`; token and account read on the request transaction; the `token_verify` concurrency spec is extended. |
| Invite token leakage through logs, history or Referer. | `/invite/<token>` moves the token into an httpOnly cookie and 303s to `/invite`; `Referrer-Policy: no-referrer`; lookup and accept send it in a POST body; Caddy redacts `/invite/*` paths and `token`/`code`/`next` query values; a spec asserts the API access log never contains it. |
| DNS: `admin.<domain>` does not resolve (an empty non-terminal under `*.admin`). | An explicit A record, added before the cutover deploy (P5-edges); `bootstrap.sh` prints it; smoke checks it. |
| Staff bounced in a login loop because some check still demands `admin`/`is_shop_owner`. | `is_shop_owner` is dropped in P1-data, so a stale reader fails loudly; P4-admin deletes the admin app's role checks; Playwright covers staff login. |
| A demoted or removed member keeps seeing gated navigation for up to 5 minutes (`staleTimes`). | The API refuses on the next request; `QueryProvider` reloads once on 404/403 role codes. |
| A switcher shop never leaves its trial. | Provenance stamped under `attributes.signup`, which trial expiry and the console read; spec on trial expiry for a switcher shop. |
| A reserved first segment or an all-digit slug collides with an existing shop (`en`, `fa`, `invite`, `42`…). | `reserved_slug_audit` on spin and staging data in P1-data, before the labels are reserved and digits are refused. |
| Console-added co-owners are mapped to `admin`, not `owner`. | They lose only billing, close and transfer, which never existed in the admin. Operators promote them in the console where needed. |
| An already-open SSE stream outlives a removal. | Notifications stop at once because fan-out uses live memberships; documented residual; reconnect re-authenticates. |

### Owner decisions (2026-12-06, final)

The open questions of revision 2 are answered; the design above already follows each answer.

1. **Clean cutover.** Nothing is live: one release, no expand/contract, no legacy-login fallback, no
   soak, no cleanup phase (section 7). Only the old admin URLs are carried over.
2. **Legacy redirects stay.** `<slug>.admin.<domain>` keeps answering 308 to
   `admin.<domain>/<slug>/…` with the rest of the path and the query; its DNS records and certs stay
   too (6.1).
3. **No seat limits in v1.** There is no per-plan staff cap. If plans should cap members later, that
   is a `plans.limits.max_members` follow-up.
4. **Signup with a phone that already has an account** attaches the new shop to that account, on the
   strength of the signup phone OTP (the same strength as phone login). Only a **verified** phone
   matches; an unverified holder loses the phone and the signup gets a new account (5.1,
   `resolveForSignup`).
5. **"View as customer" and setting a shopper's password** (create or convert with a password) are
   admin+ only (`customers.impersonate`, 4.2). Staff send a set-password link instead.
6. **Shop creation needs a verified phone,** and a closed shop keeps counting against the cap for 30
   days (3.9). People who joined only by email invitation verify a phone before creating their own
   shop; email-only accounts get no exception.

---

## Review notes

Two review passes (2026-12-06) raised 86 points. 85 were verified against the code and folded into
the sections above. Rejected or corrected:

- **Rejected: require a fresh code to the invited address before `attachEmail`.** The invitation token
  was delivered to that same mailbox, so a second code proves nothing more against a forwarded link
  (whoever forwarded it controls the mailbox), and `registerAndAccept` already relies on the token
  alone. The real exposure, a token leaking through URLs, logs or Referer, is closed by the cookie
  intake, `no-referrer` and log redaction. The related point that a squatted, unverified email must
  not block the real invitee was accepted (5.1, `registerAndAccept`).
- **Corrected sub-claim (line references nit):** the dead custom-admin branch is at
  `resolve-host.ts:51-53` as the plan said, not `:97-100`. The other two drifts (`route.ts:44`, the
  138-line layout) were right and are fixed.
- **Corrected sub-claim (red main after the CHECK):** leaving the account CHECK `NOT VALID` would not
  have helped: `NOT VALID` still checks every new insert. The spec sweep (now in P1-data) is the fix.
- **Corrected sub-claim (old admin login checks):** `auth-actions.ts` has `role !== 'admin'` checks at
  `:90` and `:287`; there is none at `:148`.
- **Adjusted fix (billing split):** instead of a new details endpoint, `GET /admin/subscription`
  filters its invoice fields by role, so the endpoint keeps one shape.
- **Adjusted fix (re-auth for close and transfer):** the current password is checked through a
  tenant-less `POST /staff/auth/reauth`, because the request transaction may neither read the hash
  (column grants) nor wait on a second connection.

### Revision 3: clean cutover (2026-12-06)

The owner confirmed that nothing is live, so revision 3 removes everything that existed only to
migrate live users and keep the per-host admin running:

- **Dropped:** the P1a/P1b expand/contract split and its rollback SQL; the transitional triggers
  (`users_is_shop_owner_compat`, `users_first_admin_is_owner`) and the straggler re-link; the
  credential copies on membership rows; the `account_legacy_credentials` snapshot, `password_set_at`
  and the merged-password fallback; `legacy_contactless` and the contactless fallback; the legacy
  `api` guard branch in `member`; the `STAFF_INVITATIONS_ENABLED` and `STAFF_SHOP_CREATE_ENABLED`
  flags; legacy staff reset tokens and the `/auth/me` impersonation fallback; the `/owners` aliases;
  the `members` gauge history copy; the 30-day soak and the P6 cleanup phase. Section 7 now has five
  phases: P1-data, P2-auth, P3-team, P4-admin, P5-edges.
- **Deviation: the conversion merges by email, not by trusted provenance.** The K1/K2 rules defended
  against planted emails in live data. All existing staff rows are spin, demo or staging data made
  by the team, so grouping by email is safe, and it keeps the conversion short. It still verifies no
  email, so a converted email grants nothing until proven (3.10).
- **Deviation: the shopper auth controllers become shopper-only in P1-data, not in a later phase.**
  The conversion strips staff credentials, so their admin branches cannot work after P1-data. The
  per-host admin is therefore broken on the branch between P1-data and P4-admin; the branch ships as
  one release, so no one sees that state.
- **Moved:** the matrix is enforced in P2-auth together with the guard (phase "Auth and roles"); the
  signup per-account cap, `ActorDirectory` and the "lowest-id admin" sites move to P1-data, because
  the per-phone count, the `users.email` label fallback and the row contacts they read are stripped
  there; the spin routing moves into P4-admin so the new admin can be exercised on the spin.

### P1-data implementation notes (2026-12-06)

Deviations from the plan, and why:

- **A phone-only account that loses its phone to a signup is deactivated.** `resolveForSignup` takes
  an unverified phone from the account holding it (plan 5.1). When that phone was the account's
  only handle, the account would be left with no email and no phone, which `accounts_contact_check`
  refused. The CHECK (migration 1) now also allows a deactivated account
  (`email IS NOT NULL OR phone IS NOT NULL OR deactivated_at IS NOT NULL`). The stripped account is
  deactivated, its `act_` tokens are deleted, the change is logged, and its memberships stay for an
  operator to reassign. The other choice, verifying the holder and attaching the shop, broke the
  rule "an unproven phone never attaches a shop".
- **Conversion phone conflicts go to the phone-only group.** When several groups claim one phone
  and one of them is a phone-only group, that group keeps the phone (it is its only handle) and the
  email groups lose it. When only email groups claim it, nobody keeps it (as planned).
- **`bootstrapRoles` re-applies the account column grants** after its blanket
  `GRANT … ON ALL TABLES`. Without this, re-running `db:bootstrap-roles` would undo the
  `password_hash` revoke (`#database/sql/account_grants`).
- **`sendAccountLink` throws for a membership row.** It mints shopper reset and invite links only, so
  a staff caller is a bug and fails loudly instead of mailing a link that cannot work.
- **The shopper OTP routes refuse `audience: "admin"` with 422, but the OpenAPI enum keeps
  `admin` for now.** The request documentation says it is refused. Dropping it from the enum would
  break the admin's typecheck after the SDK regenerates (`apps/admin/src/lib/auth-actions.ts` still
  sends it). P4-admin deletes that caller and the enum value together.
- **Owner invite tokens are keyed on the account** (`password_reset_tokens.account_id`), and a
  credentials reset goes through `AccountService.setPassword`. Nothing redeems an account invite
  yet: `/auth/password/reset` is shopper-only. The console can still issue invites, but the link does
  nothing until the staff reset or invitation flow lands (P2-auth / P3-team).
- **`admin_middleware` admits `owner` and `admin` memberships** of the request's tenant until
  P2-auth replaces it, as planned. The admin's `requireSession` mirrors that rule (`user.role` is
  owner or admin) instead of `is_shop_owner`, through one helper (`canUseAdminPanel`) that the
  console's impersonation landing (`/api/impersonate`) also uses, since impersonation defaults to
  the primary owner. The middleware and the signup handoff exchange also refuse a membership whose
  account is deactivated.
- **Signing an account out also kills its membership `oat_` tokens.** Until the staff guard lands,
  the live admin sessions are membership tokens in `auth_access_tokens` (the signup handoff's
  30-day token, console impersonation), not `act_` tokens. `AccountService.setPassword` (the
  console's credentials reset), `deactivate` and the signup's orphaned-account branch delete both,
  in the same `postgres_admin` transaction.
- **`/admin/profile` is a bridge.** It edits only the membership's display name and locale. An email
  or phone change and the password route answer 422 with `rule: profile.account_managed` (fa + en
  copy). The route is deleted when the account profile (`/staff/me`) lands. Its `phone` field reads
  null, because the membership row carries none, so a `null` phone and the current email are
  accepted as unchanged (the admin's profile form sends its whole body on every save).
- **The console's add-owner promotes or restores an existing membership** of the account in that
  shop instead of failing on the `(tenant_id, account_id)` unique index. A live owner with that
  email is 409 `E_OWNER_EXISTS`, checked before account resolution so an unverified owner gets that
  answer rather than `E_ACCOUNT_UNVERIFIED`.
- **Signature: `createMember({ role, email, phone, password, displayName, locale, tenantId })`**
  instead of `createMember(tenant, opts)`. `tenantId` defaults to the shared test shop, which almost
  every spec uses. `makeUser(attrs)` routes member roles to it and everything else to
  `User.create`, so the sweep stayed mechanical. `UserFactory` keeps `owner` / `admin` / `staff`
  states that build the account first, instead of a `member(role)` state.
- **Test truncation also empties `accounts`** (a `DELETE`, not part of the `TRUNCATE … CASCADE`,
  which would follow `tenants.created_by_account_id` and wipe the shared test shop), both in the
  `truncateAllTables` patch and in `truncatePhase03Tables`. A leftover unverified account would turn
  the next operator provisioning of its email into a 409.
- **Where the actor's email comes from.** A membership has no email, so every read that named a
  staff user by `users.email` now joins `accounts`. That covers the actor transformers,
  `withDeletedActors` and the console's impersonation history
  (`coalesce(accounts.email, users.email, deleted_admins.email)`). The tombstone trigger copies the
  account's email into `deleted_admins`, so removed members are still named.
- **Deferred to P2-auth:** the role gate on `POST /admin/customers/:id/impersonate` and on setting
  a shopper's password (the plan puts both on the matrix). The routes already refuse staff-linked
  customers (404). Also deferred: recording `admin_logins` on a staff sign-in. Today only the signup
  handoff records it, and the telemetry spec now covers member activity alone.

Observations:

- **The spin has 4 accounts, not about 22.** Its data held only the three demo owners (the bulk
  seeder creates shoppers only). After the re-seed: `admin@bulk.raayti.dev`, `admin@mehr.raayti.dev`,
  `admin@kasra.raayti.dev` (owners, verified) and `team@raayti.dev` (owner of aurora, admin of mehr,
  staff of kasra). The acceptance query returns 0. `reserved_slug_audit` found no reserved or
  all-digit slug on the spin. Staging was not reachable from this step, so the audit still has to be
  run there.
- **Two concurrent console provisionings for the same new email** can both miss the account and race
  on `accounts_email_unique`. The loser gets a 500 instead of a 409. This is rare (one operator) and
  is left as is.
- **`GET /admin/customers/counts`** still counts every `customers` row. The conversion unlinked staff
  rows (migration 5), so in practice the counts match the list, which now filters to shoppers.

### P2-auth implementation notes (2026-12-06)

Deviations from the plan, and why:

- **Gates name capabilities, not only roles.** Every admin route group mounts
  `staffGate({ can | min, write? })` (`start/staff_routes.ts`): the `staff` guard, then `member`.
  `can` reads the minimum role from `#authz/capabilities`, so the matrix lives in one module. `write`
  is for groups whose reads are open wider than their writes (settings: `settings.view` reads,
  `settings.manage` writes). A route that needs more adds its own `member({ … })`; every gate must
  pass. The route walk (`authz/route_roles.spec.ts`) also fires a request as each role below every
  declared gate and expects 403 `E_ROLE_REQUIRED`, so a gate that is declared but not enforced fails
  too.
- **A shopper token on an admin route is 401, not 403.** The staff guard accepts `act_` tokens only,
  so an `oat_` token never authenticates there. Existing specs that expected 403 were updated.
  The `E_FORBIDDEN_ADMIN` copy now appears only on the signup handoff refusal.
- **The staff guard reports `driverName = "access_tokens"`.** Adonis picks the 401 renderer by
  driver name, and only a known driver gets the JSON `{ errors: [{ message }] }` body (localized).
  With a custom name, every staff and account 401 was a bare string.
- **Choosing a shopper's password is checked on the raw body first.** Customer create, batch create
  and convert call `requireCapability(ctx, "customers.impersonate")` before validation when a
  `password` is present, so staff get 403 whatever else the form holds (and again after validation).
- **`staff_mails.ts` instead of `staff_reset_mail.ts`.** One file holds the reset link mail, the code
  mail and the contact-change notice.
- **Contact-change budgets.** Sending a code is 5 an hour per account (`contactChangeLimiter`).
  Confirming has its own 20 an hour (`contactConfirmLimiter`, not in the plan), so a mistyped code
  never spends the send budget. Each destination also gets the shopper OTP budgets through
  `AccountOtpService` (3 codes per 10 minutes, 5 guesses per code), not a separate 3-an-hour rule.
- **Phone login matches an unverified phone, as planned.** A verify stamps `phone_verified_at`.
- **Redeeming a reset link verifies the email.** The link proved the inbox, so `email_verified_at` is
  set when it was empty.
- **`GET /staff/me` is cached 60 s** under `account:<id>` and the tenants tag. Membership, profile
  and contact writes bust it (`invalidateAccountView`), and so do the console's owner add and remove
  and provisioning. A shop logo change is not busted, so the switcher can show an old logo for up to
  a minute.
- **The account's contact change needs the current password.** An account whose password nobody
  knows (a signup account that never set one) cannot change its email or phone yet. It can reset
  the password first. A passwordless path is deferred.
- **OpenAPI: the owner-only and secret fields became optional.** `AdminSubscription.open_invoices` /
  `pay_to` (owners only) and `AdminPaymentGateway.settings` (`payments.manage` only) are no longer
  required. The admin's subscription view reads them as optional.
- **The guard's user type is the API-token guard's type.** `ctx.auth.user` is the union of every
  guard's user, and a different `User` shape broke Lucid's overloaded `load()`. `StaffUser` is derived
  from `AccessTokensGuard<…typeof User>` so the union stays one type.
- **Transmit routes mount `staffGate({ min: "staff" })`.** The channel callbacks are unchanged.
- **Statement budgets.** The staff guard runs 6 fixed statements (`BEGIN`, `set_config`, the token,
  the account's public columns, the membership, `COMMIT`), plus the first request of the day's
  `last_login_at` stamp. `FIXED_STATEMENT_PATTERNS` knows them. `recordStatements` takes extra
  connections, since an account token's `last_used_at` touch lands on `postgres_admin`.
- **The admin app is bridged, not moved.** Password login, phone login, logout, impersonation stop,
  the session check (`GET /admin/membership`), the console landing, the signup handoff, and the
  forgot-password and reset-password forms (`/staff/auth/password/{forgot,reset}`, no shop header,
  the browser's IP forwarded; 422 `E_STAFF_RESET_INVALID` → "invalid link") call the new endpoints. The session stays pinned to the Host's shop, and the panel still admits owners and
  admins only, until P4-admin. The profile screen answers 404 until it moves to `/account` on
  `/staff/me` (P4-admin); its hooks are typed as `StaffAccount` so it compiles.
- **Not in this phase:** the guard spec's "an impersonation token on `/staff/shops` and
  `/staff/invitations` → 403" waits for those routes (P3-team). The `audience` enum value `admin`
  on the shopper OTP routes is still documented (the admin no longer sends it); P4-admin drops it.

### P2-auth review fixes (2026-12-06)

- **Admin forgot and reset forms reach the staff routes.** They still posted to the shopper
  `/auth/password/*`, which finds no staff and refuses account tokens, so no staff reset mail went out
  and a console owner invite answered "invalid link". Both now call `/staff/auth/password/*`.
- **Deviation: staff reset links open a shop admin of the account until P4-admin.** The plan builds
  them on `adminOrigin()`, but before P4-admin the bare admin host renders "unknown shop", so the link
  could not be redeemed. `staffResetLinkOrigin` uses the per-shop admin (`adminUrlFor`) of one of the
  account's shops (an active one first, then the lowest id); that page redeems the account token
  without reading the shop. An account in no shop still gets `adminOrigin()`. P4-admin switches
  every link to `adminOrigin()` (a `TODO(P4-admin)` marks it).
- **`adminOrigin()` never falls back to the production host outside production.** With neither
  `ADMIN_ORIGIN` nor `ADMIN_DOMAIN_SUFFIX` set it throws unless `NODE_ENV=production`. The spin now
  writes `ADMIN_ORIGIN` (`https://admin.<spin>.raayti.localhost:<port>`, moved up from P4-admin's spin
  list), `.env.test` pins `https://admin.raayti.test` and `.env.example` names the local admin.
- **`settings.view` reads the registry groups day-to-day screens need.** Deals and collections read
  `merchandising`, the product quick-edit sheet reads `products`. Those two get literal
  `GET /admin/settings/<group>` routes under the group's `settings.view` gate
  (`STAFF_READABLE_SETTINGS_GROUPS`); every other group's read keeps `settings.manage`.
  `route_roles.spec.ts` now checks staff → 200 on these and on datetime, general, branding,
  shipping carriers and tax classes, and staff → 403 on sms, media and the other groups.
- **An email change burns the account's unused reset and owner-invite links** in the same
  transaction as the swap, since they were mailed to the old inbox. A phone change does not: no link
  goes to the phone.

### P3-team implementation notes (2026-12-06)

Deviations from the plan, and why:

- **The console owner invite is kept, not turned into an invitation row.** The plan retires
  `owner_invite_mail.ts`. But the person it targets is already a member (provisioning made them the
  owner), so `InvitationService.invite()` would answer `E_ALREADY_MEMBER`, and the mail's link is a
  set-password link that already works through `/staff/auth/password/*`. New people are invited from
  the console's Members panel, which does create invitation rows. P5 can fold the owner invite in
  when the `/owners` routes go.
- **The `/platform/tenants/:id/owners` routes stay until P5**, as planned. The console UI no longer
  calls them: the Owners panel became the Members panel and the owner hooks were removed.
- **`reauth_token` is optional at validation.** A missing token answers 403 `E_REAUTH_REQUIRED`, the
  same as a spent or foreign one, instead of a 422, so the client has one refusal to handle.
- **A switcher shop under `SIGNUP_MODE=closed` is still created**, held for review like `review`
  mode. Closing the public form is about strangers; an account with a verified phone and quota
  left is not one.
- **Shop close leaves open invoices for the operator** (`voidOpenInvoices: false`): an owner closing
  the shop should not be able to wipe what it owes.
- **Two invitation budgets.** Adonis's `limiter.define` returns one limiter, so the plan's
  `invitationCreate` became `invitationCreateLimiter` (20 an hour per shop) plus
  `invitationMemberLimiter` (5 a minute per member), both on create and resend.
- **`/staff/shops` also spends the signup per-IP budgets** (`signupCreate`, `signupCreateDay`) on
  top of `shopCreateLimiter` (3 an hour per account). That is the plan's "signup's lead checks":
  one IP cannot create shops faster through many accounts than through the public form. The
  per-account limiter means a single account reaches the 5-shop cap over two hours, not in one
  burst. The spin acceptance cleared the limiter key between creates to reach the sixth (422).
- **No access-log assertion for the invitation token.** The token travels only in POST bodies
  (lookup, accept, register-and-accept), never in a URL the API logs; the admin's `/invite/<token>`
  page posts it. P4-admin builds that page and must keep the token out of its own logs.
- **The dev seed gives `team@raayti.dev` a verified phone** (`09120000700`), so the acceptance's
  "team creates a shop" works on a fresh spin. Existing spins pick it up on the next `spin seed`.
- **Console account reads select their own column set** (`consoleAccountQuery()`): the shared
  `summary()` scope selects only the runtime role's public columns, which lack `max_shops` and the
  timestamps the console shows.
- **The console account view is a sheet plus a list page.** The plan's "Account drawer" is the
  `accounts.detail` sheet (the console's sheet system), opened from a member's name and from a new
  **Accounts** page (`/accounts`, `G A`), so an operator can find an account that is in no shop.

### P3-team review fixes (2026-12-07)

- **Re-auth has a second proof: an SMS code to the verified phone.** Public signup lets the owner
  skip the password (they sign in by phone), and the account then holds a generated password nobody
  saw. With the password as the only proof, such an owner could never close or hand over a shop,
  and could not set a password either (`/me/password` wanted the current one, and forgot works by
  email only). Now `POST /staff/auth/reauth/code` texts a 6-digit code (`account_otp_codes`
  `purpose = 'reauth'`, bound to the account, five minutes, the account-code budgets; migration
  `1750046000000`) to the account's verified phone, and `POST /staff/auth/reauth { code }` answers
  the same `rat_` token as `{ password }`. Chosen over "an OTP session may set a password without
  the current one" because an `act_` token alone (a stolen one, or an unlocked laptop) must not be
  enough for an irreversible owner action; the code proves the phone is at hand now, which is what
  a phone sign-in already trusts. An account without a verified phone gets 422
  `E_REAUTH_PHONE_REQUIRED` and keeps the password path.
- **`POST /staff/me/password` takes a `reauth_token` in place of `current_password`**, consumed once,
  so a phone-only owner sets a first password through the SMS proof. The contact changes still
  want the current password: once the owner has one, they work as before.
- P4-admin's Danger zone dialog offers both proofs: the password field, and "send a code to
  <masked phone>" when the account has a verified phone.

### P4-admin implementation notes (2026-12-07)

Deviations from the plan, and why:

- **Gated pages answer the not-found page, not a 403.** `requireCapability` calls `notFound()`, and
  a new `(authenticated)/not-found.tsx` renders it inside the shop's chrome as a plain "page not
  found", so a gated URL reads exactly like a missing one and never claims the whole shop is
  unavailable (that copy stays on `[shop]/not-found.tsx`, for a refused membership). Next streams
  the shell first, so the HTTP status of a gated page is 200 in dev; the e2e asserts the page, not
  the status.
- **Settings are gated by `settings.manage`.** Every settings rail tab except payments
  (`payments.manage`), team (`team.manage`) and sent messages, and every settings page guard, needs
  `settings.manage`, so staff have no settings nav. Subscription needs `billing.manage`, and the
  trial-paused banner hides its pay link without it.
- **The dashboard's shop-look card is shown only with `design.manage`.** All its actions lead to
  pages staff cannot open; it no longer fetches the Composer status for them either.
- **Nav filtering fails open outside a shop context.** The pages themselves are guarded on the
  server, so a missing context only shows a link that then reads not-found.
- **The switcher carries only static pages, and drops the query.** A record id or a filter means
  nothing in another shop; anything else lands on the other shop's dashboard.
- **The `[...rest]` catch-all costs one membership call**, so an unknown path inside a shop you are
  not in reads the same as the shop itself (no page-existence oracle).
- **The signup handoff interstitial shows whenever any session exists**, not only another
  account's: whose code it is cannot be known before spending it.
- **The impersonation route needs `impersonated_by` and exactly one membership.** `GET /staff/me`
  answers impersonation tokens (the plan said account routes refuse them); the route uses it to
  check the token is pinned before writing the cookie.
- **Two server actions redirect themselves instead of returning a path.** Register-and-accept and
  "exit impersonation" write or clear cookies, which makes Next re-render the current page in the
  same response; that render had no invitation (or no session) left and unmounted the client before
  it could navigate. Both now call `redirect()` after the cookies are written.
- **CSP keeps `style-src 'unsafe-inline'`** (components set inline `style` attributes a nonce cannot
  cover) and leaves images, media, fonts and connections unrestricted (the media bucket's host
  differs per environment; the browser only talks to this origin's proxies). Scripts are
  nonce-only with `'strict-dynamic'`.
- **The Danger zone offers both re-auth proofs** (password, or an SMS code to the verified phone),
  following P3's review fix.
- **Browser storage is shop-scoped** (`shopStorageKey`): product-picker and link recents, media
  scope memory and the tracked order export.
- **`ADMIN_URL_TEMPLATE` is only an optional override now.** Links default to
  `adminShopUrl(slug) = <ADMIN_ORIGIN>/<slug>`; the spin no longer writes the template and writes
  `NEXT_PUBLIC_ADMIN_ROOT=admin.<spin>.raayti.localhost`. A spin rendered before this change still
  has the legacy `{slug}.admin` template in `apps/api/.env`, so its shop links take one 308 hop until
  the spin re-renders its env. The Caddy wildcard already serves `admin.<spin>`, so routing did not
  change and the running spin was not restarted.
- **E2E runs from one saved sign-in per worker.** The API allows five sign-ins a minute per IP; the
  multi-shop spec signs `team@raayti.dev` in once per worker and the signed-out tests clear the
  session. The invitation test reads Mailpit's API (`MAILPIT_URL`; use `http://localhost:<port>`,
  Node does not resolve `mail.<spin>.raayti.localhost`) and is skipped without it.
- **Not written yet:** `settle-mutation-shop`, `shop-switcher` and `capability-gate` component tests
  (the transport half is in `api-client.test.ts`: a mutation targets its captured shop after a
  switch), and the suspended-shop and CSP-violation e2e. `query-provider` is covered by
  `query-errors.test.ts`, its pure decision table.
- **Pre-existing, not P4:** `query-params-wire-grammar.spec.ts`'s two products cases fail because
  the products list adds `facets` / `include=facet_counts` to the request but not the address bar;
  the same on `main`.
- **P4-admin review fixes.** A server guard that gets a 401 no longer redirects to `/login`
  directly: the sign-in page sends a browser with a session cookie back to `next`, and a server
  component cannot clear the cookie, so a revoked token (password change or reset elsewhere,
  deactivation, an early-stopped impersonation) looped until `ERR_TOO_MANY_REDIRECTS`. Guards now hop
  through `/api/session/expired`, which clears only the cookies whose token `/staff/me` refuses (so a
  cross-site link signs nobody out) and lands on the form, or back on the page when the own session
  survives; the sign-in page also trusts a cookie only after `/staff/me` accepts it, and `?expired=1`
  always shows the form. Every sign-out (account menu, the invite's "use another account") now
  revokes a live impersonation on the API before clearing its cookie, and a BFF 401 on the own
  session leaves an unrevoked impersonation cookie in place (`clearOwnSession`). Staff can leave a
  shop from `/shops` (the team page stays admin-only); the API keeps the last-owner rule.

### P5-edges implementation notes (2026-12-07)

Deviations from the plan, and why:

- **The console owner invite stays a set-password mail, not an invitation row.** The `/owners`
  routes are gone, but the person a provisioned shop names is already its owner, so an invitation
  would answer `E_ALREADY_MEMBER` (P3's note). For a new account provisioning still returns the
  one-time password and can send the set-password mail (`/tenants/:id/owner/invite` stays); an
  existing account is attached and the console shows a hand-off card with the admin link and no
  password. New people are invited from the Members panel.
- **Provisioning answers a top-level `admin_url`** (`adminShopUrl(slug)`), so the console's hand-off
  card links the shop's admin even when no credentials come back.
- **Deployed CORS lists the admin origin exactly and drops `*.admin`.** A single-label wildcard never
  matched the bare `admin.<domain>`, and the old hosts only 308 now, so nothing on them calls the API.
- **Log redaction also covers the `Location` response header** and deletes `Referer` on both admin
  blocks: the legacy 308 and the sign-in redirect echo `next`, `token` and `code` back.
- **The legacy host 308 lives in the admin app, not in Caddy.** Caddy keeps `*.admin` pointed at the
  admin so the app's `legacyRedirectTarget` answers with path and query; `smoke.sh` and
  `edge-layouts.sh` assert it.
- **Spin: no separate legacy-308 probe in `doctor`.** The admin e2e covers the redirect; `doctor`
  checks the one admin host and each shop path.
- **Running a spin from a stale `packages/spin/dist`** renders the old env first (the CLI is loaded
  before the install step rebuilds it). Re-run `pnpm spin <slug>` once after pulling spin changes.
- **E2E:** `multi-shop.spec.ts` passes 16/16 against the spin (it needs `ADMIN_API_BASE_URL` and
  `MAILPIT_URL`). The older admin specs sign in per test and hit the API's five-sign-ins-a-minute
  limit when the whole suite runs at once; each passes on its own. They should move to the saved
  per-worker session the multi-shop spec uses. The marketing signup suite needs
  `NEXT_PUBLIC_SITE_URL=http://localhost:3003` at build time inside a spin worktree, because the
  spin's `.env.local` otherwise bakes the spin's site host into the slug preview.
- **Contacts are verified in place through the change endpoints.** Console-provisioned and converted
  accounts start with unverified contacts, and phone sign-in (the other stamp) sits behind
  `ADMIN_PHONE_LOGIN`, off by default then (on since signup opened), so an owner could not verify the phone that creating a shop
  needs. `POST /staff/me/{email,phone}` accepts the current address while it is unverified; the
  account page shows «Verify» for it, `/shops/new` prefills the current number, and the `/shops`
  "email unverified" notice links the account page. No separate verify endpoint.
- **Account customers can be created with a set-password link.** `POST /admin/customers` takes
  `send_password_reset_email` like convert-to-account (a 7-day invite), so staff, who may not choose
  a shopper's password (4.2), can create and convert account customers. The admin sends the link
  whenever the password is empty and shows the field off, with the reason, to staff.
- **Not done here (needs staging or production access):** the DNS A records for `admin.raayti.com`
  and `admin.staging.raayti.com`, the staging deploy and `smoke.sh` run, the live signup and
  impersonation checks on staging, and the production cutover (RUNBOOK "Cutover to the single admin
  host").
