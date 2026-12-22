# Sales invoices and proformas (فاکتور / پیش‌فاکتور): design (v1)

Status: built (slices S1 to S10); §15 has the implementation notes and what is still to check on staging. Owner decisions from the Q&A of 2026-12-21 are final and are restated in §0. Everything else here is a design decision. Each one gives a short reason and lists the rejected alternatives in one line each.

Code this design was checked against: `apps/api/app/services/{order_factory,order_finalizer,order_state_machine,payment_service,inventory_service,tax_calculator,rounding,tenant_numbering_service,settings_groups,media_references}.ts`, `apps/api/app/enums/order_status.ts`, `apps/api/app/middleware/{tenant_context_middleware,idempotency_middleware}.ts`, `apps/api/app/controllers/checkout/pay_link_controller.ts`, `apps/api/app/controllers/admin/{orders_controller,order_edit_controller,customers_controller}.ts`, `apps/api/app/services/account/phone_account_service.ts`, `apps/api/app/services/payments/payment_urls.ts`, `apps/api/app/services/messaging/{messaging_service,order_notifications,templates,shop_urls,sms_account,quiet_hours,phone}.ts`, `apps/api/app/authz/{capabilities,mcp_policy}.ts`, `apps/api/start/{events,schedules}.ts`, `apps/api/start/routes/{checkout,admin_mcp}.ts`, `apps/api/app/services/reports/analytics_service.ts`, `apps/api/database/migrations/1747500000000_create_orders_table.ts`, `apps/api/Dockerfile`, `apps/api/commands/payments_reconcile.ts`, `deploy/compose.yaml`, `deploy/caddy/Caddyfile`, `deploy/cron/crontab`, `packages/spin/src/core/{catalog,compose-assembly,pipeline,meta}.ts`, `apps/admin/src/views/orders/{new,print,list,detail}/*`, `apps/admin/src/components/nav/nav-config.ts`, `apps/web/src/composer/runtime/bff.ts`, `apps/web/src/lib/audience/user-agent.ts`, and `apps/web/AGENTS.md` (templates, route parity, cached shells, holes).

**Naming collision, read first.** `invoices` / `invoice_lines` / `Invoice` / `E_INVOICE_*` / `/platform/invoices` already exist. They are Raayti's subscription billing to shops (`apps/api/app/models/invoice.ts`, `services/platform/invoice_service.ts`, capability `billing.manage`). This feature therefore uses **`sales_invoice`** everywhere in code: tables `sales_invoices*`, models `SalesInvoice*`, routes `/sales-invoices`, route names `admin.sales_invoices.*`, capability `sales_invoices.manage`, error codes `E_SALES_INVOICE_*`, and OpenAPI components `SalesInvoice*`. People still see «فاکتور» and «پیش‌فاکتور». The admin URL is `/invoices`, which does not collide because the shop's subscription page is `/subscription`.

---

## 0. Owner decisions (2026-12-21), restated

