# Claims checklist

Every product claim the landing makes, in words or in a mock, with the code that backs it (PLAN §4 P4.9). Evidence paths are repo-relative and were taken from the research bundle's content audit (`.claude/research/analysis/08-content-chapters.md`, kept in the owner's checkout), then re-checked against this tree. A reviewer ticks each row before launch; a row that loses its evidence is reworded or removed, never left standing.

The "do not claim" list (08 §0.2) binds every row: no stub payment gateway (the registry's three stubs are refused at payment time; `src/lib/claims.test.ts` fails if any file of this app names one), no self-serve signup until P9, no staff accounts, no "connect your domain yourself", no digital downloads, no abandoned-cart or SMS campaigns, no marketplace feeds, no Moadian, no AI, no hard speed numbers, no "dozens of themes", no storefront dark mode.

Mocks show demo data for «ولتا» (`src/mocks/demo-shop.ts`), labelled as sample data in the hero caption. What a mock _does_ (a refund through the gateway, a booked delivery slot, an SMS delivery report) is a claim and is listed here; its numbers are not.

## Hero and integrations

| ✓ | Claim | Where | Evidence |
|---|---|---|---|
| ☐ | ZarinPal works from day one; Zibal too (strip) | `rails`, `meta.description` | `apps/api/app/services/payments/providers/zarinpal_provider.ts:58`, `zibal_provider.ts:51` (both `live`); refusal of stubs `apps/api/app/services/payment_adapter_registry.ts:78-111` |
| ☐ | Tipax, Chapar, Snapp Box, Alopeyk are ready carriers | `rails`, `meta.description` | `apps/api/app/services/shipping/carriers.ts:37-95` |
| ☐ | SMS through Kavenegar or SMS.ir | `rails`, hero S5d, `meta.description` | `apps/api/app/services/messaging/sms_registry.ts:12,63-64` |
| ☐ | Jalali calendar throughout | manifesto, `meta.description` | `apps/admin/src/components/ui/date-picker/smart/parse-smart.ts:17-38`; `apps/api/app/services/shipping/delivery_estimate.ts:6-10` |
| ☐ | The team has built more than 1,000 shops in Iran, and that experience is in Raayti | `hero.sub` | The owner's statement (2026-12-05); no code evidence, so the owner signs this row off |
| ☐ | Fits a shop from its first product to thousands of orders (no per-day or speed figure) | `hero.title`, `hero.sub` | Capacity grows by plan, not by rebuilding: plan limits (`max_products`, `max_orders_per_month`) and the dedicated-database tier for large shops (`dbTier`), `apps/api/app/models/plan.ts:4-6`, `apps/api/app/validators/platform/plan_validator.ts:6`. Check the top plan's limits really reach thousands of orders before ticking |
| ☐ | An order arrives, is paid, ships with a tracking code and the customer gets an SMS (hero story) | hero mock | `apps/api/app/services/payments/providers/zarinpal_provider.ts:58`; tracking `apps/admin/messages/fa.json` → `Orders.list.preview.shipping.tracking`; shipped SMS `apps/admin/messages/fa.json` → `Settings.notificationsPage.sms.order_shipped` |

## Manifesto and DM section

| ✓ | Claim | Where | Evidence |
|---|---|---|---|
| ☐ | Ten-digit postcode and national ID validated | manifesto, `dm.rows.addressAfter`, `ch.ship.features.validation` | `apps/api/app/services/country_address_rules/ir.ts:15-16`; `apps/api/app/services/national_id_service.ts:1-25` |
| ☐ | Persian search (Arabic ی/ک, ZWNJ, Persian digits) | manifesto | `apps/api/app/services/search/text.ts:1-10` |
| ☐ | Customer pays online with ZarinPal or Zibal | `dm.rows.paymentAfter`, DM card | see Hero row 1 |
| ☐ | Guest checkout verified by a one-time SMS code | DM card (OTP step), `ch.sell.features.guest` | `apps/api/app/controllers/checkout/phone_verification_controller.ts:25-31` |
| ☐ | Price and stock on the product page | `dm.rows.priceAfter` | storefront product page `apps/web/src/templates/bazaar/` (in-stock label copied in `src/mocks/storefront-card/storefront-strings.ts`) |

## Chapter 1 · Build

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | Drag sections, change colour and font, publish; no code | `apps/web/docs/composer.md:6`; ordering by drag `apps/api/app/services/reorder_service.ts:9-12` |
| ☐ | More than 20 ready sections | `packages/composer/src/templates/bazaar/home.ts:727-754`, `banners.ts:87,123,146,184` |
| ☐ | 6 colour presets and 5 Persian fonts | `packages/composer/src/templates/bazaar/theme.ts:13-19,38-69` |
| ☐ | Draft, publish, restore an earlier version | `apps/api/app/controllers/composer/versions_controller.ts:44-47` |
| ☐ | Ready pages: about, contact, terms | `packages/composer/src/templates/bazaar/content-presets.ts:261-367` |
| ☐ | Bulk product import from CSV and Excel | `apps/api/app/services/product_import/xlsx_reader.ts:8-14` |
| ☐ | Images made light and WebP automatically | `apps/api/app/services/media_storage.ts:24-34,64,72` |

## Chapter 2 · Sell and get paid

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | ZarinPal and Zibal gateways | see Hero row 1 |
| ☐ | Cash on delivery; card-to-card with IBAN | `apps/api/app/services/adapters/cod_gateway.ts:3-9`, `bank_transfer_gateway.ts:13-36` |
| ☐ | Full or partial refund from the panel, through the gateway (refund dialog mock) | `apps/api/app/services/payments/providers/zarinpal_provider.ts:60`; `apps/api/app/controllers/admin/refunds_controller.ts:12-16` |
| ☐ | Restock on refund (dialog switch) | `apps/admin/messages/fa.json` → `Orders.record.refundDialog.restock`; `apps/admin/src/views/orders/detail/refund-dialog.tsx` |
| ☐ | Guest purchase with OTP | `apps/api/app/controllers/checkout/phone_verification_controller.ts:25-31` |
| ☐ | Coupons with usage cap and minimum order | `apps/api/app/models/coupon.ts:17`; `apps/api/database/migrations/1747600000000_create_coupons_table.ts:28-34` |
| ☐ | VAT and a tax report | `apps/api/app/services/tenant_provisioning_service.ts:67,201`; `apps/api/app/services/tax_calculator.ts:8-17`; `apps/admin/src/views/analytics/taxes/` |
| ☐ | Deals («پیشنهاد شگفت‌انگیز»), returns (description) | `apps/api/app/services/merchandising/deal_rules.ts`; `apps/api/app/services/return_policy.ts:5-8` |

## Chapter 3 · Ship

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | 9 ready carriers (Tipax, Iran Post ×2, Chapar, Amadast, Mahex, Alopeyk, Snapp Box, Miare) | `apps/api/app/services/shipping/carriers.ts:37-95` |
| ☐ | Tipax 1–3 working days, Chapar 2–4 (methods list) | `apps/api/app/services/shipping/carriers.ts:27-28,41` |
| ☐ | Own courier where the customer books a day and a window (slot card) | `apps/api/app/services/shipping/carriers.ts:1-9`; `apps/web/src/templates/bazaar/checkout/slot-picker.tsx:17-21` |
| ☐ | Slot capacity per window; full windows and days shown disabled with the reason | `apps/api/app/services/delivery_slots/delivery_slot_service.ts:106-110`; reasons `apps/web/messages/fa.json` → `delivery.reasons` |
| ☐ | Shipping calendar with the Friday holiday, Nowruz and official holidays (Friday card closed) | `apps/api/app/services/shipping/delivery_estimate.ts:6-10` |
| ☐ | Zones down to postcode | `apps/api/app/services/shipping_zone_match.ts:17-29` |
| ☐ | Ten-digit postcode and national ID | see DM row 1 |
| ☐ | Automatic SMS on status changes, with quiet hours | `apps/api/app/services/messaging/quiet_hours.ts:5-11`; `apps/admin/src/views/settings/notifications/quiet-hours-card.tsx:20-23` |
| ☐ | Messages log with delivery status, queued → delivered (log strip) | `apps/admin/src/views/messages/messages-log.tsx:36-44`; delivery reports `apps/api/app/controllers/webhooks/sms_delivery_reports_controller.ts` |

## Chapter 4 · Know the customer

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | Orders map on 31 provinces, down to county (map card, quantile legend, ranked list) | `apps/api/app/controllers/admin/insights_regional_controller.ts:51-59`; `apps/api/app/services/iran_county_resolver.ts:5-12`; `apps/admin/src/views/analytics/map/country-view.tsx`, `heatmap-scale.ts` |
| ☐ | 11 reports with CSV export | `apps/admin/src/views/analytics/*` (11 folders); `apps/admin/src/views/analytics/components/export-csv.ts:6` |
| ☐ | Visit sources: search, Torob, Instagram | `apps/web/src/lib/audience/traffic-source.ts:8,56-59` |
| ☐ | Real store speed as customers see it | `apps/api/app/services/audience/vitals.ts:1-30` |
| ☐ | Customer profile with tags and notes | `apps/api/app/controllers/admin/customer_timeline_controller.ts:16-20`; `apps/admin/src/views/customers/detail/` |
| ☐ | Saved customer segments | `apps/api/app/controllers/admin/customer_segments_controller.ts` |
| ☐ | No IP kept | `apps/api/app/services/audience/visit_ingest.ts:6-14` |

## Craft band

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | «روشن و خاموش، بی‌دکمهٔ ذخیره» / «… وقتی دست نگه دارید، فقط انتخاب آخر ذخیره می‌شود»: toggles (not forms, which keep their Save button) save themselves once the operator stops (pending line, one write) | `apps/admin/src/lib/queries/use-settle-mutation.ts:49,64`; `apps/admin/src/views/settings/notifications/notification-toggle-row.tsx:34,52`; AGENTS.md "Settle-then-persist" |
| ☐ | Type dates in Persian («هفتهٔ پیش», «اول ماه»); the panel finds the Jalali range | `apps/admin/src/components/ui/date-picker/smart/parse-smart.ts:23-25,334,421` |
| ☐ | Back in stock: waiting customers get an SMS once stock is saved | `apps/api/app/services/product_alerts.ts:59,100-103,259`; `apps/admin/messages/fa.json` → `Products.record.waitlist.hint`, `Messages.type.product_back_in_stock` |

## Continuity

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | Products, orders and coupon codes export to CSV whenever the owner wants (export card, `faq.leaving.a`) | products `apps/api/start/routes/admin_product_exports.ts`; orders `apps/api/start/routes/admin_orders.ts:16`; coupons `apps/api/start/routes/admin_coupons.ts:12` |
| ☐ | Own domain, connected by the Raayti team; the certificate is issued and renewed automatically (domain card, `faq.domain.a`) | operator-attached domains with on-demand TLS, `deploy/caddy/Caddyfile` (`on_demand_tls`, line 44); "we connect it", never "connect it yourself" (08 §0.2) |
| ☐ | «اگر اشتراک را ادامه ندهید؟»: the shop is paused for customers, the dashboard and the exports stay open (lapse card, `/terms`) | `apps/api/app/services/platform/trial_service.ts:62-73` (maintenance on, which closes the storefront only); lifted once the invoice is paid, `liftTrialPauseAfterPayment` in the same file. «چیزی پاک نمی‌شود» waits for the owner's retention ruling (PLAN §6 #10) |

## FAQ

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | Gateways: ZarinPal, Zibal, cash on delivery, card-to-card | see Hero row 1; COD and card-to-card `apps/api/app/services/payment_adapter_registry.ts` |
| ☐ | Carriers list | see Chapter 3 row 1 |
| ☐ | SMS through Raayti's account or the shop's own Kavenegar, SMS.ir or Ghasedak | `apps/api/app/services/messaging/sms_registry.ts` |
| ☐ | Import from Excel or CSV with a preview and a warning when a price changes by more than half | see Chapter 1 «Bulk product import» row |
| — | «پول فروش کجا واریز می‌شود؟» | omitted until the owner answers (PLAN §6 #9) |
| ☐ | «بعد از ۱۴ روز چه می‌شود؟»; 14 free days with nothing to pay to start (hero, final CTA, meta description, `/terms`) | see the lapse row above; `SIGNUP_TRIAL_DAYS` (14 unless the operator changes it: change the copy with it) |

## Contact, terms and the privacy draft

| ✓ | Claim | Evidence |
|---|---|---|
| ☐ | A shop writes to Raayti from «پشتیبانی» in the dashboard and reads the answer there (`/contact`) | `docs/support.md`; `apps/admin/messages/fa.json` → `Nav.support` |
| ☐ | The sign-up stores the mobile number, the shop's name, address and kind, and where the visitor came from (`ref`, `utm`) | `apps/api/database/migrations/1750043000000_create_signup_tables.ts` (`signups`); `attributes.signup` in `apps/api/app/services/platform/signup_service.ts` |
| ☐ | The signup record keeps the IP and user agent only as a one-way hash | `clientHash` in `apps/api/app/services/platform/public_form.ts` (HMAC-SHA256 with `APP_KEY`). The claim is about that record alone: using the one-time sign-in link stores the plain IP (`signup_handoff_tokens.consumed_ip`, `apps/api/app/services/auth/signup_handoff_service.ts`). Tell the lawyer |
| ☐ | The pages about Raayti set no cookie; the sign-up keeps its step in one for at most 20 minutes and deletes it once the shop is made | `src/lib/i18n/routing.ts` (`localeCookie: false`); `src/app/[locale]/(flow)/signup/actions.ts` (`writeFlow`, `clearFlow`; without JavaScript a one-minute cookie also carries typed values back); `tests/pages.spec.ts` |
| ☐ | No outside analytics, and every file (fonts included) comes from Raayti | `tests/shell.spec.ts` (every request on the site's origin); `scripts/check-no-third-party.mjs`. Re-check when the enamad seal (an outside image) lands in the footer |
