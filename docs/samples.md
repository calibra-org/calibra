# Sample data for new shops

A new shop can open with sample products, orders and customers of its kind, so its storefront and its dashboard are not
empty on the first day. The person asks for them while creating the shop and can remove them at any time. Nothing about a
sample may cost the shop a real sale, reach a real person or count as the shop's own activity.

## Creating

Both creation routes (`POST /api/v1/signup`, `POST /api/v1/staff/shops`) take two optional fields:

- `shop_kind`: one of `SHOP_KINDS` (`#services/samples/sample_kinds`). Kept in `tenants.attributes.signup.shop_kind` even
  when samples are declined. Skipped is `null`, and `null` seeds the `other` pack.
- `with_samples`: default `false`.

The service puts `sampleStamp(choice)` into the attributes inside its own transaction (`attributes.samples = { kind, version,
state: "pending", at }`) and calls `SampleDataService.ensure(tenantId)` after the commit, also on a signup replay. `ensure`
never throws and answers `ready`, `pending` or `none` within 4 seconds, which the response returns as `samples`.

Seeding takes one lock per shop, makes sure the photos are published, then writes every row, the
markers and the `ready` state in one transaction. If it fails or runs out of time, `SeedSamplesJob` finishes it; when the
job gives up the state is `failed`. A `pending` older than a minute is queued again when
somebody reads the status, and so is a `failed` older than five while the shop still has no product.

The packs are `apps/api/resources/samples/` (`packs.json`, `photos.json`, `photos/`): eight kinds, two categories and eight
products each. The photos are in the media bucket once, for every shop: under `samples/<digest>/`, published by the API after
boot, again and again until the bucket takes them (`start/sample_photos.ts`) or by the first shop that needs them. Shops' media rows point at those files, and
`isSharedObjectKey` keeps any delete or rewrite in a shop away from them. Rebuild them with `apps/api/scripts/build-sample-packs.mjs`.

Each kind also has nine banners (`banners.json`: three heroes, two wide ones, four tiles, with their Persian copy and the category
they open), published the same way under `samples/banners-<digest>/`. `apps/api/scripts/build-sample-banners.mjs <folder>` cuts them from
the pictures `<folder>/<kind>/<1-9>*.png` and composes a stand-in from the product photo for any that is missing. A seeded
shop has them as library images whose `attributes.sample_banner` says where they go.

A new shop opens in its kind's colour (`KIND_ACCENTS`, `#services/samples/sample_kinds`), with or without samples.

## The sample shops

What a new shop is really filled with is a copy of a whole finished shop of its kind: 200 products with their options, brands,
tags, categories, collections, offers, reviews and home banners, the same shop the sign-up's preview shows. The small packs above
are the fallback for a media bucket that holds no sample shop (tests, a fresh install).

- **Taking one**: `node ace samples:snapshot --shop=<slug> --kind=<kind>` (local only) reads a finished shop and writes
  `samples/shops/<kind>/` in the media bucket: the rows (`shop-<digest>.json.gz`), the pictures (`files/`) and
  `current.json`, which names the snapshot in force and goes last. Rows and pictures travel together, so another environment gets
  its sample shops by copying `samples/shops/` into its bucket, `current.json` last. Neither is in git.
- **What stays behind**: customers, orders, coupons (a real discount nobody decided on), pages, posts and settings.
- **Copying** (`#services/samples/shop/seed`): one statement per table with fresh ids, about two seconds. `SNAPSHOT_TABLES` says which
  columns hold ids; a new catalogue table or reference belongs there. Raise `SNAPSHOT_FORMAT` when old snapshots stop fitting.
- **Dates move** by the time since the snapshot; offers end three days after the shop opens and later.
- **The reviews are ours and made up**, signed with `SAMPLE_REVIEWER_EMAIL`. They leave a product the moment it becomes the merchant's.
  A shop whose reviews came with its products is taken with `--own-reviews`.

## Adding later

A shop that declined the samples or removed them can take them again: `POST /api/v1/admin/samples` with a `kind`, from the
setup guide on the dashboard or the card in Settings → General. It answers 202 and seeds in the background. Refused while
samples are still there (`E_SAMPLES_PRESENT`) and once the shop has an order of its own (`E_SAMPLES_ORDERS`), because sample
orders would mix into its real figures; `can_add` on the GET says so ahead.

## What marks a sample

`sample_records` (row level security, one row per seeded product, category, brand, tag, attribute, collection, customer, order and media row) is the only
marker. All but orders and media also store a fingerprint of what was seeded.

- **An edit makes it the shop's own.** Every admin write on those three calls `SampleDataService.adoptEdited(kind, ids)` after
  its rows are saved; when the fingerprint no longer matches, the marker goes. Saving without a change keeps it. **A new
  admin write path on products, categories or customers must make the same call.** Removal compares again, so a forgotten
  call never deletes an edited item, it only keeps the badge too long.
- A write that touches products without editing them (deleting their category, brand, tag or attribute, or a product they
  recommend) runs inside `keepingUntouched`, through `deletingLinked` or `deletingRelated`.
- `loadSampleFlags(kind, rows)` before transforming gives resources their `is_sample`. Orders need no lookup: theirs is
  `created_via = 'sample'`.

## Rules

- **Sample customers have no phone and no email.** A shopper who signs in adopts a guest customer by phone.
- **Sample orders** take the numbers 1 to 7 without touching the counter, so the first real order is still 1000. They are
  inserted as rows: no event, message, notification or audit entry. They are read-only: `sampleOrderGuard` on the admin
  order, note and refund route groups answers 409 `E_SAMPLE_ORDER`, and the order state machine refuses them too.
- **A sample product cannot be ordered**: placing the order answers 422 `E_SAMPLE_PRODUCT`. The product page, the cart and the
  checkout work up to there. `is_sample` on the storefront product is the signal to keep the page out of search engines.
- **The first real order retires the sample orders and customers** (`RetireSampleOrdersJob`, after the commit). Real means a
  shopper placed it and it is paid or to be paid by hand. Sample products stay until the merchant removes them.
- **Samples show in the shop's own dashboard and lists, and count nowhere else**: platform usage, fleet metrics, health,
  the signup funnel, the shop switcher and recommendations leave them out. A new query of that sort adds
  `notSampleOrderSql(alias)` or `notSampleRecordSql(kind, alias)`.

## The starter home

A copied sample shop shows the template's whole default home with its own banners. The small pack's eight products would repeat in
six rails there, so while its sample products are in and nothing was published,
`unpublishedDesign` (`#services/composer/unpublished_design`) serves a short home instead: the hero slides, the
discount strip, the shortcuts, the tiles, the catalogue, the two wide banners, recently viewed. It is computed and has no version (`GET /storefront/design` answers `version: null`), so it does
not count as a design the merchant made, and it goes with the last sample product. The editor's first draft starts from it.

## In the admin

The dashboard's setup guide, the product, order and customer lists and each sample's own page say what is a sample
(`apps/admin/src/components/samples/`), with one removal dialog that counts what will go. A sample order's page keeps only
copying, printing and reporting; everything else is off with its reason.

## Removing

`GET /api/v1/admin/samples` answers the state and what is left; `DELETE` removes it (capability `settings.manage`, dashboard
only for AI apps). Everything still marked is deleted for good, with stock movements, cart lines and media rows. An
item stays, and is the shop's own from then on, when it was edited, when a real order or a sales invoice names the product,
when a coupon is limited to it (losing it would widen the coupon to the whole shop), or when the category still holds something. The shared photo files stay. Repeating it is harmless.