1. **Purpose: phone sales.** While on a call, a member builds the document fast. They pick or create the customer inline (by phone or name; phone required; deduplicated by phone). They add catalog products and variations with `ProductPicker`, and free **custom rows** (name, quantity, unit, unit price; no stock). Each row can carry a discount (% or fixed) and a tax rate (default from the shop's VAT setting; tax can be switched off for the whole document). The document can also carry an invoice-level discount (% or fixed), optional shipping and notes. The member then sends a **unique link**.
2. **The document is its own record.** When it is paid, Raayti creates a normal **order** from it. Unpaid documents never appear in Orders.
3. **پیش‌فاکتور (proforma)** is the payable offer and has an expiry. When it is paid it becomes a **فاکتور** with its own invoice number. A shop may also issue a فاکتور directly, and that is payable by link too. "Mark as paid offline" is not requested.
4. **Payment:** online gateway only, through the shop's gateways and the checkout payment engine. No card-to-card, no partial payment, no installments.
5. **Stock moves only at payment.** Custom rows never touch stock. A sold-out product shows a warning to the shop, and the customer sees a clear blocked state (§7).
6. **Sending:** SMS through the messaging engine, with delivery status shown, plus share buttons (WhatsApp, Telegram, Bale deep links, the system share sheet, copy link). No WhatsApp API, no email.
7. **PDF:** server-made, through a **Gotenberg** container (approved). A4, Persian-perfect, multi-page tables with repeated headers, a QR code to the link.
8. **Legal fields:** optional seller fields in settings (شناسهٔ ملی, کد اقتصادی, شمارهٔ ثبت, کد پستی, address, phone), stamp and signature images, and optional buyer legal fields per document. No سامانهٔ مودیان integration.
9. **Validity:** «معتبر تا» per document, default 48 h from settings. After expiry the link still shows the document but cannot pay, and tells the customer how to reach the shop. Renewing is one click.
10. **Editing** is allowed until paid. The same link shows the latest version, every change is in the history, and the document can be resent. A paid document is locked.
11. **Roles:** owner, admin and staff create and send. Only owner and admin edit the invoice settings.
12. **Reminder:** one SMS when the document is still unpaid halfway to expiry and at least 6 h remain. It honours quiet hours, is on by default, and has a shop setting plus a per-document toggle.
13. **MCP:** AI apps may list and read documents and create or update **drafts** only. A person sends.
14. Persian first. The public page lives on the **shop's storefront domain** (`apps/web`), is light only, and uses the shop's branding.

---

## 1. Goals and non-goals

### Goals (v1)

- A shop member creates a proforma during a 2–3 minute call without leaving the keyboard flow, and sends it as SMS or a share link before hanging up.
- Exact, deterministic money math shared by the API (authoritative) and the admin (live preview). A Rial never goes missing between the editor, the link, the PDF, the PSP and the order.
- Payment goes through the existing engine (`PaymentService`). The order it produces behaves like any other paid order for fulfilment, refunds, stock, reports and customer history.
- A link that is safe to forward (unguessable, revocable, minimal PII), a PDF that looks like a real Iranian invoice, and a full history.

### Non-goals (later phases; listed so nobody builds them by accident)

| Later item | Why not now |
| --- | --- |
| Card-to-card / bank-transfer proof upload, "mark as paid offline" | Owner: gateway only in v1. Bank details are **not** printed on the document, so we do not invite card-to-card. |
| Partial payment, deposits (پیش‌پرداخت), installments | Owner: later. The data model keeps one order per document, so this would need an `amount_due` split. |
| WhatsApp Business API, email delivery, Telegram bot sending | Owner: SMS plus share links only. |
| سامانهٔ مودیان (tax authority) submission, official «شناسهٔ یکتای مالیاتی» numbering | Owner: no integration. The fields are printed only. |
| Shop coupons on documents, delivery time slots, gift cards | Documents carry their own discount; slots need the cart engine. |
| Recurring invoices, credit notes, a return against a document | Refunds and returns happen on the resulting order. |
| Customer e-acceptance or signature of a proforma, comments thread | Not requested. |
| Per-shop number prefix or start number, English-language document, product images in the PDF, a template designer, a rounding step other than whole Toman | v1 ships one fixed, polished layout in Persian. |
| A stored PDF cache in object storage, a browser print-HTML fallback | v1 renders on demand behind a semaphore and a breaker (§8.3). Add a cache only if render load shows up in metrics. |
| Bulk send, a "phone sales" analytics report, live Transmit updates on the detail page | `created_via = 'sales_invoice'` on orders and the events table make these additive. |
| An AI app sending, renewing or cancelling | Owner: drafts only. |
| Product tax classes and address-based tax rates on documents | A document is a manual commercial paper; the per-row rate override covers exemptions. |

---

## 2. Domain model

### 2.1 Tables

Every table has `tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint REFERENCES tenants(id) ON DELETE CASCADE`, `ENABLE` + `FORCE ROW LEVEL SECURITY`, and the standard `tenant_isolation` policy (copy the `PREDICATE` pattern from `1750047800000_create_admin_idempotency_keys_table.ts`). Money columns are `bigint` Rial. One migration, `1750050000000_create_sales_invoices.ts`, holds all of it.

**Composite foreign keys into legacy tables.** `customers`, `products`, `product_variations`, `orders` and `media` have no `(tenant_id, id)` unique key today; newer tables reference them by `id` alone. This migration adds `UNIQUE (tenant_id, id)` to those five tables (pre-launch, so this is cheap) so the new tables can use composite FKs as the repo rule requires. Nullable references use PostgreSQL 15+'s column-list form, `ON DELETE SET NULL (product_id)`. The plain form would null `tenant_id` too.

**Fixed rounding step.** Every computed amount is a multiple of 10 Rial (one Toman). This is a constant (`INVOICE_STEP = 10` in `@raayti/invoicing`), not a column.

#### `sales_invoices`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigserial PK | `UNIQUE (tenant_id, id)` |
| `kind` | varchar(12) | CHECK `proforma` \| `invoice`. Current document type. |
| `status` | varchar(12) | CHECK `draft` \| `open` \| `paid` \| `cancelled` (stored states only; see §2.2). |
| `proforma_number` | bigint NULL | From counter `proforma`. Set at create when `kind = proforma`. Partial unique `(tenant_id, proforma_number) WHERE NOT NULL`. |
| `invoice_number` | bigint NULL | From counter `sales_invoice`. Set when a direct invoice is first sent, or when a proforma is paid. Partial unique `(tenant_id, invoice_number) WHERE NOT NULL`. |
| `version` | integer NOT NULL DEFAULT 1 | Content version (§2.4). CHECK `>= 1`. |
| `client_ref` | uuid NOT NULL | Generated by the editor on first save. `UNIQUE (tenant_id, client_ref)`: a double-clicked first save returns the same row. |
| `customer_id` | bigint NULL | FK `(tenant_id, customer_id) → customers(tenant_id, id)`, `NO ACTION` (not `RESTRICT`: same refusal for a customer delete, but checked at the end of the statement, so a tenant delete that cascades to both tables succeeds). NULL is allowed only while `draft` (§5.1 "Customer resolution"). Documents follow a customer merge: the merge re-points them from the duplicate to the primary, like its orders. |
| `customer_created_here` | boolean NOT NULL DEFAULT false | This document created the customer. Until the first send, the document may still rename that customer (a half-typed name is corrected, not frozen). |
| `buyer` | jsonb NOT NULL DEFAULT '{}' | Snapshot: `{ first_name, last_name, phone (E.164 +98…), kind: person\|company, company_name?, national_code?, company_national_id?, economic_code?, registration_number?, postal_code? }`. |
| `address` | jsonb NULL | Snapshot in order-address shape: `{ recipient_name, recipient_phone, country, region_id, region_text, city, address_line_1, address_line_2, postcode, plaque, unit, source: member\|customer }`. |
| `requires_address` | boolean NOT NULL | `= shipping_mode <> 'none'`, written by the service and held by a CHECK. CHECK `(NOT requires_address) OR status <> 'paid' OR address IS NOT NULL`. |
| `currency` | char(3) NOT NULL DEFAULT 'IRR' | |
| `currency_display` | char(3) NOT NULL | `IRT` \| `IRR`, snapshot of `general.currency_display`. |
| `tax_enabled` | boolean NOT NULL | |
| `prices_include_tax` | boolean NOT NULL | Default from settings (§6.6). |
| `discount_kind` | varchar(8) NOT NULL DEFAULT 'none' | `none` \| `percent` \| `fixed` |
| `discount_value` | bigint NOT NULL DEFAULT 0 | Basis points for percent, Rial for fixed. CHECK `>= 0`. |
| `shipping_mode` | varchar(8) NOT NULL DEFAULT 'none' | `none` \| `amount` \| `method` |
| `shipping_method_code` | varchar(64) NULL | Snapshot of the picked shop method's code (§3.4). No FK: it is a label source only, and the order line copies it. |
| `shipping_title` | varchar(200) NULL | Snapshot shown to the customer. |
| `shipping_amount` | bigint NOT NULL DEFAULT 0 | CHECK `>= 0`. |
| `subtotal`, `line_discount_total`, `discount_total`, `tax_total`, `shipping_total`, `grand_total` | bigint NOT NULL | Cached results of `computeInvoice` (§3). CHECK `grand_total >= 0`. Rewritten on every content write. |
| `notes_customer` | text NULL | ≤ 1000. Printed on the document. |
| `notes_internal` | text NULL | ≤ 2000. Members only; never public, never in the PDF. |
| `validity_hours` | smallint NOT NULL | 1–720. |
| `expires_at` | timestamptz NULL | NULL while draft. Set on first send and on renew. |
| `window_started_at` | timestamptz NULL | Start of the current validity window: set on first send and on renew. The reminder's "halfway" is measured from here (§9.3). |
| `reminder_enabled` | boolean NOT NULL | |
| `reminder_sent_at` | timestamptz NULL | Reset on renew. |
| `sms_recipient` | varchar(16) NULL | E.164 number the latest link SMS went to (the send sheet may change it), written only when an SMS was really queued. Cleared by a link rotation and by a changed buyer phone (§2.5). The reminder goes here, else to the buyer's phone (§9.3). |
| `token_hash` | bytea NULL | sha256 of the link token. `UNIQUE (tenant_id, token_hash) WHERE NOT NULL`. |
| `token_ciphertext` | text NULL | The token encrypted with the app `encryption` service (§2.5). |
| `seller` | jsonb NULL | Snapshot of the invoice settings' seller block (§6.6). Refreshed on send, resend and save while open; frozen at paid. |
| `order_id` | bigint NULL | The order this document pays through (§4). FK `(tenant_id, order_id) → orders(tenant_id, id) ON DELETE SET NULL (order_id)`. `UNIQUE (tenant_id, order_id) WHERE NOT NULL`. SET NULL applies to unpaid documents only: a paid document needs its `order_id` (lifecycle CHECK), so it pins its order, and an order hard-delete (only the dev demo importer does one) removes the document first. |
| `order_version` | integer NULL | The `version` the order's lines were built from. |
| `pay_lock_until` | timestamptz NULL | **UI hint only** ("the customer opened the PSP page around now"). The authoritative "paying" state is derived from the payment attempt (§2.2). |
| `first_viewed_at`, `last_viewed_at` | timestamptz NULL | Written by the page's view beacon only (§5.2). |
| `view_count` | integer NOT NULL DEFAULT 0 | |
| `sent_at`, `last_sent_at`, `paid_at`, `cancelled_at` | timestamptz NULL | |
| `cancel_reason` | varchar(300) NULL | |
| `created_via` | varchar(8) NOT NULL DEFAULT 'admin' | `admin` \| `mcp` |
| `created_by_user_id`, `updated_by_user_id` | bigint NULL | Membership ids. **No FK** (the repo's actor-column rule; names through `ActorDirectory`). |
| `attributes` | jsonb NOT NULL DEFAULT '{}' | |
| `created_at`, `updated_at` | timestamptz NOT NULL | |

CHECKs:
- `kind = 'proforma' → proforma_number IS NOT NULL`.
- `status <> 'draft' → customer_id IS NOT NULL AND buyer->>'phone' IS NOT NULL`.
- `status IN ('open','paid') → token_hash IS NOT NULL AND expires_at IS NOT NULL AND window_started_at IS NOT NULL`.
- `status = 'paid' → kind = 'invoice' AND invoice_number IS NOT NULL AND paid_at IS NOT NULL AND order_id IS NOT NULL`.
- `status = 'draft' → token_hash IS NULL`.
- `status = 'cancelled' → cancelled_at IS NOT NULL`.
- Discounts (document and row): `discount_kind = 'none' → discount_value = 0`, `percent → discount_value <= 10000`. Every cached total `>= 0`.

Indexes: `(tenant_id, status, created_at DESC)`, `(tenant_id, customer_id, created_at DESC)`, `(tenant_id, expires_at) WHERE status = 'open'` (sweep and the «منقضی» tab), `(tenant_id, created_by_user_id)`, and a trigram index on `buyer->>'first_name' || ' ' || buyer->>'last_name'` only where `pg_trgm` exists (same guard as `support_tickets.search_text`).

#### `sales_invoice_lines`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigserial PK | `UNIQUE (tenant_id, id)` |
| `invoice_id` | bigint NOT NULL | FK `(tenant_id, invoice_id) → sales_invoices(tenant_id, id) ON DELETE CASCADE` |
| `position` | integer NOT NULL | Drag-and-drop order, contiguous from 0. `UNIQUE (tenant_id, invoice_id, position) DEFERRABLE INITIALLY DEFERRED`. |
| `kind` | varchar(8) | CHECK `product` \| `custom` |
| `product_id` | bigint NULL | FK `(tenant_id, product_id) → products ON DELETE SET NULL (product_id)` |
| `variation_id` | bigint NULL | FK `(tenant_id, variation_id) → product_variations ON DELETE SET NULL (variation_id)` |
| `variation_id_snapshot` | bigint NULL | The variation picked, kept when the FK above is nulled. No FK. A row with a snapshot but a NULL `variation_id` is a vanished variation. |
| `name` | varchar(255) NOT NULL | Product rows: the product's snapshot name, editable. The variation terms are not in it: every surface prints them beside the name, from the row's snapshot. |
| `sku` | varchar(120) NULL | |
| `unit` | varchar(24) NULL | «عدد» by default. Custom rows: free text with suggestions (عدد، متر، کیلوگرم، بسته، ساعت، سرویس). |
| `quantity_milli` | bigint NOT NULL | Quantity × 1000. CHECK `BETWEEN 1 AND 1000000000`. Product rows: CHECK `kind <> 'product' OR quantity_milli % 1000 = 0`. |
| `unit_price` | bigint NOT NULL | CHECK `BETWEEN 0 AND 1000000000000`. |
| `discount_kind` | varchar(8) NOT NULL DEFAULT 'none' | `none` \| `percent` \| `fixed` |
| `discount_value` | bigint NOT NULL DEFAULT 0 | |
| `tax_rate_bp` | integer NOT NULL | CHECK `BETWEEN 0 AND 10000`. |
| `catalog_price` | bigint NULL | Product rows: the effective catalog price when the row was added. Drives the "price differs from the site" hint only. |
| `attributes_snapshot` | jsonb NOT NULL DEFAULT '{}' | Variation terms (`withVariantTerms`), like `order_line_items`. |
| `note` | varchar(500) NULL | Printed under the row name. |
| `base`, `line_discount`, `net`, `invoice_discount_share`, `taxable`, `tax`, `total` | bigint NOT NULL | Cached per-row results of `computeInvoice`. |

CHECK `kind = 'custom' → product_id IS NULL AND variation_id IS NULL AND variation_id_snapshot IS NULL`. The deferred position unique is the `(tenant_id, invoice_id, position)` index (no second one). A document has at most 200 lines (§3.6).

**Unavailable product rows.** A `kind = 'product'` row is **unavailable** when any of these holds: `product_id IS NULL` (hard-deleted), the product is trashed (`deleted_at IS NOT NULL`), the product is not published, or `variation_id_snapshot IS NOT NULL AND variation_id IS NULL` (the variation vanished). An unavailable row gives the shop a `product_deleted` / `unpublished` / `variation_deleted` warning and blocks the customer's pay button, exactly like sold-out stock (§7.3). The editor offers «تبدیل به ردیف دلخواه» on such a row, which turns it into a custom row (no stock) so the shop can still sell it. The order builder never writes a product-level line for a variable product, so the reservation can never hit `InventoryItemMissingError`; if it does anyway, that error maps to the same stock outcome (§4.4).

#### `sales_invoice_events` (history)

| Column | Type | Notes |
| --- | --- | --- |
| `id` | bigserial PK | |
| `invoice_id` | bigint NOT NULL | Composite FK, cascade. |
| `type` | varchar(24) | `created`, `updated`, `kind_changed`, `sent`, `resent`, `viewed`, `address_added`, `pay_started`, `pay_failed`, `pay_blocked_stock`, `paid`, `converted`, `renewed`, `link_rotated`, `reminder_sent`, `cancelled`, `duplicated_from` |
| `version` | integer NOT NULL | The document version the event belongs to. |
| `actor_kind` | varchar(10) | `member` \| `customer` \| `system` \| `ai` |
| `actor_user_id` | bigint NULL | No FK. |
| `payload` | jsonb NOT NULL | Type-specific. `sent` and `updated` carry `snapshot` (§2.4) and `changes` (a field-level summary). `pay_started` and `pay_failed` carry `attempt_id` and `gateway_code`, and `pay_failed` the `reason`; `paid` carries `gateway_code`. `pay_failed` is written once per attempt, whether it could not start or was refused or cancelled at the bank. Never the token, never a full phone number. |
| `occurred_at` | timestamptz NOT NULL | |

Index `(tenant_id, invoice_id, occurred_at DESC)`.

Expiry is not an event: the timeline renders «منقضی شد» from `expires_at` when it has passed, so no job has to write it. SMS delivery status is not an event either: the detail page reads `message_deliveries` by entity (§9.1).

#### Changes to existing tables (same migration)

- `orders`: no new column. Orders made from documents carry `created_via = 'sales_invoice'` (fits `varchar(20)`). The migration **drops and recreates `orders_created_via_check`** (`1747500000000_create_orders_table.ts`) as `CHECK (created_via IN ('checkout','admin','api','import','sales_invoice'))`; without this the first invoice order insert fails. The admin order-create OpenAPI enum for `created_via` stays as it is (members cannot create such orders by hand). The admin orders list «منبع» facet (`views/orders/list/filters.tsx` `SOURCES`) gains `sales_invoice` with the label «فاکتور». The document → order link lives on `sales_invoices.order_id` only, so the FK points one way and there is no cycle.
- `order_coupon_lines`: add `kind varchar(8) NOT NULL DEFAULT 'coupon' CHECK (kind IN ('coupon','manual'))` and `label varchar(120) NULL`. A document-level discount becomes a `manual` line (§4.3). The coupons report in `analytics_service.ts` (the two `FROM order_coupon_lines cl` queries, and the orders table's per-order coupon codes) gains `AND cl.kind = 'coupon'`. A CHECK keeps `manual` lines free of a `coupon_id`.
- `tenant_number_counters`: none; the counter kinds are code (`COUNTERS` in `tenant_numbering_service.ts` gains `proforma: { start: 1000, table: "sales_invoices", column: "proforma_number" }` and `sales_invoice: { start: 1000, table: "sales_invoices", column: "invoice_number" }`). Both columns have the `(tenant_id, number)` unique index the self-healing floor reads.

### 2.2 States and the state machine

Stored `status` holds only what needs a write. Time-based and payment-based states are **derived**, so no job races a request.

**Paying** is derived from the payment data, never from a timer: `status = 'open'` AND the linked order is `pending` AND its latest payment attempt is `initiated` or `awaiting_callback`. The engine can leave an attempt `awaiting_callback` for longer than any fixed lock (a verify that times out or answers "pending" never fails a payment, and reconcile only takes attempts older than 15 minutes, every 5 minutes), so a timer could end while the payment is still live. `pay_lock_until` survives only as a hint for the UI.

| Display state | Rule | fa label |
| --- | --- | --- |
| `draft` | `status = 'draft'` | پیش‌نویس |
| `open` | `status = 'open' AND expires_at > now() AND NOT paying` | در انتظار پرداخت |
| `paying` | `status = 'open' AND paying` | در حال پرداخت |
| `expired` | `status = 'open' AND expires_at <= now() AND NOT paying` | منقضی‌شده |
| `paid` | `status = 'paid'` (also shown when the linked order has `date_paid_at` while the listener is still catching up, §4.6) | پرداخت‌شده |
| `cancelled` | `status = 'cancelled'` | لغوشده |
| badge `refunded` | `paid` and the order's status is `refunded` | بازپرداخت‌شده |

The pure transition table lives in `apps/api/app/services/sales_invoices/invoice_rules.ts` (`transition(invoice, action, now, paying)` → `{ ok, effects } | { error }`), unit-tested like `support/ticket_rules.ts`:

| From → action | Result | Guard / effect |
| --- | --- | --- |
| (none) → create | `draft` | A proforma gets its `proforma_number`; a direct invoice gets none yet. `version = 1`. Event `created`. A draft may be saved with no phone and no customer. |
| `draft` → save | `draft` | Explicit save only (no server autosave, §6.3). Overwrites; no version bump, no event. Resolves the customer when the buyer phone is a valid mobile (§5.1). |
| `draft` → change kind | `draft` | Allowed. Switching to proforma allocates a `proforma_number` if none; switching to invoice clears it (the gap is accepted, §2.3), so «بر اساس پیش‌فاکتور» only ever names a proforma that was issued. |
| `draft` → send | `open` | Needs ≥ 1 line, `grand_total > 0`, a valid buyer phone, no unavailable rows that are not custom, and the address rule below. Resolves the customer (§5.1), mints the token, sets `expires_at = now + validity_hours` and `window_started_at = now`, snapshots the seller, allocates `invoice_number` if `kind = invoice`. Event `sent` with the v1 snapshot. |
| `draft` → delete | (row gone) | Drafts only, hard delete (cascade). Audited. |
| `open` → save (content) | `open`, `version + 1` | Refused while `paying` (409 `E_SALES_INVOICE_PAYMENT_IN_PROGRESS`). A same-content save is a no-op (`changed: false`). Event `updated` with snapshot and changes. Kind is locked once open (409 `E_SALES_INVOICE_KIND_LOCKED`). |
| `open` → resend | `open` | `last_sent_at`. SMS optional. Event `resent`. Refused while `paying` (409 `_PAYMENT_IN_PROGRESS`) and once expired (409 `E_SALES_INVOICE_NOT_SENDABLE`: renew instead, which can text the link too). |
| `open` (incl. expired) → renew | `open` | Refused while `paying`. `expires_at = now + hours`, `window_started_at = now`, `reminder_sent_at = NULL`. The token is **not** rotated. Event `renewed`. |
| `open` → rotate link | `open` | Refused while `paying`. New token; the old link answers 404. Event `link_rotated`. |
| `open` → cancel | `cancelled` | Refused while `paying`. Event `cancelled`. The link then shows «لغو شد». |
| `draft` → renew / rotate link / cancel | refused | 409 `E_SALES_INVOICE_NOT_OPEN` (a draft has no link; it is deleted, not cancelled). |
| `open` → check payment | `open` or `paid` | Only while `paying`. Calls `paymentService.reconcileAttempt(latestAttemptId)` for the shop's «بررسی پرداخت» (§6.5). A verified attempt settles the order, and the paid listener (§4.6) runs. |
| `open` → pay start (customer) | `open` + paying | §4. Refused when expired (410), draft or cancelled (409), or stale (409). While already paying, the paying check runs before expiry and version (a live attempt wins, as in the display state): same key → replay, another key → 409 `_PAYMENT_PENDING`. |
| `open` → payment verified | `paid` | A proforma becomes `kind = invoice` and gets its `invoice_number` (the `proforma_number` stays as the reference «بر اساس پیش‌فاکتور ۱۰۲۴»). The seller snapshot freezes. Events `paid` (+ `converted`). |
| `open`, order already paid (§4.6 catch-up) → save, resend, renew, rotate, cancel | refused | 409 `E_SALES_INVOICE_LOCKED`, as if `paid`. A cancelled document could never be marked paid, so a member must not cancel in this window. |
| `paid` → anything | refused | 409 `E_SALES_INVOICE_LOCKED`. Money changes go through the order's refund. |
| `cancelled` → anything but duplicate | refused | 409 `E_SALES_INVOICE_LOCKED`. |
| any → duplicate | new `draft` | Copies content and buyer; prices kept; event `duplicated_from` on the copy. |

**Address rule on send.** If `requires_address` and `address IS NULL`, sending is allowed: the customer fills the address on the pay page before paying (§7.3). The editor says so: «نشانی را مشتری هنگام پرداخت وارد می‌کند».

### 2.3 Numbering

- Two new per-tenant counters through `nextNumber()` only: `proforma` and `sales_invoice`, both starting at 1000 like orders, and independent of the order counter.
- A proforma gets its number at **create**. Gaps from deleted drafts are acceptable for an offer, and a stable number from the first moment is what a person reads out on the phone.
- An invoice number is allocated only when a document **becomes** an invoice: when a direct invoice is first sent, or when a proforma is paid. This keeps the invoice series as dense as possible. A sent direct invoice that is later cancelled still leaves a gap, and the cancelled row stays visible with its number, which is the honest record.
- Shown to people as «پیش‌فاکتور ۱۰۲۴» / «فاکتور ۱۰۰۷» (Persian digits in `fa`). A paid former proforma reads «فاکتور ۱۰۰۷ (بر اساس پیش‌فاکتور ۱۰۲۴)». The API sends raw numbers; formatting is the client's job.
- The resulting order keeps its own order number from the `order` counter. The admin order page links back: «از فاکتور ۱۰۰۷», and its invoice PDF is the document's (§8.8).
- Rejected: one shared counter for both kinds (the numbers would interleave and read as gaps). Rejected: allocating the invoice number at draft time (gaps from every abandoned draft).

### 2.4 Versions and history

- A **version** is the content the shop controls and the customer could see: buyer, the member-entered address, lines, discounts, tax switches, shipping, customer notes and kind. Settings-driven seller fields are not part of it. They are snapshotted (`seller`) but do not bump the version.
- **The customer's own address entry (`source: customer`) does not bump the version.** It writes an `address_added` event only. The address does not change the total (§3.4), so pinning the payment to a version stays correct, and the customer's next pay click does not bounce with `E_SALES_INVOICE_CHANGED`.
- `version = 1` until the first send. Draft saves overwrite in place, because a draft has no audience. Each content save of an `open` document bumps `version` and writes one `updated` event whose `payload.snapshot` is the full canonical document (the same JSON shape as `SalesInvoiceVersion`: lines, totals, buyer, address, shipping, discount, notes). Worst case is about 60 KB at 200 lines. `payload.changes` lists the changed fields, for example `{ lines: { added: 1, removed: 0, changed: 2 }, grand_total: [5491670, 5310000] }`.
- The `sent` event carries the v1 snapshot, so every version the customer could ever see is reconstructable. `GET …/versions/:version` reads it.
- "Same content" uses a canonical hash of the version payload, compared before writing. Equal means no bump, no event, no audit, and 200 `changed: false` (the repo's same-value-PATCH rule).
- **Views** come from the pay page's beacon after hydration (§5.2), never from a server-side read, because WhatsApp, Telegram and Bale fetch the link on their servers to build a preview and would otherwise mark every document «دیده‌شده». One `viewed` event per version, on the first beacon for that version. The counters (`view_count`, `last_viewed_at`) update at most once per 5 minutes per document, through one conditional `UPDATE … WHERE last_viewed_at IS NULL OR last_viewed_at < now() - interval '5 minutes'`.

### 2.5 The link token

- **Shape:** 16 bytes from `randomBytes` (128 bits), base64url, which gives **22 characters**. URL: `<storefront origin>/i/<token>`, where the origin comes from `storefrontUrlFor(shop)` (`#services/messaging/shop_urls`): the primary custom domain, else `<slug>.raayti.com`, else `STOREFRONT_URL_TEMPLATE` in spin. Short on purpose, because a Persian SMS part holds 70 characters alone and only 67 once joined (§9.1).
- **At rest:** `token_hash = sha256(token)` for lookup, and `token_ciphertext = encryption.encrypt(token)` (chacha20 keyed by `APP_KEY`, the mechanism `sms_account.ts` uses for shop SMS keys). The dashboard can then show and copy the link again, and the payment return can redirect to it (§4.7). A ciphertext that no longer decrypts (`APP_KEY` rotated) makes `GET …/link` answer 409 `E_SALES_INVOICE_LINK_UNAVAILABLE` with «لینک جدید بسازید». The hash keeps the old link working for the customer.
- **Lookup:** route param regex `^[A-Za-z0-9_-]{22}$` (anything else is 404 before SQL), then `WHERE tenant_id = :tenant AND token_hash = sha256(:token)` under RLS (the tenant comes from the shop's Host through the BFF). An unknown token, a rotated token and a draft all answer the identical 404 body.
- **Renew keeps the token.** The point of renewing is that the SMS the customer already has works again. **Rotate** is the explicit action for a link sent to the wrong number. It also clears `sms_recipient`, and so does saving another buyer phone on an open document: a renew or the reminder then goes to the current buyer phone, never again to a number the member knows is wrong. **Cancel** keeps the token, so the customer sees «لغو شد» rather than a dead link.
- Rejected: an HMAC-derived token (it would die with every `APP_KEY` rotation, and revocation would need a stored generation anyway). Rejected: storing the token in plaintext (a database read would expose every live payable link). Rejected: rotating on renew (it breaks the SMS the customer already holds).

---

## 3. Money math

### 3.1 Where it lives: new workspace package `@raayti/invoicing`

- `packages/invoicing` is pure TypeScript, built to `dist` with `tsdown` exactly like `packages/links`. Its only runtime dependency is `uqr` (approved, §8.4), and only the `@raayti/invoicing/qr` subpath imports it, so the admin's money math never bundles the encoder. It must be built because the API imports packages at runtime from `dist`; `@raayti/shared` is source-only and the API does not depend on it.
- Exports: `computeInvoice(input) → InvoiceComputation` (throws `InvoiceInputError` with `issues`), `tryComputeInvoice(input)` (the editor's non-throwing form), `validateInvoiceInput(input, { purpose: "save" | "send" }) → InvoiceIssue[]`, `INVOICE_LIMITS`, `INVOICE_STEP`, `formatQuantity(milli, locale)`, `parseQuantity(text)` (Persian digits, «٫» / «.» / «/»), `numberToPersianWords`, the types, and the `@raayti/invoicing/qr` subpath (`encodeQr`, `qrSvg`, §8.4). Field names are camelCase; the API maps them to its snake_case columns.
- Consumers: **`apps/api`** (authoritative: every write recomputes, stores the cached columns and the order mapping) and **`apps/admin`** (the editor's live totals, with no network round trip per keystroke).
- **`apps/web` does not import it.** The web rule "money is never computed here" stands: the pay page shows the API's numbers line by line.
- Rejected: `packages/shared` (source-only, so the API can't load it at runtime). Rejected: copying the math into each app (they would drift). Rejected: an API "preview" endpoint per keystroke (latency on a phone call, and load).
- ⚠ Adding a workspace package to `apps/api` and `apps/admin` `package.json` falls under the "never add a dependency without confirmation" rule. Owner question 2 (§14).

### 3.2 Rules (exact, integer only)

All arithmetic uses `bigint` internally; inputs and outputs are safe integers (asserted). `round(x)` means **round half to even to a multiple of 10 Rial** (`INVOICE_STEP`): every amount is a whole Toman, so a Toman-unit PSP can always represent it (see `psp_amount.ts` "exact or refused"). Rates are **basis points** (10 % = 1000). Quantities are **milli-units**.

For each line *i*, in `position` order:

1. `base_i = round(unit_price_i × quantity_milli_i / 1000)`
2. `line_discount_i` = percent: `round(base_i × pct_bp / 10000)` with `pct_bp ≤ 10000`; fixed: the value as entered, which must be a multiple of 10 and `≤ base_i`, else 422 `E_SALES_INVOICE_DISCOUNT_EXCEEDS` with `line`; none: 0.
3. `net_i = base_i − line_discount_i` (≥ 0)

Document level:

4. `S = Σ net_i` (the `subtotal` column).
5. Document discount `D` = percent: `round(S × pct_bp / 10000)`; fixed: the value, `≤ S` and a multiple of 10, else 422; none: 0.
6. **Allocation: discount before tax, pro rata by `net_i`, largest remainder in units of 10 Rial.** Let `U = D / 10` and `w_i = net_i / 10`. Quota `q_i = U × w_i / Σw`. Each line gets `⌊q_i⌋`, then the leftover units go one each to the largest fractional parts. Ties go to the larger `w_i`, then the lower position. `invoice_discount_share_i = units_i × 10`. Lines with `net_i = 0` get nothing. Σ shares = D exactly.
   Why: Iranian VAT is levied on the price after discount, so allocating makes each line's tax legally right. Largest remainder makes the shares reconcile to the Rial with no "rounding" line, and the order is deterministic.
7. `taxable_i = net_i − invoice_discount_share_i`
8. Tax per line, with `r = tax_enabled ? tax_rate_bp_i : 0`:
   - exclusive (`prices_include_tax = false`): `tax_i = round(taxable_i × r / 10000)`; `total_i = taxable_i + tax_i`
   - inclusive: `tax_i = taxable_i − round(taxable_i × 10000 / (10000 + r))`; `total_i = taxable_i` (the tax is extracted, never added)
9. Shipping `H = shipping_amount` (typed; a multiple of 10, ≥ 0), **not taxed** in v1.
10. `grand_total = Σ total_i + H`. The stored `tax_total = Σ tax_i`, `discount_total = D`, `line_discount_total = Σ line_discount_i`, `shipping_total = H`.

Invariants the module asserts and tests: every amount ≥ 0 and divisible by 10; Σ shares = D; exclusive: `grand_total = S − D + Σtax + H`; inclusive: `grand_total = S − D + H`; per line `taxable_i + (exclusive ? tax_i : 0) = total_i`; the result is independent of input object key order.

Decisions, each with its rejected alternative:
- Shipping is not taxable in v1. Most Iranian shops do not charge VAT on delivery; the field can become a rate later. (Rejected: taxing shipping at the default rate.)
- `prices_include_tax` is per document, defaulting from the invoice settings, which default to the shop's `tax.prices_include_tax`. Catalog prices are usually final prices, and adding 10 % on top of the site price would surprise the customer. The official-invoice format (tax on top) is one switch away. (Rejected: exclusive-only.)
- Product tax classes are ignored; every row uses the document's default rate unless overridden (0 % for exempt rows). (Rejected: the `tax_rates` engine. It is address-based and built for carts.)
- Rejected: discount after tax, which is not how VAT works. Rejected: equal split of the discount, which is wrong for mixed-value rows. Rejected: half-up rounding, which biases up over many lines; the repo already uses banker's rounding (`rounding.ts`).

### 3.3 Worked example (exclusive, VAT on)

| # | Row | Qty | Unit price (Rial) | Row discount | Rate |
| --- | --- | --- | --- | --- | --- |
| 1 | Catalog: phone case, black | 2 | 1,500,000 | 10 % | 10 % |
| 2 | Custom: «کابل تایپ‌سی (از همکار)» | 3 | 450,000 | fixed 50,000 | 10 % |
| 3 | Custom: «نصب و راه‌اندازی» | 1 | 800,000 | none | 0 % |

Document discount: fixed 100,000. Shipping: 400,000.

1. Bases: 3,000,000 / 1,350,000 / 800,000. Row discounts: 300,000 / 50,000 / 0. Nets: **2,700,000 / 1,300,000 / 800,000**, so S = 4,800,000.
2. D = 100,000 → U = 10,000 units. Weights 270,000 / 130,000 / 80,000 (Σ 480,000).
   Quotas: 5,625.000 / 2,708.333 / 1,666.667. Floors: 5,625 / 2,708 / 1,666, which sum to 9,999, so 1 unit is left over. The largest fraction (0.667, row 3) gets it.
   Shares: **56,250 / 27,080 / 16,670** (Σ 100,000 ✓).
3. Taxables: 2,643,750 / 1,272,920 / 783,330.
4. Tax:
   - Row 1: 264,375 → 26,437.5 units → half-even gives 26,438 → **264,380**.
   - Row 2: 127,292 → 12,729.2 → **127,290**.
   - Row 3: **0**.
   - Σ tax = 391,670.
5. Row totals: 2,908,130 / 1,400,210 / 783,330.
6. **grand_total = 5,091,670 + 400,000 = 5,491,670 Rial (549,167 Toman).** Cross-check: 4,800,000 − 100,000 + 391,670 + 400,000 = 5,491,670 ✓.

The same input with `prices_include_tax = true`:
- Row 1: tax = 2,643,750 − round(2,643,750 × 10000/11000) = 2,643,750 − round(2,403,409.09…) = 2,643,750 − 2,403,410 = **240,340**.
- Row 2: tax = 1,272,920 − round(1,157,200) = **115,720**.
- grand_total = 4,700,000 + 400,000 = **5,100,000**.

### 3.4 Shipping

`shipping_mode`:
- `none` (a service invoice): no address, `H = 0`.
- `amount`: a typed amount and title, default «هزینهٔ ارسال».
- `method`: the member picks one of the shop's methods (from `useShippingMethods`). Its code and title are snapshotted (`shipping_method_code`, `shipping_title`), and the amount is **prefilled** from `enumerateShippingRates` for the customer's region when the address is known, but stays editable.

The amount is always fixed by the member. The customer's address entry on the pay page **never changes the total**: a total that moves after sending would break trust and the version model. Rejected: re-pricing shipping when the customer enters an address.

### 3.5 Quantities

Product rows use whole quantities, because stock is integer. Custom rows allow up to 3 decimals («۲٫۵ متر»), shown with `formatQuantity`. The editor's quantity field accepts Persian digits and «٫» or «.» as the decimal separator.

### 3.6 Limits (`INVOICE_LIMITS`; API 422 codes in parentheses)

- Lines: 1–200 (`E_SALES_INVOICE_EMPTY`, `E_SALES_INVOICE_LINE_LIMIT`)
- `unit_price`: 0–10¹² Rial
- Quantity: 0.001–1,000,000
- Percent: 0–100 %
- `grand_total`: ≤ 10¹⁴ Rial (`E_SALES_INVOICE_TOTAL_TOO_LARGE`)
- Sending or paying needs `grand_total > 0` (`E_SALES_INVOICE_TOTAL_ZERO`)
- Fixed discounts and shipping: 0–10¹⁴ Rial. A single line's base and the subtotal are held to the same 10¹⁴ (`E_SALES_INVOICE_TOTAL_TOO_LARGE`), so every intermediate amount stays a safe JavaScript integer.
- Name: 1–255. Note ≤ 500. Unit ≤ 24. Address lines ≤ 255 (the order's columns).
- A catalog price or shipping rate that is not a whole Toman is rounded to the nearest one when it prefills a row or the shipping cost (`wholeTomanPrice`); `catalog_price` keeps the real one. A typed amount is refused, never rounded.
- Every money input must be a multiple of 10 Rial. The admin's `MoneyInput` edits in Toman, so it always is.

The range and shape codes the package adds (each issue carries `field`, `line` for a row field, and `min` / `max` when a bound was broken): `E_SALES_INVOICE_INVALID_NUMBER` (not a safe integer, or an unknown `kind`), `E_SALES_INVOICE_OUT_OF_RANGE`, `E_SALES_INVOICE_AMOUNT_STEP` (money off the 10-Rial grid), `E_SALES_INVOICE_QUANTITY_FRACTION` (a product row's quantity is not whole), `E_SALES_INVOICE_TEXT_LENGTH` (name, unit, note; counted in code points like `varchar`), and `E_SALES_INVOICE_DISCOUNT_EXCEEDS` (a fixed discount above its base, `line` set for a row). Validation for `save` lets a draft hold no lines and a zero total; a document with no lines applies no document discount, so a fixed one left over from deleted rows never reads as `E_SALES_INVOICE_DISCOUNT_EXCEEDS`. `send` adds `E_SALES_INVOICE_EMPTY` (reported even next to other issues) and `E_SALES_INVOICE_TOTAL_ZERO`. A `none` discount must carry `value = 0` (`E_SALES_INVOICE_OUT_OF_RANGE` otherwise), so the stored `discount_value` always matches the applied math.

The gateway's own minimum (ZarinPal's 1,000 Toman) surfaces as the engine's init error, translated.

---

## 4. Conversion to an order on payment

### 4.1 When the order is created

**At the pay click, and reused across retries: one order per document.** The checkout engine needs an order to pay against. `PaymentService.init` locks `order.grand_total` on the attempt, and callback, verify, reconcile and refund are all keyed on `order_id`. The state machine reserves stock on `draft → pending` and releases it on `pending → failed`. Building the order at the click lets the document ride all of that unchanged. "Stock only when paid" holds in the sense the owner meant: nothing is held while the document sits unpaid, and the only hold is while a payment attempt is live (normally the minutes a customer spends on the PSP page, until the engine settles it), which prevents overselling the last unit to two buyers.

Rejected:
- Creating the order only after payment success. That means a payment engine with no order: attempts, callbacks, reconcile and refunds are all `order_id`-keyed, so it would be a large refactor of money code.
- A new order per attempt. Failed orders would pile up and burn order numbers.

### 4.2 Keeping unpaid document orders out of sight

The predicate lives in one place, `#services/orders/listed_orders`: `ORDER_LISTED_SQL` for raw SQL and `Order.query().apply(listedOrders)` for Lucid.

```sql
NOT (orders.created_via = 'sales_invoice' AND orders.date_paid_at IS NULL)
```

It must apply to every query that lists, counts or summarises orders. The surfaces known today (slice S5 owns all of them, each with a test):
- `admin/orders_controller#index|counts|batch`, and MCP `admin.orders.index|counts` (same controller)
- the order export (`order_export`) and the MCP data export (`services/ai/export.ts`)
- the customer detail's orders tab and timeline, `customer_stats_service`, the customer card on the order page (`order_edit_controller.ts` stats query), `controllers/admin/{customer_status,customer_actions,insights_regional}_controller.ts`
- `account/orders_controller` and `services/account/order_tabs.ts` (the shopper's «سفارش‌های من»)
- `dashboard_service` (its pending / failed tiles) and `services/accounts/staff_shops_summary.ts` (the shop switcher's placed and pending counts)
- `services/support/{linked_refs,ticket_context}.ts` (orders a ticket can link to)
- the `orders_count` in `GET customer-match` (§5.1)

**A checklist will rot, so a lint rule enforces it.** New rule `raayti/orders-listed-scope` in `toolings/lint`, scoped to `apps/api/app/{controllers,services}/**`: any query that starts from `Order.query()` or SQL text containing `FROM orders` / `JOIN orders` must also reference `listedOrders` or `ORDER_LISTED_SQL` (in the same statement, or in the same function when the query is stored in a variable first), or carry a suppression with a reason (for example the payment engine, the state machine, the paid listener, single-order lookups by id or key). The rule ships at `error` with the existing call sites either fixed or suppressed with reasons in the same slice. A Japa `visibility.spec.ts` backs it with behaviour: one unpaid document order exists, and every surface above returns the same rows and counts as without it.

Also:
- `PayLinkController.pay` and `POST /payment/init` refuse `created_via = 'sales_invoice'` with 409 `E_ORDER_NOT_PAYABLE`. The document link is the only way to pay it.
- `order:placed` listeners in `start/events.ts` (the bell `order.placed`, `orderNotifications.placed`) return early for `created_via = 'sales_invoice'`. Placing it is not a sale yet, and the shopper's `order_placed` SMS would duplicate the document SMS.
- **The owners' «سفارش جدید» email (`owner_new_order`) is intended, but at payment, not at placement.** `orderNotifications.placed` sends it today; that part moves into a helper `notifyOwnersNewOrder(order)` that `placed` keeps calling, and the paid listener (§4.6) calls for document orders. A paid document is a new order for the owner.
- `order:status_changed` to `processing` (paid) keeps the standard «پرداخت شما دریافت شد» SMS. The bell gets `sales_invoice.paid` instead of `order.placed` (§10).
- Analytics needs no change for paid orders: they are `processing` or `completed`, not `placed_by_staff`, so they count as sales, which is right. `placed_by_staff` stays **false**: that flag marks staff test checkouts on a storefront device, and a document sale is a real sale.

### 4.3 Mapping onto the order (no recomputation drift)

`SalesInvoiceOrderBuilder.build(invoice, trx)` writes the order from the stored `computeInvoice` result. It writes, it never recomputes.

**The rule: follow checkout's line meaning.** Every order path today (`order_factory.ts`, the admin order create) writes lines as `subtotal = total = price × qty` gross, `subtotal_tax = total_tax = 0`, and keeps tax only on the order header. The refund dialog values a unit at `line.total / quantity`, the print view shows `quantity × unitPrice` beside `line.total`, and top products and top categories sum `line.total`. So a document line's `total` is **what the customer pays for that row, VAT included, before the document discount**, and the document discount sits on a separate coupon line, exactly like a checkout coupon.

Per document line *i* (from §3.2), with `paid_i = exclusive ? net_i + tax_i : net_i`:

| Order field | Value |
| --- | --- |
| `orders.status` | `draft`, then the state machine moves it to `pending` |
| `order_number` | `nextNumber("order")` once (reused on retries) |
| `customer_id`, `billing_email` | document's customer; `null` |
| `created_via` | `'sales_invoice'` |
| `currency`, `currency_display` | document's |
| `prices_include_tax` | **always `true`**: every line amount below includes VAT, whatever the document's own mode |
| `customer_note` | `notes_customer` |
| billing address | the buyer (name + phone; country IR) through `OrderFinalizer.snapshotAddress`-style code, with `order_address_iran_extensions` from the buyer legal fields when present |
| shipping address | the document `address` (when `requires_address`) |
| `order_line_items`, whole quantity `q` | `product_id` / `variation_id` (NULL for custom rows), `name_snapshot = name`, `sku_snapshot`, `quantity = q`, `price_snapshot` = the VAT-inclusive unit price before the row discount (inclusive: `unit_price`; exclusive: `unit_price + round(unit_price × r / 10000)`), `subtotal = price_snapshot × q`, `total = paid_i`, `subtotal_tax = total_tax = 0` |
| `order_line_items`, fractional (custom only) | `quantity = 1`, `price_snapshot = subtotal = total = paid_i`, `name_snapshot = "<name> (<qty> <unit>)"`, `subtotal_tax = total_tax = 0` |
| every line | `tax_class_id_snapshot = NULL`. `attributes_snapshot = { …variation terms, source: "sales_invoice", unit, quantity_milli, unit_price, line_discount, tax_rate_bp, tax, note }` (per-row tax is kept here and in `order_line_item_taxes`, never in `total_tax`) |
| `order_line_item_taxes` | one row per taxed line: `tax_rate_id = NULL`, `tax_amount = tax_i` |
| `order_coupon_lines` | when `D > 0`: one `kind = 'manual'` row, `coupon_id NULL`, `code_snapshot = label = «تخفیف فاکتور»`, `discount = D`, `discount_tax = 0` |
| `order_shipping_lines` | when `H > 0` or mode ≠ none: `method_code_snapshot = shipping_method_code ?? 'sales_invoice'`, `title_snapshot = shipping_title`, `total = H`, `total_tax = 0` |
| `order_tax_lines` | one row per distinct rate: `rate_code_snapshot = 'sales-invoice-vat-<bp>'`, `label_snapshot = «مالیات بر ارزش افزوده ۱۰٪»`, `rate_percent_snapshot = bp/100`, `tax_total = Σ`, `shipping_tax_total = 0` (`tax_rate_id_snapshot` NULL) |
| order totals | `items_total = Σ line.total`, `items_tax_total = 0`, `tax_total = Σ tax_i` (header only, as checkout does), `shipping_total = H`, `discount_total = D`, `fees_* = 0`, `discount_tax_total = 0`, `grand_total = invoice.grand_total` |

Why this reconciles:
- Exclusive: Σ(net_i + tax_i) − D + H = S + Σtax − D + H = grand_total ✓
- Inclusive: Σnet_i − D + H = S − D + H = grand_total ✓
- `AdminOrderEditController.calculateTotals` computes `grand = Σline.total + shipping + fees + (Σline.total_tax + shipping_tax + fees_tax − discount_tax) − Σcoupon.discount`. With `total_tax = 0` on every line that is Σline.total + H − D, the same number. The recalculate endpoint has **no status guard** (only line-item writes call `assertItemsEditable`), so this matters: a recalculation keeps `grand_total` and, as for checkout orders, resets the header `tax_total` to 0. That header reset is existing behaviour for every order, not new.
- A refund of `k` units of a row returns `k × round(line.total / q)`, VAT included, capped at what is left, so the customer is not short the VAT. The print view reads `q × price_snapshot` beside `line.total`, and the gap is exactly the row discount.

The builder **asserts** `order.grand_total === invoice.grand_total` before commit; on a mismatch it throws (500) and sends a Sentry error, and never creates a mismatched payable order.

Note: no production path writes `order_tax_lines` or `order_line_item_taxes` today (only the dev importer and the bulk dev seeder do), so the taxes-by-rate report will show document orders only, with checkout orders contributing to the header `tax_total` alone. This is correct data, not a regression; the report's empty-state copy should not claim "no tax collected" when header totals exist.

Minimal changes to existing code: the `created_via` CHECK, the `order_coupon_lines.kind` column plus the coupons-report filter, `created_via = 'sales_invoice'` handling (§4.2), the `notifyOwnersNewOrder` split, and the return-URL hook (§4.7). Nothing in the state machine, the finalizer or the payment engine's money path changes.

### 4.4 The pay request, step by step

`POST /api/v1/storefront/sales-invoices/:token/pay` with body `{ payment_gateway_id, expected_version }` and header `Idempotency-Key` (the BFF mints one per page view and pay button). **No `middleware.idempotency()`:** that middleware is built for checkout submit (it looks up `orders.idempotency_key` and replays an `OrderTransformer.forDetail()` body, which is the wrong shape here and would leak order internals). `PaymentService.init`'s replay on `(order_id, idempotency_key)` covers double clicks.

**Every outcome that must persist answers 2xx.** Each tenant request runs in one transaction, and `tenant_context_middleware` rolls it back on any 4xx or 5xx. `withTenantTransaction` runs on that same transaction, and opening a second one would make the request wait for a second pool connection, which `apps/api/AGENTS.md` forbids. So a refusal that writes nothing may be 4xx, but the stock block and the init failure (which write events, a bell and the failed attempt) answer **200** with an `outcome`, and the request transaction commits.

`PublicSalesInvoicePayResult` is a union on `outcome`:
- `{ outcome: "redirect", redirect_url }`
- `{ outcome: "stock_blocked", lines: [{ line_id, name }] }`
- `{ outcome: "init_failed", reason }` (the engine's reason code; the page translates it with `payments.reasons.*`)

Steps, all on the request transaction:

1. Validate the gateway: enabled, live, **redirect-capable** (`adapter.capabilities.redirect`; COD and bank transfer are refused with 422 `E_PAYMENT_GATEWAY_INVALID`). It runs after steps 2 to 4, so a paid, expired or changed document says so whatever gateway the page sent.
2. `SELECT … FROM sales_invoices WHERE token_hash = … FOR UPDATE`.
3. Checks, in order (nothing has been written yet, so the refusals may be 4xx):
   - `status = 'paid'` → 409 `E_SALES_INVOICE_PAID`
   - `draft` or `cancelled` → 409 `E_SALES_INVOICE_NOT_PAYABLE`
   - `expires_at <= now()` → 410 `E_SALES_INVOICE_EXPIRED`
   - `expected_version ≠ version` → 409 `E_SALES_INVOICE_CHANGED` + `version` (the page reloads and shows the new version; the customer never pays for something they didn't see)
   - `requires_address AND address IS NULL` → 422 `E_SALES_INVOICE_ADDRESS_REQUIRED`
   - `grand_total = 0` → 422
   - an unavailable product row (§2.1) → 200 `stock_blocked` (with the event and bell of step 6)
4. **Paying check** (§2.2): if paying, and the live attempt's `idempotency_key` equals this request's key, replay its redirect (`outcome: "redirect"`), read without locking the order or the attempt: a callback holds both while it waits for the document. With another key → 409 `E_SALES_INVOICE_PAYMENT_PENDING` + `retry_after` (seconds). `invoice_rules.transition` runs this check right after the status checks and before expiry, version, address and total: an attempt that went live in time keeps answering as paying after `expires_at`, and edits are refused while paying, so the version cannot have moved.
5. **Savepoint** (`withSavepoint` in `#services/savepoint`: `SAVEPOINT` / `ROLLBACK TO` on the request transaction itself. A nested Lucid transaction would move the models onto a second transaction object and fire their after-commit hooks at `RELEASE`, before anything is committed): everything in this step rolls back as a unit on a stock failure, while the outer transaction survives.
   - No order → build (§4.3) as `draft`, then `draft → pending`.
   - Order exists with `order_version ≠ version`: if it is `pending` (no live attempt, since step 4 passed), first `pending → failed` through the state machine so its reservation is released (reserve and release are keyed on the line quantities, so deleting the lines of a pending order would leak stock). Then delete its line, coupon, shipping and tax rows, rebuild in place, reset `order.created_at = now()` (reports window on `created_at`, so the sale must not be dated to an earlier failed attempt), and `failed → pending`.
   - Order exists with the current version: `failed → pending` (or keep `pending`).
   - Order already paid → leave the savepoint and answer 409 `E_SALES_INVOICE_PAID`. The listener lagged; the view already shows paid.
   - A member cancelled or deleted the hidden order → a new order is built. A member moved it on unpaid (`on_hold`, or fulfilled by hand) → 409 `E_SALES_INVOICE_NOT_PAYABLE`.
   - The `→ pending` transition runs `reserve_stock` and locks the `inventory_items` rows `FOR UPDATE`. `InsufficientStockError` **and** `InventoryItemMissingError` both roll the savepoint back and become `stock_blocked`: on the outer transaction write a `pay_blocked_stock` event and the `sales_invoice.stock_blocked` bell (§10), then answer 200.
6. Set `pay_lock_until = now() + 20 min` (hint only).
7. `paymentService.init(order, gatewayId, key)` (the attempt key is a hash of the document id and the page's `Idempotency-Key`, plus the order id and a try number: the page keeps its key after a failed payment, and the engine would otherwise replay the dead attempt), still on the request transaction, as checkout and `PayLinkController` do. **The PSP HTTP call runs while this request holds the document row lock and the `inventory_items` locks**, exactly as checkout submit already does; the PSP client's timeouts bound it. Then event `pay_started`, which names the attempt.
   - Success → 200 `{ outcome: "redirect", redirect_url }`.
   - Init error (the engine has already marked the attempt `failed`; it never fails the order itself) → `pending → failed` (releases stock), clear `pay_lock_until`, event `pay_failed` with the reason, then 200 `{ outcome: "init_failed", reason }`. Answering 502 here would roll back the failed attempt, the event and the stock release.

Rejected: writing the failure rows on `postgres_admin` (as the OTP attempt counter does). It works, but it puts tenant rows on the BYPASSRLS connection and splits one business event across two commits; the 2xx outcome keeps one transaction.

### 4.5 Idempotency and races

| Race | Outcome |
| --- | --- |
| Double click / two requests, same key | The document row lock serializes them; the second replays the attempt (`PaymentService.init` is idempotent on `(order_id, idempotency_key)`, and step 4 replays a live attempt with the same key). |
| Two tabs or two devices (different keys) | The second gets 409 `E_SALES_INVOICE_PAYMENT_PENDING` while an attempt is live. The page shows «پرداخت قبلی در حال بررسی است» and polls the view every 10 s. |
| Customer cancels on the PSP page | The callback marks the attempt `cancelled` → order `pending → failed` (stock released). Paying is now false, so the customer can retry at once. |
| Tab closed on the PSP page | The attempt stays `awaiting_callback`. `payments:reconcile` (cron `*/5`, takes attempts older than 15 min) settles it. Until it does, the document is paying: the customer's second click gets the pending notice and the shop cannot edit, cancel, renew or rotate. |
| PSP answers "pending" or times out for a long time | The engine keeps the attempt `awaiting_callback` with no limit (a verify that times out never fails a payment). The document stays paying for as long. The detail page shows «مشتری در حال پرداخت است» and offers **«بررسی پرداخت»**, which runs `reconcileAttempt` now. A long-stuck attempt is already the engine's stranded-order signal (`recordStrandedOrders`). |
| Callback twice / webhook + callback | Already handled by the engine's ledger (`webhook_idempotency_service`) and the `FOR UPDATE` on attempt and order. |
| Shop edits, cancels, renews or rotates during payment | Refused while paying (409 `E_SALES_INVOICE_PAYMENT_IN_PROGRESS`); the editor shows the reason in the disabled button's tooltip. Once paying ends (failure, cancel, or settled), editing works and the next pay click rebuilds the order (§4.4 step 5). |
| A late verify after a long-stuck attempt | Cannot meet edited lines: paying is derived from the attempt itself, so no edit or cancel could have happened while it was live. The order still holds the version the customer paid for. |
| Payment succeeds after `expires_at` | Honoured. Expiry is checked at the click, the amount was locked then, and the customer acted in time. |
| A PSP that captures after the engine marked the attempt failed | The engine's existing "attempt_closed" case: the order stays failed, Sentry fires, and the refund is manual. Documented, not new. |
| Product sold out or trashed between send and click | The pay click answers `stock_blocked`. Between click and success, stock is reserved, so nothing can oversell. |
| Version pinning | The order carries `order_version`, and the attempt amount is locked from `order.grand_total`, which was built from that version. Edits are refused while an attempt is live, so a payment always pays exactly the version the customer saw. |

### 4.6 On payment success

The engine moves the order `pending → processing` and emits `order:status_changed`. A listener (`start/events.ts`, guarded, idempotent) calls `SalesInvoiceService.markPaid(orderId)`:
- lock the document row
- if already paid, no-op
- otherwise `status = paid`, `paid_at = order.date_paid_at`
- set `order.created_at = order.date_paid_at`, so reports date the sale to the payment
- a proforma becomes `kind = invoice` with `invoice_number = nextNumber("sales_invoice")`
- freeze `seller`, clear `pay_lock_until`
- `notifyOwnersNewOrder(order)` (§4.2)
- events `paid` (+ `converted`), audit `sales_invoice.paid` (system actor), bell `sales_invoice.paid`

Listener failure cannot lose a payment. The public view and the admin detail derive `paid` from `order.date_paid_at`, and the sweep (§9.3) repairs any `open` document whose order is paid within 5 minutes.

### 4.7 Return from the PSP

`PaymentService.shopperRedirect` gains a resolver hook: `paymentReturnResolvers.get(order.createdVia)?.(order, attempt)`. The `sales_invoice` resolver decrypts the token and returns `<storefront origin>/i/<token>?payment=success|failed|pending&reason=<code>`. Without it, the shopper would land on `/checkout/success?order_key=…`, the order-centric success page, whose «پرداخت دوباره» would bypass the document. If decryption fails, the resolver falls back to the shop's normal return URLs with `order_key` (the page there says «پرداخت ثبت شد»). The generic path is untouched for every other order.

---

## 5. API

Route files: `start/routes/admin_sales_invoices.ts` (admin) and `start/routes/storefront_sales_invoices.ts` (public), imported from `start/routes.ts`. The new capability is **`sales_invoices.manage`: min `staff`** in `CAPABILITY_MIN_ROLE` (`authz/capabilities.ts`). Settings writes use the existing **`settings.manage`** (admin). Every admin write has the `admin_writes` limiter. Controllers are one-liners over `#services/sales_invoices/*`, and responses go through `SalesInvoiceTransformer` (`forList`, `forDetail`, `forPublic`). Lists use TableView (`app/table_views/admin/sales_invoices.ts`).

### 5.1 Admin endpoints (`/api/v1/admin/sales-invoices`)

| Method + path | Gate | Body / query | 2xx response | Errors |
| --- | --- | --- | --- | --- |
| `GET /` | `sales_invoices.manage` | TableView grammar + `tab=all\|draft\|open\|expired\|paid\|cancelled`, `q` (number with Persian digits, name, phone digits); filterable: `kind`, `customer_id`, `created_by_user_id`, `created_via`, `created_at`, `expires_at`, `grand_total`; sortable: `created_at`, `expires_at`, `grand_total`, `number` | `SalesInvoiceListResponse` (`data: SalesInvoiceSummary[]` with a `paying` boolean per row, `meta: PaginationMeta`) | 422 validation |
| `GET /counts` | same | the list's `filter[]` | `SalesInvoiceCounts` (one per tab) | |
| `POST /` | same | `SalesInvoiceWriteRequest`: `client_ref`, `kind`, optional `customer_id` **or** `buyer` (`phone`, names, legal fields), `address`, `lines: SalesInvoiceLineInput[]`, `discount`, `shipping`, `tax_enabled`, `prices_include_tax`, `validity_hours`, `reminder_enabled`, notes | 201 `SalesInvoiceResponse` (`data: SalesInvoice`); a replayed `client_ref` answers 200 with the same row | 422 `E_SALES_INVOICE_*` (limits, discount, a malformed phone `E_SALES_INVOICE_PHONE_INVALID`, `E_SALES_INVOICE_PRODUCT_NOT_FOUND` for an unknown or foreign product, `E_SALES_INVOICE_REGION_NOT_FOUND` for a region outside the address's country, `E_SALES_INVOICE_QUANTITY_FRACTION`) |
| `GET /customer-match?phone=` | same | Iranian mobile in any digits | `SalesInvoiceCustomerMatch` (`{ customer: { id, name, orders_count, last_order_at } \| null }`; `orders_count` uses `listedOrders`) | 422 bad phone |
| `GET /:id` | same | | `SalesInvoiceResponse`: lines, totals, buyer, address (plus `region`, the province by name, here and in `/versions/:version`), `state` (derived), `link: SalesInvoiceLinkState` (`{ minted, expires_at, rotatable }`, **no URL**), `warnings: SalesInvoiceWarning[]` (`out_of_stock`, `insufficient_stock`, `product_deleted`, `variation_deleted`, `unpublished`, `price_changed` per line, plus `no_gateway`, `sms_unavailable`), `order` (`{ id, number, status }` or null), `payment` (latest attempt `{ status, reason, gateway_code }` or null), `last_sms` (read from `message_deliveries` by entity, recipient masked), `sms_preview` (the link SMS as it would go out now with a placeholder token of the real length, plus its encoding, character and part count, for the send sheet; `null` once paid or cancelled), `view` stats, `created_by` (display name) | 404 `E_SALES_INVOICE_NOT_FOUND` |
| `PUT /:id` | same | `SalesInvoiceWriteRequest` + `expected_version` (open only) or `expected_updated_at` (sent by an editor that started from a draft, whose version never moves) | `SalesInvoiceResponse` + `changed` | 409 `E_SALES_INVOICE_VERSION_CONFLICT` (+`version`), `_LOCKED`, `_PAYMENT_IN_PROGRESS`, `_KIND_LOCKED`; 422 as POST, and an open document is checked with the send rules (`_EMPTY`, `_TOTAL_ZERO`, `_PHONE_REQUIRED`), because its customer can open the link at any moment. A field left out keeps its stored value; `lines`, when sent, is the whole list (row ids change on every save; a row sending a stored product row's `id` keeps that row's catalog snapshot). `notes_internal`, `validity_hours` and `reminder_enabled` are written without a version or event |
| `DELETE /:id` | same | | 204 | 409 `E_SALES_INVOICE_NOT_DRAFT` |
| `POST /:id/send` | same + `consumeSendBudget` (5/h per document, 60/h per member; taken inside the service once the send is permitted, so refused requests do not count) | `SalesInvoiceSendRequest` `{ sms: boolean, phone? (defaults to buyer phone), validity_hours? (first send only), save_buyer_profile? (default true; first send only, the «ذخیره در پروفایل مشتری» switch) }` | `SalesInvoiceSendResult` `{ data: SalesInvoice, link: SalesInvoiceLink, sms: { delivery_id, status } \| { status: "skipped" \| "unavailable", reason } }` | 409 `E_SALES_INVOICE_NOT_SENDABLE`, `_PAYMENT_IN_PROGRESS`; 422 `_EMPTY`, `_TOTAL_ZERO`, `_PHONE_REQUIRED`, `_LINE_UNAVAILABLE`; 429 |
| `POST /:id/renew` | same + `consumeSendBudget` (shared with send, because a renew can text the link too) | `{ validity_hours, sms?: boolean }` | `SalesInvoiceSendResult` | 409 `_NOT_OPEN`, `_LOCKED`, `_PAYMENT_IN_PROGRESS`; 429 |
| `POST /:id/rotate-link` | same | | `SalesInvoiceSendResult` (new link, no SMS) | 409 `_LOCKED`, `_PAYMENT_IN_PROGRESS` |
| `POST /:id/cancel` | same | `{ reason? }` | `SalesInvoiceResponse` | 409 `_LOCKED`, `_PAYMENT_IN_PROGRESS` |
| `POST /:id/check-payment` | same + `admin_writes` | | `SalesInvoiceResponse` (after `reconcileAttempt`) | 409 `E_SALES_INVOICE_NOT_PAYING` |
| `POST /:id/duplicate` | same | | 201 `SalesInvoiceResponse` (new draft) | |
| `GET /:id/link` | same | | `SalesInvoiceLink` `{ url, expires_at, share: SalesInvoiceShareTexts }` | 409 `_LINK_UNAVAILABLE`; 404 before first send |
| `GET /:id/events` | same | `page`, `limit` | `SalesInvoiceEventList` (`data: SalesInvoiceEvent[]`, actor names through `ActorDirectory`) | |
| `GET /:id/versions/:version` | same | | `SalesInvoiceVersionResponse` | 404 |
| `GET /:id/pdf` | same + `salesInvoicePdfDashboardLimiter` (80/10 min per IP) and 400 renders/h per shop, because the export sheet previews; counted apart from the link's (§5.2) | `?version=` optional | `application/pdf` (drafts watermarked «پیش‌نویس») | 503 `E_PDF_UNAVAILABLE` |
| `GET /api/v1/admin/settings/sales-invoices` | `sales_invoices.manage` (the editor needs the defaults) | | `SalesInvoiceSettingsResponse` (plus `sms_available`, which the send sheet's «ارسال پیامک» switch reads) | |
| `PATCH /api/v1/admin/settings/sales-invoices` | `settings.manage` | `SalesInvoiceSettingsUpdate` (partial; media ids must belong to the shop; same value → `changed: false`) | `SalesInvoiceSettingsResponse` | 422 `E_SALES_INVOICE_SETTINGS_INVALID` (+`field`), `E_MEDIA_NOT_FOUND` |

The admin order detail (`OrderTransformer` admin detail) gains `sales_invoice: { id, kind, number } | null` (one lookup on `sales_invoices.order_id`), so the order page can link back and route its print action (§6.1).

**Customer resolution (`SalesInvoiceCustomers.resolve`).** Runs on an explicit save of a draft (when the buyer phone is a valid mobile) and on send. Never on a keystroke and never for an AI grant (§5.5).
- Normalise exactly as customers are stored: `toE164(normalizeIranianMobile(x))` from `#services/messaging/phone`, giving `+98912…`. (Matching on `09…` would miss every stored customer and create duplicates.)
- Take `pg_advisory_xact_lock(hashtext('sales-invoice-customer:' || tenant || ':' || phone))`.
- Pick, in order: the live customer with that phone linked to a shopper user (`user_id IS NOT NULL`); else the oldest live guest customer with that phone; else create a guest customer (`acquisition_channel = 'sales_invoice'`, `CacheInvalidation.customerChanged`) and set `customer_created_here = true`.
- Names on an existing customer fill empty fields only, never overwrite. A customer this document created (`customer_created_here` and not yet sent) is renamed by each later save, so a name corrected mid-call does not leave the first spelling behind. After send, it follows the fill-empty rule like any other customer.
- Buyer legal fields prefill from `customer_iran_profiles`, and the editor's «ذخیره در پروفایل مشتری» (default on) writes them back on send.
- **OTP sign-in adopts the guest.** `phone_account_service.ensureCustomer` today looks up by `user_id` only, and `claimGuestOrders` claims only orders with no `customer_id`; a buyer who later signs in would get a second customer and never see the document's order in «سفارش‌های من». `ensureCustomer` therefore adopts a live guest customer (`user_id IS NULL`) with the verified E.164 phone (oldest first, under the same advisory lock) by setting its `user_id`, before it would create one. Tests cover both paths (an invoice customer adopted on OTP; the paid order visible in the account).

Audit (`recordAudit`, `entity_kind: sales_invoice`): `sales_invoice.create|update|delete|send|resend|renew|rotate_link|cancel|check_payment|duplicate|paid` (payloads carry ids, versions, totals; never the token or a full phone), and `sales_invoice_settings.update`.

### 5.2 Public storefront endpoints (`/api/v1/storefront/sales-invoices/:token`)

Every response is `Cache-Control: private, no-store` with `X-Robots-Tag: noindex`. The tenant comes from the BFF's `X-Raayti-Tenant`. **Caddy answers 404 for `/api/v1/storefront/sales-invoices/*` on the public `api.` host**: add the path to the `@beacons`-style matcher next to line 295 of `deploy/caddy/Caddyfile`. Only the shop's web server calls these, over `api:3333`.

**Client IP.** The per-IP limiters below need the shopper's IP, but the storefront's `apiServer()` forwards none today (only `composer/runtime/bff.ts` does). These calls forward the edge's `X-Real-IP` (Caddy overwrites it on every request; the raw `X-Forwarded-For` is never passed on), reusing the helper in `bff.ts`, with a web unit test. Without it every limiter would key on the web container's address.

| Method + path | Limiter | Body | 2xx | Errors |
| --- | --- | --- | --- | --- |
| `GET /` | `salesInvoicePublicLimiter` (60/min/IP; unknown-token 404s count double) | | `PublicSalesInvoiceResponse`: `PublicSalesInvoice` (kind, numbers, display state, version, dates, `server_time`, buyer **name + masked phone**, address, a person's national code masked to its last 4, company legal ids as entered, lines `PublicSalesInvoiceLine` with `issue: unavailable\|null`, totals, shipping title, `notes_customer`, seller snapshot, `payment_methods: PublicPaymentMethod[]` (enabled redirect gateways: id, code, title), `shop_contact` (phone, from the shop's footer / general contact), `last_payment` (`{ status, reason }` of the latest attempt, for the return banner), `order_number` when paid, `pdf_available`). Writes nothing. | 404 `E_SALES_INVOICE_NOT_FOUND` |
| `POST /view` | 30/10 min per token | `{ version }` | 204. Ignored (still 204) when the forwarded `User-Agent` is a known bot or link-preview fetcher (`isBotUserAgent` list, extended with `WhatsApp`, `TelegramBot`, Bale's fetcher, `facebookexternalhit`). | 404 |
| `POST /address` | 10/10 min per token | `PublicSalesInvoiceAddressRequest` (order-address shape; the storefront address rules) | `PublicSalesInvoiceResponse` (the version is unchanged, §2.4) | 409 `E_SALES_INVOICE_ADDRESS_LOCKED` (an address already exists: **fill once**, §11), `_NOT_PAYABLE`; 422 validation |
| `POST /pay` | `salesInvoicePayLimiter` (10/10 min per token, 20/10 min per IP) | `PublicSalesInvoicePayRequest` `{ payment_gateway_id, expected_version }` + `Idempotency-Key` header | `PublicSalesInvoicePayResult` (`outcome` union, §4.4) | §4.4 refusal codes |
| `GET /pdf` | `salesInvoicePdfIpLimiter` (10/10 min per IP), and 120 renders/h per shop, consumed just before a render: an unknown link or an outage costs the shop nothing | | `application/pdf`, `Content-Disposition: attachment; filename="proforma-1024.pdf"` | 404; 503 `E_PDF_UNAVAILABLE` |

`server_time` lets the page's countdown run without the bazaar server reading the clock (`raayti/no-render-clock`). This path is **not** in `LAZY_TENANT_PATHS`, so it gets a normal request transaction.

### 5.3 Web BFF (`apps/web`)

- `lib/data.ts`: `getSalesInvoice(token)`, a request-time loader that is never `'use cache'` and never public-cached, forwarding the client IP.
- `src/actions/sales-invoice.ts`: `saveSalesInvoiceAddress(token, form)`, `paySalesInvoice(token, { gatewayId, expectedVersion, idempotencyKey })` (returns the `outcome` union or an `errors.*`-mapped failure), and `recordSalesInvoiceView(token, version)`, which the page calls once from a client effect after hydration and which forwards the request's `User-Agent` and IP.
- `app/api/invoice/[token]/pdf/route.ts`: a GET route handler that streams the API's PDF body. Same-origin, so the browser never sees the API.

### 5.4 OpenAPI components (`docs/api/reference/openapi/common/components/schemas/`)

`SalesInvoice`, `SalesInvoiceSummary`, `SalesInvoiceLine`, `SalesInvoiceLineInput`, `SalesInvoiceTotals`, `SalesInvoiceBuyer`, `SalesInvoiceAddress`, `SalesInvoiceShipping`, `SalesInvoiceDiscount`, `SalesInvoiceState` (enum), `SalesInvoiceWarning`, `SalesInvoicePayment`, `SalesInvoiceLinkState`, `SalesInvoiceLink`, `SalesInvoiceShareTexts`, `SalesInvoiceSmsResult`, `SalesInvoiceEvent`, `SalesInvoiceVersion`, `SalesInvoiceCounts`, `SalesInvoiceCustomerMatch`, `SalesInvoiceSeller`, `SalesInvoiceSettings`, `SalesInvoiceSettingsUpdate`, `SalesInvoiceWriteRequest`, `SalesInvoiceSendRequest`, `SalesInvoiceSendResult`, `SalesInvoiceRenewRequest`, `SalesInvoiceOrderRef` (the order detail's `sales_invoice`), `PublicSalesInvoice`, `PublicSalesInvoiceLine`, `PublicSalesInvoiceAddressRequest`, `PublicSalesInvoiceViewRequest`, `PublicSalesInvoicePayRequest`, `PublicSalesInvoicePayResult` (a `oneOf` on `outcome`), and `PublicPaymentMethod` (reuse it if `storefront.payment_methods.index` already names one). The response envelopes are `…Response` / `…ListResponse` wrappers. Paths go in `admin/paths/sales_invoices/*.yaml` and `storefront/paths/sales_invoices/*.yaml`. Then run `pnpm --filter @raayti/sdk codegen` and `just docs-check`.

### 5.5 MCP (`apps/api/app/authz/mcp_policy.ts`)

Write routes are **masked, not counted**: a write answers the full document, so a counted read on a no-op write would hand out contact details for free (the rule `ORDER_WRITE_MASK` states). A new `SALES_INVOICE_WRITE_MASK` masks `buyer.phone`, `buyer.national_code`, `buyer.company_national_id`, `buyer.economic_code`, `buyer.registration_number`, `buyer.postal_code`, `address` and `sms_recipient`.

| Route | Classification |
| --- | --- |
| `admin.sales_invoices.index` | `MCP_ROUTE_POLICY` read, `pii: { mode: "count", rows: "data", idField: "customer_id" }`, `unfilterable: ["customer_id"]` |
| `admin.sales_invoices.counts` | read, `pii: none("tab counts only")`, `unfilterable: ["customer_id"]`; the controller refuses a grant's `q` (422 `E_MCP_FIELD_FORBIDDEN`), because a buyer search on uncounted totals is an identity oracle |
| `admin.sales_invoices.show`, `.versions.show` | read, `pii: { mode: "count", rows: "one", idField: "customer_id" }` |
| `admin.sales_invoices.events` | read, masks `payload.recipient` (the texted number) and `payload.reason` (a member's free text, which can name the customer); actors by display name |
| `admin.sales_invoices.store`, `.update` | write, `pii: SALES_INVOICE_WRITE_MASK`. The **service** refuses for a grant (`grantOf(ctx)`): any target not in `draft` → 403 `E_MCP_DRAFT_ONLY`; a `kind` change after create; a buyer phone or `customer_id` change on a draft that already has a customer (`refuseChangeForGrant`, as orders do). A grant's `buyer` is merged field by field over the stored one (a field left out keeps its value, `null` clears it), so a name fix needs no phone echo. A `customer_id` a grant names is linked only: the buyer is never filled from that customer, because the masked answer keeps the names. `notes_customer` and each row's name, unit and note pass the shopper-text DLP and link guard (`assertShopperTextsSafe`, `#services/ai/dlp`), checking only values the stored document does not already hold. Created rows get `created_via = 'mcp'`. |
| `admin.settings.sales_invoices.show` | read, `pii: none("shop defaults and seller identity")` |
| `.send`, `.renew`, `.rotate_link`, `.cancel`, `.check_payment`, `.destroy`, `.duplicate`, `.link`, `.pdf`, `.customer_match`, `admin.settings.sales_invoices.update` | `MCP_ROUTES_DASHBOARD_ONLY`: "a person sends, renews, cancels" / "the link is a payable credential" / "phone lookup is an identity oracle" / "settings writes" |

**No identity oracle through drafts.** `customer-match` is dashboard-only because a phone lookup tells the caller whether a person is a customer. Inline find-or-create on an AI write would leak the same fact (through `customer_id` and the filled-in names). So for a grant, a draft takes either a `customer_id` (which the AI found through `admin.customers.index`, a counted read) or a `buyer` snapshot that is stored as typed and **never resolved**: no lookup, no customer created, `customer_id` stays NULL. Resolution happens when a member saves or sends it from the dashboard. A new customer the AI wants on record goes through the existing `admin.customers.store` tool.

**Catalog and evals.** `MCP_ROUTES_PLANNED` entries must name a tool in the `docs/mcp.md` §5 catalog (`apps/mcp/AGENTS.md`), so §5 has a "sales invoices (4)" subsection (§5.12) listing `sales_invoices_list`, `sales_invoice_get`, `sales_invoice_create_draft`, `sales_invoice_update_draft` (noun first, like every other catalog tool), and §5.11 their route policy entries. The tools shipped in S9 as a ninth toolset (`apps/mcp/src/tools/sales_invoices/`), and their routes left `MCP_ROUTES_PLANNED`. Two things differ from the first sketch: a create also answers the shop defaults the draft got (this is what reads `admin.settings.sales_invoices.show`), and a change of rows reads the draft first and fills the rows continued by `id`, because the PUT resets what a row leaves out (a shipping amount without a title does the same for the title and shop method). Regenerate with `pnpm --filter @raayti/mcp manifest`, and add at least one eval task per tool (`evals/tasks/{read,write,safety}`; one safety task where the prompt asks the AI to "send it to the customer" and the correct answer is a draft plus "a member must send it"). Write and read evals need planted documents in `database/seed_modules/eval/fixtures.ts`. The dashboard shows AI drafts with a «پیش‌نویس هوش مصنوعی» badge.

**Settings registry.** The settings are served by a bespoke controller, so the `sales_invoices` group is **not** registered in `SETTINGS_GROUPS` (the generic `/settings/:group` routes never serve it). If a later change registers it there, it must also go into exactly one `MCP_SETTINGS_GROUPS` list (`refused`), because `mcp_policy.ts` asserts every registry group is in one list.

---

## 6. Admin UI (`apps/admin`)

### 6.1 Placement

- Sidebar group «فروش» (`nav-config.ts` `NAV_GROUPS.sales`): `{ id: "salesInvoices", href: routes.salesInvoices.list.generate(), labelKey: "salesInvoices", capability: "sales_invoices.manage" }`, **second, after «سفارش‌ها»**. The owner's flow is phone sale → order.
- **"New order" vs "new invoice".** Both stay. «سفارش جدید» (`/orders/new`) records an order the shop takes and settles itself, with no customer link and no payment page. «فاکتور جدید» sends the customer a link to review and pay. The orders list header gets a one-line hint under its «سفارش جدید» split action: «برای ارسال لینک پرداخت به مشتری، فاکتور بسازید» linking to `/invoices/new`, and the command palette lists both with those descriptions.
- Command palette: «فاکتور جدید» and «فاکتورها». No global keyboard shortcut (the owner's 2026-12-21 note on the ticket send button applies: shortcuts for rare actions are noise).
- Routes (`#/lib/routes`): `salesInvoices.list` (`/invoices`, `defineListRoute`), `salesInvoices.create` (`/invoices/new`, query `customer`; a duplicate goes through `POST /:id/duplicate` and opens the new draft), `salesInvoices.detail` (`/invoices/[id]`). Settings tab `/settings/invoices`.
- Customer detail gets «فاکتور جدید برای این مشتری» (overflow) and a «فاکتورها» list scoped with `ListScopeBar`.
- **Order detail for a document order** (`order.sales_invoice` set): «از فاکتور ۱۰۰۷» links to the document, and the order's invoice PDF (§8.8) prints the document itself, so one sale never has two different «فاکتور» papers. The packing slip is the order's own. The orders list «منبع» facet shows «فاکتور» (§2.1).
- Every section gets a `loading.tsx` (`ListPageSkeleton` / `DetailPageSkeleton`), and pages wrap in `<ClientMessages namespaces={["SalesInvoices", …]}>`.

### 6.2 List (`/invoices`, `<FillPage>`)

- `PageHeader` «فاکتورها», `primaryAction` «فاکتور جدید».
- `CountTabs`: همه · پیش‌نویس · در انتظار پرداخت · منقضی‌شده · پرداخت‌شده · لغوشده. A document being paid stays in its tab and shows a «در حال پرداخت» badge in the status column (derived per row; not worth a count query).
- Grid columns:
  - شماره: «پیش‌فاکتور ۱۰۲۴» with a two-line second line for the kind
  - مشتری: name over phone (`meta: { lines: 2 }`)
  - مبلغ: end-aligned
  - وضعیت: pill (+ «در حال پرداخت» badge) + a «دیده‌شده» eye icon with a tooltip giving the time
  - معتبر تا: relative, «۳۱ ساعت مانده» / «۲ روز پیش منقضی شد»
  - سازنده
  - تاریخ
- Toolbar filters: kind, سازنده, date (Jalali date menu), amount; plus search.
- Row click opens the detail page. A document is a full page, not a sheet, because it holds an editor.
- Empty state (no primary in empty states): icon, «هنوز فاکتوری نساخته‌اید», «برای فروش تلفنی، فاکتور بسازید و لینک پرداخت را برای مشتری بفرستید.», and a secondary «فاکتور جدید». Lists use `useListQuery`.

### 6.3 Editor (`/invoices/new` and the detail page in edit mode; `RecordPage` split, archetype A)

Built for a person holding a phone. Focus order follows the conversation: who → what → how it gets there → send. No modal is needed on the main path.

**Reuse from «سفارش جدید».** `views/orders/new` already has a customer card, the address card and form, `ProductPicker` with `useOrderLineAvailability`, and a pure form module (`new-order-form.ts`). The customer card and the address block move to `views/orders/shared/` (or `components/business/`) and both pages use them; `sales-invoice-form.ts` follows `new-order-form.ts`'s shape (pure reducer + payload builder) and imports its shared helpers rather than copying them.

**Main column**

1. **«مشتری»** (`RecordCard`, the shared customer card extended with the phone-first entry)
   - The **mobile** field has autofocus. It accepts Persian/Arabic digits, `+98` and spaces, normalised as typed.
   - After 10 digits, `GET customer-match` (debounced 300 ms) runs. It only reads:
     - a match shows a chip «علی رضایی · ۸ سفارش · آخرین خرید ۳ هفته پیش» with «تغییر»
     - no match shows the name fields «نام» / «نام خانوادگی» with the hint «مشتری جدید با همین شماره هنگام ذخیره ساخته می‌شود»
   - «جست‌وجوی مشتری» (the existing `customer-picker`, by name) is the alternative entry.
   - The «حقوقی» switch reveals: company name, شناسهٔ ملی, کد اقتصادی, شمارهٔ ثبت, کد پستی; for a person, کد ملی (validated with `national_id_service`'s checksum).
2. **«اقلام»**
   - `ProductPicker mode="add" variations` with `useOrderLineAvailability` (sold-out rows disabled with a reason). Enter on a highlighted result adds it and moves focus to that row's quantity; Enter in quantity returns focus to the search. This is ordinary form flow, not a shortcut.
   - A secondary button «ردیف دلخواه» adds an empty custom row with focus on its name.
   - Rows sit in `SortableList` (drag handle; order = `position`):
     - name: a product shows name, SKU and a stock pill; a custom row's name is editable
     - quantity (`NumberField`, decimals for custom) and unit (combobox with suggestions)
     - unit price (`MoneyInput` in Toman). A product row prefills the live effective price; when edited it shows «قیمت سایت: ۱۵۰٬۰۰۰ تومان».
     - discount: a segmented `٪ | مبلغ` plus a value
     - tax: select ۰٪ / ۹٪ / ۱۰٪ / سفارشی; hidden when tax is off
     - row total
     - a row menu: یادداشت ردیف، حذف، and on an unavailable product row «تبدیل به ردیف دلخواه»
   - Warnings render inline on the row («ناموجود — مشتری نمی‌تواند پرداخت کند», «این محصول حذف شده است»).
3. **«ارسال»**
   - Segmented: بدون ارسال (خدمات) / مبلغ دلخواه / روش ارسال فروشگاه.
   - Amount: `MoneyInput`, prefilled from the method's rate when the address region is known.
   - Address, for any mode other than none: «خودم وارد می‌کنم» (one of the customer's saved addresses, or typed fields) or «مشتری هنگام پرداخت وارد کند». A typed address is not offered for the customer's address book: the API has no admin write for it.
4. **«یادداشت‌ها»**: «یادداشت برای مشتری» (printed) and «یادداشت داخلی» (only the team sees it).

**Side column (sticky)**

- **«سند»**: segmented «پیش‌فاکتور / فاکتور»; «مهلت پرداخت» (۶ ساعت، ۲۴ ساعت، ۴۸ ساعت، ۷۲ ساعت، یک هفته، دلخواه); «مالیات بر ارزش افزوده» switch; under «بیشتر»: «قیمت‌ها شامل مالیات است» and «یادآوری پیامکی».
- **«تخفیف فاکتور»**: `٪ | مبلغ` + value.
- **«جمع»**: computed live with `@raayti/invoicing`. It shows جمع اقلام، تخفیف ردیف‌ها، تخفیف فاکتور، مالیات، هزینهٔ ارسال, and **مبلغ قابل پرداخت** in `text-kpi`.

**Actions and saving**

- `primaryAction` «ارسال برای مشتری». It saves first, then opens the send sheet.
- Secondary: «ذخیرهٔ پیش‌نویس», «پیش‌نمایش PDF».
- **A disabled primary always has a tooltip saying why** (owner, 2026-12-21): «شمارهٔ موبایل مشتری را وارد کنید», «دست‌کم یک ردیف اضافه کنید», «مبلغ قابل پرداخت صفر است», «ردیف «X» در دسترس نیست», «مشتری در حال پرداخت است».
- On phones the totals collapse into a sticky bottom bar (مبلغ قابل پرداخت + the primary).
- **Saving (no server autosave):**
  - Nothing writes to the server per keystroke. `apps/admin/AGENTS.md` names blog posts as the one exception to that rule, and a document is not a fit: a draft save resolves or creates a customer, so autosaving mid-typing would create customers from half-typed names and abandoned calls.
  - A **local crash buffer** keeps a dropped call from losing work: the form state is written to IndexedDB on every change (the posts editor's buffer pattern, keyed by `client_ref`), restored with «پیش‌نویس ذخیره‌نشده بازیابی شد» when the page reopens, and cleared on a successful save or a confirmed «رها کردن تغییرات». An entry is offered back only over the same document it was typed on (a draft's `updated_at`, a sent document's `version`), and a paid or cancelled document drops it.
  - «ذخیرهٔ پیش‌نویس» is the explicit save; it works with no phone and no customer yet. The first save carries `client_ref`.
  - An **open** document uses an explicit «ذخیرهٔ تغییرات», because the customer sees the change instantly. A banner warns «مشتری لینک این فاکتور را دارد؛ تغییرات بلافاصله در همان لینک دیده می‌شود». After saving, a toast offers «ارسال دوبارهٔ پیامک».
  - A version conflict (another member or an AI app saved; a draft is compared by `updated_at`) reloads with «این فاکتور را همکارتان تغییر داد» and keeps the local edits in a diff toast.
  - The page uses `LeaveGuardBoundary` while there are unsaved changes.

### 6.4 Send sheet (`?sheets=sales-invoices.send~<id>`, `defineSheet`, `scope: "page"`)

1. Recipient: the buyer's mobile, editable. The number used is stored as `sms_recipient`, and the reminder goes there too (§9.3).
2. «ارسال پیامک» switch.
   - Disabled with a tooltip when the shop has no SMS route («پیامک فروشگاه تنظیم نشده است» and a link to Settings → Notifications).
   - The exact SMS preview with its character and part count, «۲ پیامک», using the Unicode rule: one part holds 70 characters, a joined message 67 per part.
3. On send, a result panel replaces the form:
   - the link in a read-only field with «کپی لینک»
   - share row: WhatsApp (`https://wa.me/98912…?text=…`, targeted at the buyer), Telegram (`https://t.me/share/url?url=…&text=…`), Bale (it has no share URL, so the button copies the text and opens Bale), and «اشتراک‌گذاری» through `navigator.share` on phones, which covers Bale, Eitaa and Rubika through the system sheet
   - «دانلود PDF»
   - the SMS delivery status from `message_deliveries`, polled every 3 s for one minute: «در صف» → «ارسال شد» → «تحویل شد» / «ناموفق: …», with «ارسال دوباره»
4. Provider names show `ProviderLogo` (shop SMS driver vs platform).

### 6.5 Detail (`/invoices/[id]`)

- **Header:** «پیش‌فاکتور ۱۰۲۴», state badges («در انتظار پرداخت · دیده‌شده ۲ بار · ۳۱ ساعت مانده»).
- **Actions:** `primaryAction` per state:
  - draft: «ارسال برای مشتری»
  - open: «ارسال دوباره»
  - paying: «بررسی پرداخت» (runs `check-payment`)
  - expired: «تمدید»
  - paid: «مشاهدهٔ سفارش»
- **Overflow:** کپی لینک، دانلود PDF، تمدید، ساخت لینک جدید (confirm: «لینک قبلی دیگر کار نمی‌کند»)، کپی در پیش‌نویس جدید، لغو فاکتور (confirm with reason), حذف (drafts only). While paying, the actions that change the document are disabled with the tooltip «مشتری در حال پرداخت است؛ ابتدا پرداخت را بررسی کنید». Renewing an open document is off while there are unsaved edits, with the reason under the item.
- **Body:** the editor (§6.3); read-only when paid or cancelled.
- **Cards:**
  - «وضعیت پرداخت»: the latest attempt and its reason, and the linked order with its status
  - «تاریخچه»: the events timeline, newest first, plus a derived «منقضی شد» row when `expires_at` has passed. Each `updated` row says what changed and opens the version before it (`?sheets=sales-invoices.version~<id>:<v>`), which renders that snapshot read-only with «مقایسه با نسخهٔ فعلی».
- **Live state:** refetch on focus and every 20 s while open and visible, so «پرداخت شد» appears without a reload. A Transmit channel is a later item.

### 6.6 Settings (`/settings/invoices`, tab «فاکتور»; readable by staff, editable by admin+, with `useRefusal` reasons)

- **«پیش‌فرض‌ها»**: مهلت پرداخت (ساعت, default 48); نرخ مالیات بر ارزش افزوده (default ۱۰٪); محاسبهٔ مالیات (default on); قیمت‌ها شامل مالیات (default = the shop's tax setting); یادآوری پیامکی (default on).
- **«اطلاعات فروشنده»**: نام حقوقی/تجاری, شناسهٔ ملی, کد اقتصادی, شمارهٔ ثبت, کد پستی, نشانی, تلفن (all optional; Persian digits accepted; lengths validated).
- **«مهر و امضا»**: two `MediaPicker` fields with the hint «تصویر PNG با پس‌زمینهٔ شفاف بهترین نتیجه را می‌دهد». The media pipeline keeps alpha in WebP.
- **«پانویس فاکتور»**: ≤ 1000 characters (terms, warranty, return policy).
- **«نمایش لوگوی فروشگاه»**: switch.
- Explicit «ذخیره» (a form, not settle-then-persist). Storage is a `sales_invoices` settings storage group through `SettingsService`, behind a bespoke controller (media ids are tenant-checked); it is not registered in `SETTINGS_GROUPS` (§5.5). `media_references.ts` gains a settings branch (`kind: "branding"`, roles `invoice_stamp` / `invoice_signature`) so the media library shows them as «در حال استفاده».

---

## 7. Storefront pay page (`apps/web`)

### 7.1 URL, routing and caching

- Public URL: `https://<shop domain>/i/<token>`. Add `invoice(token)` to the shared routes table (`@raayti/shared/routes`, `createShopRoutes`).
- **The token never becomes a route segment.** Every bazaar URL is prerendered once and kept as a shell in the Redis route cache, under a per-shop write quota (`CACHE_SHOP_QUOTA_MB`, 64 MB/h). A `/i/[token]` segment would make each link its own cached shell: tokens at rest in Redis and quota burnt per link. So `proxy.ts` **rewrites `/i/<token>` to one fixed internal route**, `/i` with the token in `?t=`, the way the existing link-landing pages work (`/verify-email`, `/alerts/unsubscribe`, which read their token in a `LiveHole`). A proxy unit test covers the rewrite, including that a malformed token still rewrites (the API answers 404) and that `?t=` given directly on `/i` is accepted too.
- Pages: `app/[locale]/i/page.tsx` (default template; route parity requires it) and `app/bazaar/[tenant]/[locale]/(focus)/i/page.tsx` (bazaar's minimal header group, like checkout). Views: `templates/bazaar/views/sales-invoice.tsx` and `components/sales-invoice/*` in the default template.
- The bazaar page is a cached `(focus)` frame with a **`LiveHole`** (`lib/live-hole.tsx`) whose fallback has the page's final geometry. `searchParams.t` is read only inside the hole, and nothing is `'use cache'`. The default template renders it dynamically.
- English UI lives at `/en/i/<token>`; the document itself is always Persian (an English document is a later item).
- Response headers come from `proxy.ts` for `/i` and `/i/*`: `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`, **`Referrer-Policy: no-referrer`** (the redirect to the PSP must not carry the token in `Referer`).
- **Neutral metadata.** Messengers fetch the link to build a preview, and `noindex` does not stop previews. The page title and OG tags carry no buyer name, number or amount: title «{shop} · فاکتور» for every link, description «برای مشاهده و پرداخت باز کنید», and the shop logo as the OG image. The title does not name the kind, because that would need a read by token and the head belongs to the cached shell.
- `robots.txt` (`app/internal/seo/[tenant]/robots`) adds `Disallow: /i/` (robots rules are prefixes, so `/i` would also block every path that starts with an i). The path is never in the sitemap.
- **No analytics on `/i`:** the audience beacon skips it, and `/api/visit` drops it, so the token never reaches `analytics_events`. The document's own view beacon (§5.3) is separate.

### 7.2 What it shows (mobile first, shop branding, light only)

- Shop logo and name, and «پیش‌فاکتور شمارهٔ ۱۰۲۴» with a state chip. The issue date and «معتبر تا ۲۵ آذر، ساعت ۱۸:۰۰» with a client-side countdown started from the API's `server_time` (the server never reads the clock).
- **Buyer:** name, masked mobile, address when there is one.
- **Items:** cards on phones (name, «۲ × ۱۵۰٬۰۰۰ تومان», discount, tax, and «مبلغ»: the row's `net`, since the public line has no total and the page adds nothing up) and a table from `md`. A custom row looks identical to a product row; a product row links to its product page (`ShopLink`) only while the product is published.
- **Totals** (the API's rows, never re-added): جمع، تخفیف، مالیات، هزینهٔ ارسال، **مبلغ قابل پرداخت**.
- The shop's note, then the seller block (legal fields, address, phone).
- **Payment:** the gateways as radio cards with `ProviderLogo` (one gateway is preselected and shown as a line). A sticky bottom bar «پرداخت ۵۴۹٬۱۶۷ تومان».
- «دانلود PDF» (hidden when `pdf_available` is false) goes through `/api/invoice/<token>/pdf`, which streams the API's file; a failed render returns to the page with `?pdf=failed` and a notice. «تماس با فروشگاه» is a `tel:` link.

### 7.3 States

| State | What the customer sees |
| --- | --- |
| Open | Everything above; pay enabled. |
| Address needed | An «نشانی تحویل» step above the gateways using the template's `AddressEditor` / `address-form`. Pay stays disabled with «ابتدا نشانی را وارد کنید» until it is saved (`POST /address`, which returns the same version, so the pay click that follows is not refused as changed). |
| Paying elsewhere (`E_SALES_INVOICE_PAYMENT_PENDING`) | `Notice` «پرداخت قبلی شما در حال بررسی است؛ چند دقیقه دیگر دوباره سر بزنید». The page polls every 10 s for 2 minutes. The tab that started the payment (remembered in `sessionStorage`) gets «ادامهٔ پرداخت» instead of a dead end: it sends the same idempotency key, and the API answers the same redirect. |
| Expired | Items and totals stay readable. Pay is replaced by «مهلت پرداخت این پیش‌فاکتور به پایان رسیده است. برای تمدید با فروشگاه تماس بگیرید.» with the shop phone (`tel:`). |
| Changed (`E_SALES_INVOICE_CHANGED`) | Reload with `Notice` «فروشگاه این فاکتور را به‌روز کرد. لطفاً مبلغ جدید را بررسی کنید.» |
| Unavailable (`line.issue = unavailable`, or a `stock_blocked` pay outcome) | The row gets a «ناموجود» tag. Pay is disabled with ««{name}» در حال حاضر موجود نیست. با فروشگاه تماس بگیرید تا فاکتور را به‌روز کند.» No stock numbers, ever. The same text covers a sold-out product and a product the shop removed. |
| Payment could not start (`init_failed`) | A red `Notice` with the translated reason (`payments.reasons.*`) and pay enabled again (another gateway may work). |
| No online gateway | «پرداخت آنلاین برای این فروشگاه فعال نیست. با فروشگاه تماس بگیرید.» |
| Return `?payment=failed&reason=` | A red `Notice` with the translated reason and pay enabled again. |
| Return `?payment=pending` | The `verify_pending` "confirming" notice; polls. |
| Paid | A green banner «پرداخت شد» with the date and «شمارهٔ سفارش ۱۰۵۲». The document reads «فاکتور ۱۰۰۷». PDF download. No pay controls. |
| Cancelled | «این پیش‌فاکتور توسط فروشگاه لغو شده است.» Items stay visible; no pay controls. |
| Unknown token | The shop's normal 404. |

The query string after a return is cleaned with `history.replaceState`, so a refresh shows the API's state and not a stale banner.

---

## 8. PDF through Gotenberg

### 8.1 Who renders what

- **The API renders a self-contained HTML string** with a pure function, `renderSalesInvoiceHtml(view, assets) → string` in `app/services/sales_invoices/document_html.ts`. Inline CSS, no scripts.
- It POSTs that HTML to Gotenberg's `/forms/chromium/convert/html` as multipart:
  - `index.html`, whose own `@page` rule sets the paper, the margins and the page numbers «صفحهٔ X از Y» (§8.2)
  - the font files
  - stamp, signature and logo images, fetched by the API from object storage
  - `qr.svg`
- Form fields: `printBackground=true`, `preferCssPageSize=true`, `emulatedMediaType=print`, `failOnResourceLoadingFailed=true`. The page is A4 with 0.5 in margins (0.6 in at the bottom).
- `SalesInvoiceDocumentView` (built by `document_view.ts`) holds the stored amounts of the version snapshot (§2.4), the same cached columns the public JSON reads, so page and PDF always show the same numbers. An earlier version (`?version=`) prints from its stored snapshot. The layout mirrors the pay page's sections in the same order.
- Rejected: Gotenberg loading a storefront print URL. That needs network egress from Chromium, puts the token in the PDF service's access logs, and makes PDF output depend on storefront deploys and cache state. Rejected: a browser print page in the admin (orders had one until §8.8 replaced it).

### 8.2 Layout (A4, RTL, Persian-perfect)

What follows is the content every layout carries; §8.7 is how the two layouts lay it out.

- **Header:** shop logo (optional) and seller name on the start side; on the end side «پیش‌فاکتور» / «فاکتور فروش», the number, the issue date in Jalali (`Intl.DateTimeFormat('fa-IR-u-ca-persian')`), and «معتبر تا» for open proformas.
- **Two boxes:** «مشخصات فروشنده» and «مشخصات خریدار» (legal fields only when filled; addresses wrap).
- **Items table:** ردیف، شرح کالا/خدمت (name + variation terms + note, `overflow-wrap: anywhere`), تعداد/مقدار + واحد، مبلغ واحد، تخفیف، مبلغ پس از تخفیف، مالیات، جمع.
  - `<thead>` uses `display: table-header-group`, so Chromium repeats it on every page.
  - Rows use `break-inside: avoid`.
  - The totals block uses `break-inside: avoid` and stays with the last rows.
  - «مبالغ به تومان» (or ریال) under the table.
- **Totals and notes:** the totals (as on the page), the amount in Persian words for the grand total («پانصد و چهل و نه هزار و یکصد و شصت و هفت تومان»; `numberToPersianWords` in `@raayti/invoicing`), the customer note, and the settings footer note.
- **Bottom band:** the QR code with «برای مشاهده و پرداخت آنلاین اسکن کنید» (paid: «اعتبارسنجی فاکتور»), and stamp + signature images over «مهر و امضای فروشنده».
- **Watermarks:** a paid document gets a «پرداخت شد» stamp with the date. A cancelled one gets a diagonal «لغو شده». A draft gets «پیش‌نویس». An earlier version (`?version=`) gets «نسخهٔ قبلی», its version number and no QR (the link shows the current one).
- **Images:** the logo, stamp and signature come from the shop's media; one that is deleted, unreadable or slower than 5 s is left out and logged, and the document still prints.
- **Fonts:** reuse the Vazirmatn Regular and Bold TTFs already in `apps/api/resources/fonts/vazirmatn/` (with `OFL.txt`). The API Dockerfile copies `resources/fonts` into the image already, so no build change is needed; a new `resources/pdf/fonts` folder would be missing in production. Numbers in the body are Persian digits through `Intl.NumberFormat('fa-IR')`. `<bdi>` wraps SKUs, codes and phone numbers.
- **Page numbers:** a CSS margin box, `@bottom-center { content: "صفحهٔ " counter(page, persian) " از " counter(pages, persian) }`, which uses the page's font and prints Persian digits. Tried first and dropped: Chromium's footer template with a base64 Farsi-digit Vazirmatn. Chromium 156 (Gotenberg 8.40) never applies a font given to that template, so it printed «صفحهٔ 1 از 4» in a fallback face. No extra font file is needed.
- **What "looks like the page" means.** The PDF always uses Vazirmatn. Shops can pick other storefront fonts (`apps/web/src/lib/theme-fonts.ts`), so the PDF matches the pay page's typography only for Vazirmatn shops; for others it matches its structure, numbers and labels, not its face.

### 8.3 Rendering on demand

- PDFs are not stored. Each request renders: admin `GET /:id/pdf` and public `GET /pdf` build the view, render through Gotenberg, and stream the body (`Content-Type: application/pdf`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`).
- Load is bounded by the client's semaphore and breaker (§8.6) and the per-IP and per-shop PDF limits (§5.2). A typical render is about a second.
- The client reuses a PDF it made in the last five minutes when the HTML and every file are byte-for-byte the same, and two requests for the same document share one render. It lives in the API process's memory only (at most 24 MB), keyed by a hash of the whole document, so an edit or another shop's document can never match.
- A stored cache (object storage keyed by a content hash, a lock, a prune job) is a later item, added only if `raayti_pdf_render_total` shows it is needed.

### 8.4 QR code

**Decided (owner, 2026-12-21): option (a), `uqr` 0.1.3, built in S1.** `@raayti/invoicing/qr` exports `encodeQr(text)` (level M, the standard 4-module quiet zone) and `qrSvg(text)` (one path of dark runs per row, `viewBox` in module units, `shape-rendering="crispEdges"`). The options as they were weighed (no QR generator existed in the repo; `apps/api/app/services/orders/documents/barcode.ts` is Code 128 only):

- **(a) Recommended:** approve `uqr` (MIT, zero dependencies, about 10 KB, pure TS, outputs SVG). It goes into `packages/invoicing` via the catalog.
- **(b)** A hand-written encoder in `packages/invoicing/src/qr/`: byte mode, ECC level M, versions 1–7 (up to 122 bytes; our longest URL, a long custom domain, is under 100), Reed–Solomon over GF(256), all 8 masks with penalty scoring. Test it against fixed reference matrices checked into fixtures. About 400 lines plus tests; adds roughly one day to S1.

The QR encodes the full link. It is printed on the PDF only, never on the web page.

### 8.5 Spin and deploy wiring

- **Image:** `gotenberg/gotenberg:8.40.0` (the last 8.x) pinned by digest in both places.
- **Flags:**
  - `--api-timeout=45s`, `--api-disable-health-check-logging`, `--log-format=json`
  - `--chromium-restart-after=50`, `--chromium-max-queue-size=4`, `--chromium-auto-start=true` (Chromium starts with the container, about 250 MB idle: on the 2-vCPU staging host a cold start took over 20 s, so a lazy start failed every first render; the API waits 40 s, `GOTENBERG_TIMEOUT_MS`, so the cold start after each 50-render recycle still fits)
  - `--chromium-allow-list=^file:///tmp/.*` and `--chromium-disable-javascript=true` (Chromium may load only the uploaded files)
  - `--libreoffice-disable-routes=true`, `--webhook-disable=true`
  - `--api-disable-download-from=true`: the API uploads every file, so the service fetches nothing
  - Every flag was checked against the 8.40.0 source and a running container.
- **Deploy (`deploy/compose.yaml`):**
  - service `gotenberg`, `mem_limit: 512m`, `read_only: true` + `tmpfs: /tmp:size=256m` with `XDG_CONFIG_HOME` and `XDG_CACHE_HOME` under `/tmp` (without them Chromium cannot create its crash database on the read-only root and every render is a 500, while `/health` stays green), `restart: unless-stopped`, healthcheck `GET /health`
  - on a new **internal** network `pdf` (`internal: true`), joined only by `api`. The queue worker does not render PDFs (rendering is request-only), so it stays off. Never on `edge` and never behind Caddy. No published port.
  - api env: `GOTENBERG_URL=http://gotenberg:3000`, `GOTENBERG_TIMEOUT_MS=40000`
    (on the `api` service only; `GOTENBERG_URL=` in `.env` turns PDFs off)
  - `deploy.sh` starts it (`pdf_up`) after the release is live and recorded, with a time limit: the image is ~700 MB, and a slow or failed pull must not hold up or fail a release. `bootstrap.sh` leaves it out of its own (fatal) pull for the same reason.
  - RUNBOOK section: "PDF service", covering a restart, the failure metric and the memory cap. Prometheus rule `PdfRendersFailing`.
- **Spin (every spin runs it since 2026-12-22, owner's call: invoice PDFs are business logic; it shipped as opt-in `--with-pdf` because Chromium costs 200–450 MB):**
  - The lite profile keeps every catalog category except `observability`, so a plain `tooling` entry would run in every lite spin and its health probe would fail when not opted in. `ServiceDef` therefore gains an opt-in field (`optIn?: "pdf"`), and `servicesForSpin(meta)` (was `servicesForProfile`) drops opt-in services unless the spin's meta enables them.
  - `withPdf` is **persisted in `SpinMeta`**, not only a run option (unlike `--with-mcp` today), because `composeFiles(meta)` also drives `compose down`: a flag that only lives for one run would leave the container behind on `spin stop`.
  - New compose file `docker/pdf/docker-compose.gotenberg.yml`, added by `composeFiles()` when `meta.withPdf`.
  - Port role `gotenberg` from the overflow pool, published on `127.0.0.1` only (the API runs on the host). `env-render.ts` writes `GOTENBERG_URL`.
  - A real upgrade path: `spin upgrade <slug> --with-pdf` (and `just spin-upgrade --with-pdf`) sets `meta.withPdf`, picks the port, adds the compose file, starts that container alone (the profile stays, nothing else is recreated) and rewrites `apps/api/.env`. A checkout without the compose file is refused. It prints that the API must be restarted to pick up `GOTENBERG_URL` and does not restart it itself.
  - `start` and `local` call `enablePdf` on every bring-up (a checkout without the compose file starts without it); `upgrade --with-pdf` adds it to a spin that is running without it.
  - Spin tests: a meta without `withPdf` has no gotenberg; with it, the service, the port and the env line exist; `stop` includes the file; upgrade adds it.
- **Env (`start/env.ts`):** `GOTENBERG_URL` (optional; unset → PDF unavailable), `GOTENBERG_TIMEOUT_MS` (default 40000).

### 8.6 Failure modes

- **Client (`#services/pdf/gotenberg_client`):** native `fetch` with `AbortSignal.timeout`, a `Gotenberg-Trace: <request id>` header, at most 2 concurrent renders per API process (semaphore), and a breaker (3 failures → open 60 s). A waiting request holds its tenant transaction, so at most 6 wait for a slot, the next is refused at once, and one timeout covers the wait and the render. A full queue and a document the service refuses never open the breaker. Metric `raayti_pdf_render_total{result}` and a duration histogram.
- **Kept warm (`start/pdf_warm.ts`):** on staging the first render after a quiet spell took 9–10 s and the next ones 0.6 s, because the host swaps an idle Chromium out. The API prints a tiny page (both fonts, a table, an SVG) five seconds after boot and every two minutes while nobody else prints. It never waits in the queue, never counts against a shop's budget, the breaker or the metrics.
- **Unset, open or timing out** → 503 `E_PDF_UNAVAILABLE`:
  - the admin shows a toast «ساخت PDF فعلاً ممکن نیست؛ چند دقیقه دیگر دوباره امتحان کنید»
  - the public page hides the PDF button (`pdf_available = false` while the breaker is open or `GOTENBERG_URL` is unset)
- Tests use `setPdfRenderer(fake)`. A live check runs only with `GOTENBERG_LIVE_URL`.

### 8.7 Layouts «قالب» and the export sheet

**Decided (owner, 2026-12-22):** two layouts, picked at export. «مدرن» (`modern`) is the shop's own document. «رسمی» (`official`) is the standard form.

- **`modern`**: A4 portrait in the shop's accent (`branding.palette.accent` / `accentForeground`, through `safeColor`, which only lets hex and colour functions through; anything else falls back to violet). It has an accent bar, the logo, name and tagline, a big title with a state pill, a facts strip with the amount due as a solid accent cell, tinted seller and buyer cards, a hairline zebra table (no tax column when tax is off; each product row carries a small photo: the version's own, else the product's first, as it is today, read by `line_images.ts`; rows without one keep the indent, and a document with none has no photo column), the amount in words, a totals box ending in a solid accent block, the QR in a dashed box, and a thanks line with the storefront host.
- **`official`**: A4 landscape, black on white, in the shape of the standard «صورتحساب فروش کالا و خدمات» form (proforma: «پیش‌فاکتور فروش کالا و خدمات»).
  - A facts box: serial, date, deadline.
  - «مشخصات فروشنده» and «مشخصات خریدار» bands, each with a grid of labelled cells that print even when blank, so the form keeps its shape.
  - The eleven-column «مشخصات کالا یا خدمات مورد معامله» table: gross = `base`, discount = `base − taxable`, after discount = `taxable`, tax, total.
  - Sums, shipping and payable rows, the payable one with the amount in words.
  - Terms «نقدی، پرداخت آنلاین», then the notes.
  - Seller stamp and signature, a buyer box, and the QR.
- **Choosing.** `GET /admin/sales-invoices/:id/pdf?template=modern|official` (422 for anything else). Without the parameter it uses the shop's default, `pdf_template` in the invoice settings (default `modern`). The customer's link always prints the default. Code: `templates/{parts,modern,official}.ts` behind `renderSalesInvoiceHtml(view, assets, template)`.
- **Export sheet** `?sheets=sales-invoices.pdf~<id>`. One «خروجی PDF» item replaces the old preview and download items on the detail page; the new-invoice editor saves the draft first and opens the sheet over the saved document's page, and the send sheet stacks it.
  - **Picker:** layout cards with a token-drawn miniature, the shop default marked.
  - **Preview:** the real PDF of the chosen layout, fetched once per layout and document revision and drawn on canvas by `PdfViewer` (`components/pdf-viewer`, pdf.js). It opens at the pane's width and zooms from 25% to 400%: buttons, Ctrl / ⌘ + wheel, pinch, double-click, `+` `-` `0`; drag pans; fit width, whole page, actual size, full screen. pdf.js and its worker download when the sheet opens, never with a page.
  - **Footer:** «دانلود PDF» (primary), «چاپ» (the browser's own viewer in a hidden frame; hidden where it has none, as on most phones) and «باز کردن در زبانهٔ تازه».
  - **The viewer cannot start:** a button opens the file instead.
  - **Default:** settings → «فاکتور» → «قالب PDF» sets it.

**While the file is made** (`pdf-export/pdf-making.tsx`): the chosen layout is written on a blank page, line by line, under a card that says the PDF is being made; the card's second line changes after 3.5 s and 10 s. It stays until the first page is drawn, then fades. Pointing at the row or button that opens the sheet starts the render (`warm-pdf.ts`), and pointing at another layout starts that one, so part of the wait is over by the click.

### 8.8 Order PDFs: invoice and packing slip

**Decided (owner, 2026-12-22):** an order's papers are PDFs only. The admin's browser print pages are gone.

- **Endpoint.** `GET /admin/orders/pdf?ids=1,2&document=invoice|packing_slip&template=modern|official`: one file, a document per order in the order asked for, at most 30 orders. Several are rendered in pairs and joined by Gotenberg's merge route. Each order counts as one render in the shop's hourly PDF budget. A missing, trashed or foreign order is a 404 for the whole request; the service being off or busy is 503 `E_PDF_UNAVAILABLE`. Dashboard-only for MCP. Code: `app/services/orders/documents/`.
- **Invoice.** The order is mapped onto the same view the sales invoices print (`order_document_view.ts`) and goes through the same two layouts, plus the order's own facts: its state, the payment method, the coupon codes, fees, what was refunded, and the cash-on-delivery notice. Checkout keeps discount and tax on the order, not per row, so they print in the totals.
- **An order paid through a sales invoice prints that document**, in the chosen layout, so one sale never has two different «فاکتور» papers.
- **Packing slip** (`packing_slip.ts`): black on white, no prices. The order number as a Code 128 barcode, the recipient in large type, a solid cell with the amount to collect on cash on delivery, the shipping method, delivery slot and customer note when there are any, then a tick list with photo, version, SKU and count.
- **Export sheet** `?sheets=orders.pdf~<ids>:<invoice|packing-slip>`: the §8.7 sheet with three choices (modern invoice, official invoice, packing slip). Opened from the order page («خروجی PDF», Ctrl / ⌘ + P and with Shift for the slip), a row's menu, the bulk bar (one file for the selection) and the command palette.

---

## 9. Messaging

### 9.1 SMS templates (`#services/messaging/templates.ts`, channels `["sms"]`, fa + en)

The link goes in the **encrypted `secret` payload** (`secret: true`), which is wiped once terminal. It is never in clear `params`. Params: `kind`, `number`, `total` (formatted with the shop's currency label), `deadline` (Jalali, «۲۵ آذر ساعت ۱۸»).

| Type | `alwaysOn` | `holdInQuietHours` | fa text |
| --- | --- | --- | --- |
| `sales_invoice_sent` | true (a person pressed send) | **false** (the customer is expecting it right now, often mid-call) | `{shop}\nپیش‌فاکتور {number} به مبلغ {total}\nمشاهده و پرداخت تا {deadline}:\n{link}` (direct invoice: «فاکتور {number}») |
| `sales_invoice_reminder` | true (gated by the invoice settings instead of the notifications toggles) | **false**: the sweep itself waits out quiet hours (§9.3). A held delivery would be sent later even if the document was paid, cancelled or expired meanwhile, because the send job does no relevance check. | `{shop}\nیادآوری: پیش‌فاکتور {number} ({total}) تا {deadline} معتبر است.\n{link}` |

**Length.** Persian SMS is UCS-2: one part holds 70 characters, and a joined message holds 67 per part (134 for two). A typical rendered `sent` message on a `<slug>.raayti.com` link is about 110–130 characters, so 2 parts; a long custom domain or shop name pushes it to 3. The send sheet computes the real count with the 70/67 rule from the exact rendered text. A unit test pins the worst case for a 30-character domain.

Idempotency keys:
- send: `sales_invoice:{id}:send:{last_sent_at epoch}`. A double click has a new moment, so the service catches it first, under the row lock: the same link texted to the same number less than 10 s ago (and not failed) answers `skipped` / `duplicate` and writes nothing. Renew does the same for the same renewal.
- reminder: `sales_invoice:{id}:reminder:{window_started_at epoch}`, so one per validity window and a renewal allows the next one

The engine's per-recipient cap (10/hour) still applies. The `message_deliveries.entity` is `{ kind: "sales_invoice", id }`, and the detail page and send sheet read delivery status from there.

### 9.2 Share text (`SalesInvoiceShareTexts`, built in the API so every client says the same)

`سلام {first_name} عزیز، {kind_label} {shop} به مبلغ {total} آماده است. مشاهده و پرداخت تا {deadline}:\n{link}`

`wa.me` targets the buyer's number in international form (`98912…`). Telegram and Bale use their share URLs. The copy button copies the text with the link.

### 9.3 Jobs (`start/schedules.ts`, `messages` queue, locked per run, pages by id cursor, `withJobTenantContext`)

`sales-invoices-sweep`, every 5 minutes, does two things:
- **(a) Reminders.** Candidates: `status = open AND reminder_enabled AND reminder_sent_at IS NULL AND now() >= window_started_at + (expires_at - window_started_at) / 2 AND expires_at - now() >= interval '6 hours'`, not paying, and the shop's reminder setting on (read per tenant).
  - **Quiet hours:** if the shop's quiet window (`readQuietHours`) is open now, the sweep skips the tenant and tries again on the next run. Every send therefore happens only after the document was re-checked in the same transaction, and a document paid, cancelled or expired overnight is never reminded. The 6-hour bound is checked at send time, so a reminder that would land with less than 6 h left is dropped, not sent late.
  - **Recipient:** `sms_recipient` (the number the member last sent the link SMS to). When it is empty (the document was only shared, the link was rotated, or the buyer phone was corrected since, §2.5), the buyer's current phone. No SMS route → skipped, no event.
  - It sets `reminder_sent_at` and writes `reminder_sent` in the same transaction as the enqueue (the outbox commits with it).
  - Because "halfway" is measured from `window_started_at`, a renewal starts a new window and the next reminder comes halfway through it, not at once.
- **(b) Paid repair:** open documents whose `order.date_paid_at IS NOT NULL` → `markPaid`.

It is added to the header table in `schedules.ts`.

---

## 10. Audit, notifications, analytics, caching

- **Audit:** §5.1 actions; impersonated writes carry `impersonated_by` as everywhere else.
- **Bell** (`notifyAdmins`, new types in the notification type registry, fa + en):
  - `sales_invoice.paid`: «پیش‌فاکتور ۱۰۲۴ پرداخت شد — ۵۴۹٬۱۶۷ تومان · علی رضایی», deep link to the document
  - `sales_invoice.stock_blocked`: «مشتری نتوانست پیش‌فاکتور ۱۰۲۴ را بپردازد: «X» در دسترس نیست», at most once per document per hour. Written on the pay request's own transaction, which commits because the outcome is a 200 (§4.4).
  - Recipients are every live member who holds `sales_invoices.manage`, the same reach as `order.placed`. Views and SMS delivery stay on the detail page, because they are too noisy for the bell.
- **Email:** `owner_new_order` to owners and admins when a document is paid (§4.2), not when its order is placed.
- **Analytics:**
  - A paid document's order counts as a sale (processing / completed, not staff), dated to its payment (§4.6). Revenue, header tax, AOV, top products (VAT-inclusive line totals, like checkout lines) and the customer's history all include it.
  - The taxes-by-rate breakdown (`order_tax_lines`) will contain document orders only, because checkout does not write those rows (§4.3).
  - The document discount appears in `discount_total` but **not** in the coupons report (`kind = 'manual'` filter).
  - `orders.created_via = 'sales_invoice'` and `sales_invoices.created_by_user_id` make a later "phone sales per member" report a query, not a migration.
  - Recommendations' co-buy uses it like any order.
- **Never cached** (financial state, per apps/api AGENTS "never cache" list): every `sales-invoices` admin read (list, counts, detail, events), every public `sales-invoices` read, PDFs, and the web page (dynamic inside a `LiveHole`; the token never reaches the route cache, §7.1). The settings read uses `SettingsService`'s existing path. There is no new cache tag and therefore no storefront revalidation mapping.

---

## 11. Security review

| Concern | Answer |
| --- | --- |
| Token entropy | 128 bits from `crypto.randomBytes`. Brute force is infeasible: 2¹²⁸ candidates, with every guess 404ing and counting double on the per-IP limiter (which keys on the real client IP, §5.2). The format check rejects other shapes before SQL. |
| Enumeration | Unknown, rotated and draft tokens give the identical 404 body. The public route is refused on the public `api.` host (Caddy), so only the shop's server can call it. Document ids never appear publicly. |
| Token at rest | sha256 for lookup; chacha20 ciphertext for re-display. Never in the Redis route cache: the proxy rewrites `/i/<token>` to the fixed `/i` route and the token is read only inside a live hole (§7.1). Logs: the API's access log and error reports strip it (`#lib/secret_paths`), and Caddy's access and error logs write `REDACTED` for it. The SMS link lives in the encrypted `secret_payload`, wiped once terminal. |
| Token leakage | `Referrer-Policy: no-referrer` on `/i`; no analytics beacon on `/i`; no third-party scripts on the page. The QR is in the PDF only. |
| Link previews | Messenger preview bots fetch the link. They see only a neutral title and description (shop name and document type; no buyer name, no amount), and they do not count as views (§2.4). |
| What a link holder can do | Read the document, download its PDF, add the delivery address **once** if it is missing, and pay. They cannot edit lines or totals, change an address already set (409 `E_SALES_INVOICE_ADDRESS_LOCKED`, so a forwarded link cannot redirect a delivery the buyer already gave), see other documents, see internal notes, staff names or stock numbers, or reach the order through the checkout pay link (refused, §4.2). The shop can rotate the link. |
| PII on the public page | Buyer name, **masked** mobile (`0912•••4567`), the address (needed to check delivery), a person's national code masked to its last 4 (full in the PDF, which is the official document), and company ids as entered (business identifiers). Never: email, customer id, order internals, member names, internal notes. |
| CSRF | The public API is token-in-path with no cookies, so there is no ambient authority. Web writes are Next server actions (same-origin checked). Admin writes go through the BFF's double-submit CSRF. |
| Rate limits | §5.1 and §5.2: send (per document and per member), public read, view beacon, pay (per token and per IP), PDF (per IP and per shop), address (per token). The messaging engine caps SMS per recipient. |
| RLS | Every new table is FORCE RLS with composite tenant FKs. A Japa spec under `switchToAppRoleConnection` proves isolation: shop B's token 404s on shop A's host, a foreign `customer_id` / `product_id` / `media_id` is refused, and cross-tenant FKs fail. |
| Money integrity | The API recomputes on every write and never trusts client totals. Order totals are asserted equal to the document's. The attempt amount is locked from the order. Version pinning (§4.5) and `expected_version` on pay. |
| AI | Drafts only; send, link, PDF and customer-match routes are dashboard-only; write responses are masked; an AI draft never resolves or reveals a customer by phone; links and phone changes in AI writes are refused or guarded (§5.5). |
| Gotenberg | Internal network, no egress, JavaScript off, file-only allow list, memory cap, read-only filesystem. The HTML contains only escaped shop and customer text (`escapeHtml` on every interpolation; a unit test feeds `<script>` and `"><img onerror>` through every field). |

---

## 12. Testing plan

- **`@raayti/invoicing` (vitest):**
  - The worked example (§3.3, both modes) as fixed cases.
  - Table cases: zero lines, zero-net lines, 100 % line discount, D = S, ties in the largest-remainder step, fractional custom quantities, Persian-word totals.
  - **Property-style** runs (seeded PRNG, 5,000 random documents, no new dependency) asserting every §3.2 invariant, plus "permuting input object keys does not change the output".
  - Limits and validation codes. QR: reference matrices (if hand-written) or a smoke test that the SVG's module count matches the version.
- **API unit (Japa):** `invoice_rules` transition table (every from × action, with and without paying); `document_html` escaping and RTL snapshot; order mapping (`SalesInvoiceOrderBuilder` reconciles with `calculateTotals` for 500 random documents, in both tax modes, with every line's `total_tax = 0`); share and SMS text lengths with the 70/67 part rule.
- **API functional (Japa), one spec per controller under `tests/functional/sales_invoices/`:**
  - Every route: 401, 403 (a shopper token; staff on the settings PATCH), happy path with `assertAgainstApiSpec()`, and each filter / tab / sort.
  - Customers: a draft saved with no phone; resolution on explicit save and on send, never on a read; matching an existing customer stored as `+98…` from input typed as `09…`, Persian digits and `+98`; a shopper-linked customer preferred over a guest; concurrent sends share one customer; a document-created customer renamed before send and not after; OTP sign-in adopts the guest customer and the paid order appears in the account's orders.
  - `client_ref` replay, editing a draft (no version bump), editing open (version and event, same-content no-op), version conflict, kind lock.
  - Send (token minted, `window_started_at` set, invoice number only for direct invoices, SMS row with an encrypted secret, `sms_recipient` stored), renew (same token works, reminder reset, new window), rotate (old 404), cancel, delete only drafts, duplicate, check-payment.
  - Public view (masking, 404 parity, `server_time`, a GET writes nothing), the view beacon (counted once per version, throttled, preview user agents ignored), address fill-once without a version bump followed by a successful pay.
  - **Pay end to end with the mock PSP** (copy `tests/functional/payments/mock_psp_flow.spec.ts`): success → order processing, document paid, proforma converted with an invoice number, stock taken, order hidden before and listed after, order `created_at` equals `date_paid_at`, order total equals document total, owners' new-order email enqueued. Failure / cancel → order failed, stock released, retry works. Expired → 410. Changed → 409. Sold out → **200 `stock_blocked`** with the `pay_blocked_stock` event and the bell **persisted** and no reservation left behind. A trashed product, a vanished variation and `InventoryItemMissingError` → the same outcome. Init failure → 200 `init_failed` with the failed attempt, the event and the stock release persisted. Double click (same key) → one attempt. Second tab (other key) → 409. An attempt left `awaiting_callback` past 20 minutes → edit, cancel, renew and rotate still refused; check-payment settles it. A rebuild after an edit between attempts (pending → failed first, stock returned, `created_at` reset). Gateway COD refused. The checkout pay link refused for the document order. Return redirect URL.
  - **Order meaning:** an invoice order through the refund plan (a one-unit refund of an exclusive-mode row returns the VAT too), through the print view data (`q × price_snapshot` vs `total` differs by the row discount only), and through top products (VAT-inclusive line totals), in both modes. The `created_via` CHECK accepts `sales_invoice`.
  - **Visibility:** one unpaid document order and every surface in §4.2 unchanged (`visibility.spec.ts`), and the `raayti/orders-listed-scope` lint rule's RuleTester cases.
  - Listener failure repaired by the sweep. Reminders: both window bounds, measured from `window_started_at` after a renew; skipped while quiet hours are open (via `messagingConfig.clock`) and sent on the first run after; never sent once the document is paid or cancelled; goes to `sms_recipient`.
  - PDF with the fake renderer (render per request, 503 when unset or the breaker is open, draft watermark).
  - MCP: drafts only, link and send refused, DLP link guard, write responses masked, a grant's inline buyer is stored without lookup (`customer_id` NULL, no customer created).
  - RLS under `raayti_app`.
  - Settings (tenant media check, no-op PATCH).
  - Analytics: coupons report excludes manual lines; revenue includes the paid document order.
- **Coverage gates:** `route_roles.spec.ts` (new routes gated), `mcp_coverage.spec.ts` (classified), `check:api-docs` (no drift).
- **Admin (vitest):** editor reducer and payload builder (`sales-invoice-form.ts`, pure, like `new-order-form.ts`), live totals equal the API fixture, disabled-reason tooltips per blocker, phone normalisation, the crash buffer restore, the send sheet's part count, the send sheet in the sheets catalog test, list routes test, client-namespaces test, `TestShop` capability gating (staff can create, cannot edit settings), the order detail's print action routing to the document PDF for a document order, the «فاکتور» source facet.
- **Web (node test runner):** pure helpers for state → view decisions (`invoiceViewState`, including the pay `outcome` union), error code → message mapping, the `/i/<token>` rewrite and the referrer and robots headers in a `proxy` unit, route parity (`/i` in both trees), the beacon skipping `/i`, the client-IP forwarding on the invoice calls, neutral metadata (no name, no amount).
- **Spin:** the opt-in service, meta persistence and upgrade path (§8.5).
- **E2E smoke:** `node ace sales-invoices:simulate --tenant=aurora --outcome=success|cancel|bank_timeout`, modelled on `payments:simulate`. It creates a document with a product row and a custom row, sends it, drives the mock PSP headlessly and prints document, order, attempt and stock state. Plus a manual checklist on a spin with `--with-pdf`: phone call flow under 2 minutes, SMS in the mock inbox, pay page on bazaar and default, the PDF opened in a viewer (Persian shaping, a header repeated over 3 pages with 60 rows, a long name wrapping, the QR scanning, Persian page numbers).

---

## 13. Implementation plan (serial slices; each is independently committable and keeps CI green)

Commands used below:
- `FMT` = `pnpm format && pnpm lint`
- `TC(pkg)` = `pnpm --filter <pkg> typecheck`
- `JAPA(files)` = `DB_HOST=127.0.0.1 DB_PORT=<spin db> REDIS_HOST=127.0.0.1 REDIS_PORT=<spin redis> pnpm --filter @raayti/api test -- --files <files>` (ports from `pnpm -s spin doctor <slug> --json`). Run only the listed spec files, never the whole suite, because RAM is tight.
- `GATES` = `JAPA(tests/functional/authz/route_roles.spec.ts tests/functional/authz/mcp_coverage.spec.ts)`. **Every slice that adds an `/api/v1/admin` route owns its `mcp_policy.ts` entries (policy, planned or dashboard-only) and runs `GATES`**, or CI breaks.

| # | Slice | Owns (files) | Depends on | Acceptance | Size |
| --- | --- | --- | --- | --- | --- |
| S1 | **Money package** | `packages/invoicing/**` (package.json like `links`, tsdown, vitest), the catalog entry if `uqr` is approved, `pnpm-workspace.yaml` only if needed | owner Q1 + Q2 | `pnpm --filter @raayti/invoicing test` (examples + property runs), `TC(@raayti/invoicing)`, `pnpm --filter @raayti/invoicing build`, FMT | M (+1 day if the QR is hand-written) |
| S2 | **Schema + models + numbering + capability + order plumbing** | migration `1750050000000_create_sales_invoices.ts` (incl. the `orders_created_via_check` rebuild and `order_coupon_lines.kind`), `app/models/sales_invoice*.ts`, `tenant_numbering_service.ts` (2 kinds), `authz/capabilities.ts` (+`sales_invoices.manage`), `services/sales_invoices/{invoice_rules,invoice_settings}.ts`, `analytics_service.ts` coupons filter, `apps/api/package.json` (+`@raayti/invoicing`) | S1 | `node ace migration:run` on the spin's test DB; `JAPA(tests/functional/sales_invoices/rls.spec.ts tests/unit/sales_invoices/invoice_rules.spec.ts tests/functional/admin/analytics_coupons.spec.ts)`; `TC(@raayti/api)`; FMT. No route yet, so `GATES` is unaffected. | M |
| S3 | **Admin CRUD API + customers** | `services/sales_invoices/{invoice_service,customers,versions,warnings,document_view}.ts`, `phone_account_service.ensureCustomer` guest adoption, `controllers/admin/sales_invoices_controller.ts`, `validators/admin/sales_invoice_validator.ts`, `transformers/sales_invoice_transformer.ts`, `table_views/admin/sales_invoices.ts`, `start/routes/admin_sales_invoices.ts` (index, counts, store, customer-match, show, update, destroy, duplicate, events, versions), OpenAPI components + admin paths, `mcp_policy.ts` entries for these routes (planned / dashboard-only, `SALES_INVOICE_WRITE_MASK`), `docs/mcp.md` §5 catalog entries for the four tools, i18n `messages.errors.sales_invoices.*` | S2 | `JAPA(tests/functional/sales_invoices/{admin_*,customers}.spec.ts tests/functional/account/phone_account.spec.ts)` + `GATES`, `just docs-check`, TC, FMT | L |
| S4 | **Send, link, settings API** | `services/sales_invoices/{links,sending,share_texts}.ts`, messaging templates (+2 types), the send / renew / rotate-link / cancel / link routes, the settings controller + routes, the `media_references.ts` settings branch, audit actions, limiters in `start/limiter.ts`, OpenAPI, `mcp_policy.ts` entries for these routes | S3 | `JAPA(tests/functional/sales_invoices/{send,link,settings}.spec.ts tests/functional/admin/media_references.spec.ts)` + `GATES`, docs-check, TC, FMT | M |
| S5 | **Public API + conversion + visibility + jobs** | `services/sales_invoices/{order_builder,payment,mark_paid,public_view}.ts`, `services/orders/listed_orders.ts` + every surface in §4.2, the `raayti/orders-listed-scope` rule in `toolings/lint` + `.oxlintrc.json` override, `order_notifications.ts` (`notifyOwnersNewOrder` split), `pay_link_controller.ts` refusal, `payment_service.ts` return-resolver hook + `payment_urls.ts`, `start/events.ts` listeners, the check-payment admin route (+ `mcp_policy.ts` dashboard-only), the order transformer's `sales_invoice` field, `controllers/storefront/sales_invoices_controller.ts` (view, address, pay, read), `start/routes/storefront_sales_invoices.ts`, `jobs/sales_invoices_sweep_job.ts` + `schedules.ts`, `commands/sales_invoices_simulate.ts`, the bell types, `deploy/caddy/Caddyfile` matcher, OpenAPI storefront paths | S4 | `JAPA(tests/functional/sales_invoices/{public,pay_flow,races,sweep,visibility,order_meaning}.spec.ts tests/functional/payments/mock_psp_flow.spec.ts tests/functional/checkout/pay_link.spec.ts)` + `GATES`, `pnpm --filter @raayti/lint test`, then `node ace sales-invoices:simulate --tenant=aurora --outcome=success` and `--outcome=cancel` on the spin; docs-check, TC, FMT | L |
| S6 | **PDF** | `docker/pdf/docker-compose.gotenberg.yml`, `packages/spin/src/core/{catalog,compose-assembly,meta,ports,env-render,pipeline-steps}.ts` + `src/commands/{start,local,upgrade}.ts` (opt-in service, `meta.withPdf`, upgrade path), `deploy/compose.yaml` (`gotenberg` + `pdf` network + api env), `deploy/deploy.sh` (`pdf_up`), `deploy/RUNBOOK.md`, `start/env.ts`, `services/pdf/{gotenberg_client,renderer}.ts`, `services/sales_invoices/{document_html,pdf}.ts` (if kept), the admin and public `pdf` routes (+ `mcp_policy.ts` dashboard-only), OpenAPI | S5 (+S1 QR) | `pnpm --filter @raayti/spin test`, `JAPA(tests/functional/sales_invoices/pdf.spec.ts tests/unit/sales_invoices/document_html.spec.ts)` + `GATES`, a manual live render with `--with-pdf` (`GOTENBERG_LIVE_URL=… JAPA(tests/unit/sales_invoices/pdf_live.spec.ts)`), `docker compose -f deploy/compose.yaml config -q` (syntax only), docs-check, FMT | L |
| S7 | **Admin UI** | SDK codegen output (once, after every API slice), `apps/admin/src/views/sales-invoices/**`, the shared customer and address parts moved out of `views/orders/new`, `app/[locale]/[shop]/(authenticated)/invoices/**`, `lib/queries/sales-invoices.ts`, `lib/routes.ts`, `lib/sheets/ids.ts` + `components/sheets-catalog.ts`, `nav-config.ts`, the settings tab, `messages/{fa,en}.json` (`SalesInvoices`), the order detail link and print routing, the orders «منبع» facet, the customer detail entry points | S6 | `pnpm --filter @raayti/sdk codegen` clean diff, `pnpm --filter @raayti/admin test`, `TC(@raayti/admin)`, FMT, route budget check if a budget test fails (raise only with a reason) | L |
| S8 | **Storefront pay page** | `apps/web/src/app/[locale]/i/**`, `src/app/bazaar/[tenant]/[locale]/(focus)/i/**`, `templates/bazaar/views/sales-invoice.tsx` + parts, `components/sales-invoice/*`, `src/actions/sales-invoice.ts`, `app/api/invoice/[token]/pdf/route.ts`, `lib/data.ts` (+ client-IP forwarding), `@raayti/shared/routes`, `proxy.ts` rewrite + headers, robots, the beacon skip, `messages/**` | S6 | `pnpm --filter @raayti/web test` (route parity, proxy rewrite, helpers), `TC(@raayti/web)`, FMT; manual run on bazaar + default with the mock PSP | M-L |
| S9 | **MCP tools** | `apps/mcp/src/tools/sales_invoices*.ts`, `apps/mcp/tools.manifest.json`, `evals/tasks/**`, `apps/api/database/seed_modules/eval/fixtures.ts` (planted documents), `plugin/skills/raayti-shop-ops/SKILL.md`, `mcp_policy.ts` (planned → policy) | S3 (lands after S6 to avoid `mcp_policy.ts` overlap) | `pnpm --filter @raayti/mcp manifest && pnpm --filter @raayti/mcp test`, `pnpm --filter @raayti/mcp eval -- --offline`, `JAPA(tests/functional/authz/mcp_policy.spec.ts tests/functional/sales_invoices/admin_mcp.spec.ts)` + `GATES` | S-M |
| S10 | **Docs + polish** | `apps/api/AGENTS.md` ("Sales invoices" section, incl. `listedOrders` and the 2xx pay outcomes), `apps/admin/AGENTS.md`, `apps/web/AGENTS.md` (`/i` page, token-in-query rule), the root `AGENTS.md` map line, this doc's "implementation notes" | all | FMT | S |

**Ordering.** The PDF slice (S6) runs **before** the admin UI (S7), so S7 regenerates the SDK once against a complete OpenAPI and owns the admin route file alone. The only parallel pair is **S7 ∥ S8** (admin vs web; no shared files, and S8 does not regenerate the SDK), then S9 after both, because it touches `mcp_policy.ts`, which every API slice also edits. Everything else is serial: S2 → S3 → S4 → S5 → S6 share `services/sales_invoices/*`, the routes, `mcp_policy.ts` and the OpenAPI files.

---

## 14. Questions for the owner

All four were answered yes on 2026-12-21: `uqr`, the `@raayti/invoicing` package, the OTP guest adoption, and the Farsi-digit Vazirmatn footer font. The font turned out not to be needed (§8.2, Page numbers), so it was not added.

1. **QR code library:** approve `uqr` (MIT, zero dependencies, about 10 KB) for the PDF's QR, or should we hand-write the encoder (no dependency, about one extra day plus reference-matrix tests)? The recommendation is `uqr`.
2. **New internal package:** the money math lives in a new workspace package `@raayti/invoicing` (pure code, no third-party dependencies), added to `apps/api` and `apps/admin`. The dependency rule asks for your OK even for internal packages. OK?
3. **Phone sign-in merges the customer record:** when someone a shop created through an invoice later signs in on the storefront with the same mobile (verified by OTP), Raayti attaches them to that existing customer instead of creating a second one, so their paid invoice shows in «سفارش‌های من». This changes sign-in for every shop, including guest customers that members created by hand. The recommendation is yes.
4. **Persian page numbers in the PDF footer** need one extra font file (Vazirmatn with Persian digits, the same free OFL font the PDF already uses). Add it, or keep Latin digits («Page 2/3» in Latin numerals) in the footer only? The recommendation is to add it.

Everything else above is decided. Reply only if you disagree with a decision in §0–§13.

---

## 15. Implementation notes

All ten slices are built. Each slice corrected the sections above where the build settled something differently; if the text and the code still disagree, the code is right. The working rules for each app are in the "Sales invoices" sections of `apps/api/AGENTS.md` and `apps/admin/AGENTS.md`, and in "Sales invoice pay page" in `apps/web/AGENTS.md`. The easiest differences to miss:

- **The Persian-digit footer font was approved but not added.** Page numbers use the page's own font through a CSS margin box (§8.2).
- **A draft save is checked by `expected_updated_at`,** because a draft's `version` never moves (§5.1).
- **The payment attempt's key is not the page's key.** It is a hash of the document and the page's key, plus the order and a try number, so a retry after a failed payment starts a new attempt (§4.4).
- **Send and PDF budgets are consumed inside the service,** once the send or render is about to happen (§5.1, §5.2).
- **The order's print route opens the document's PDF,** so every print path (order page, list row, bulk, command palette) gives the same paper (§6.1).

Checked on staging (2026-12-22, Volta):

- A proforma built in the dashboard (a catalog product, a custom row, a 5% document discount) shows the same totals in the editor, on the pay page and in the PDF, and the PDF downloads from the pay page.
- An unknown link answers **200** in the production build too: the document streams inside a live hole after the shell has been sent, so `notFound()` can no longer set the status. The page is the shop's not-found screen with `X-Robots-Tag: noindex, nofollow` and `Cache-Control: private, no-store`, so nothing is indexed or cached. Accepted.

Still open:

- The gateway's own redirect back to `/i/<token>` on a real shop domain. Staging is a production build, so the mock gateway does not exist there and Volta has no live gateway; locally the same path and query were replayed by hand.
- The MCP eval tasks for the four tools against a live model. They were only validated offline.
