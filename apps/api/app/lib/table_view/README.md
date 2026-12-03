# TableView — unified list query primitive

Server-side primitive that gives every list endpoint a single filter / sort / pagination
grammar. Mirrors the technance-backend `table-view` package; the client twin lives at
[`apps/admin/src/lib/table-view/`](../../../../admin/src/lib/table-view/).

## Wire grammar

```
GET /resource
    ?page=2
    &limit=50
    &sort[]=created_at:desc
    &sort[]=id:asc
    &filter[]=status:eq:processing
    &filter[]=created_at:between:2026-01-01,2026-05-26
    &filter[]=billing_email:ilike:%@raayti.dev
    &filterOr[]=tags:in:vip,whale
    &filterOr[]=lifetime_spend:gte:10000000
```

- `filter[]` joins with AND. `filterOr[]` joins with OR. Combined: `(AND clauses) AND (OR clauses)`.
- `field:value` is shorthand for `field:eq:value`.
- Void ops without a value: `created_at:isnull`, `description:notnull`.
- Sort direction is case-insensitive.
- All values URL-decoded server-side before parsing.

### Operators

19 operators across 7 categories:

| Category   | Operators                                              |
|------------|--------------------------------------------------------|
| equality   | `eq`, `neq`                                            |
| ordering   | `gt`, `gte`, `lt`, `lte`                               |
| substring  | `like`, `ilike`, `nlike`, `nilike`                     |
| contains   | `inc`, `iinc`, `ninc`, `niinc` (auto-wraps with `%v%`) |
| set        | `in`, `nin`                                            |
| range      | `between` (exactly two comma-separated values)         |
| null       | `isnull`, `notnull` (no value slot)                    |

### Column-type → operator matrix

Validation rejects mismatches at the schema layer (returns 422 with a per-field message):

| Column type              | Allowed ops                                                                  |
|--------------------------|------------------------------------------------------------------------------|
| `boolean`                | `eq`, `neq`, `isnull`, `notnull`                                             |
| `number` / `bigint` / `decimal` | universal + `gt`, `gte`, `lt`, `lte`, `in`, `nin`, `between`          |
| `datetime` / `date`      | universal + `gt`, `gte`, `lt`, `lte`, `between`                              |
| `string` / `uuid`        | universal + `like` family + `inc` family + `in`, `nin`, `between`            |
| `enum`                   | `eq`, `neq`, `isnull`, `notnull`, `in`, `nin`                                |
| `json`                   | universal only                                                               |

## Authoring a view

```ts
// apps/api/app/table_views/admin/orders.ts
import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import { ORDER_STATUS_VALUES } from "#enums/order_status";
import Order from "#models/order";

export const adminOrdersView = createTableView({
    model: Order,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        order_number: { type: "bigint", filterable: true, orderable: true },
        status: {
            type: "enum",
            values: ORDER_STATUS_VALUES as unknown as readonly string[],
            filterable: true,
            orderable: true,
        },
        customer_id: { type: "bigint", filterable: true, orderable: false },
        billing_email: { type: "string", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
        grand_total: { type: "bigint", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type AdminOrdersViewQuery = InferTableViewQuery<typeof adminOrdersView>;
```

- `columns` keys are wire/URL field names; `column?: string` overrides the SQL identifier
  when they differ. Pass the whole object `as const` for literal-type inference.
- `defaultSort` fires only when the wire `sort[]` array is absent — populates `parsed.sort`
  inside the validator.
- `through: { table, foreignKey, column }` filters a column of a child table without a join:
  `<pk> IN (SELECT foreignKey FROM table WHERE column …)`, so a one-to-many link never duplicates
  rows (admin orders' `coupon_id` → `order_coupon_lines`). Filter-only.
- `view.applyFilters(builder, parsed)` layers only `filter[]` / `filterOr[]` (no sort, no paging),
  for aggregates over the list's rows. Status-tab counts endpoints (`reviews/counts`,
  `orders/counts`) take the list's filters this way, minus the status field
  (`withoutField(parsed, "status")`), so a scoped list's tabs count the scope.

## Default sorts

Every view declares one `defaultSort`: the order a request without `sort[]` gets. The runtime
always appends the model's primary key (`id desc`) after it, so rows that tie on the sort (an
import that stamped hundreds of reviews with one `created_at`) keep one order and changing the
page size or the page never shows a different set of rows. Leading boolean keys are groupings,
not sorts (pinned segments first, the fallback zone last). An explicit `id asc` stays where the
list reads oldest-first.

The admin draws the same default in each grid's header from the first paint (the URL stays
clean): [`apps/admin/src/lib/table-view/default-sorts.json`](../../../../admin/src/lib/table-view/default-sorts.json),
kept equal to the views by [`admin_default_sorts.spec.ts`](../../../tests/unit/table_view/admin_default_sorts.spec.ts).
Change a default in both, or the spec fails.

| List | Default | Why |
|------|---------|-----|
| admin orders | `created_at desc` | the newest order is the one to handle |
| admin products | `created_at desc` | the product just added is the one being worked on; `updated_at` would move a row to the top under a quick edit |
| admin customers | `created_at desc` | new sign-ups first (last order is an aggregate, offered as a filter) |
| admin coupons | `created_at desc` | the coupon just made |
| admin reviews | `created_at desc` | the moderation queue reads newest first |
| admin pages | `updated_at desc` | content pages are found by what was last edited |
| admin media | `created_at desc` | the last upload |
| admin sent messages | `created_at desc` | a log, newest first (was `id desc`) |
| admin notifications, product alerts, customer notes, order notes | `created_at desc` | timelines of notes read newest first (order notes were `id desc`) |
| admin returns | `requested_at desc` | newest request first (was `id desc`, wrong for imported returns) |
| admin refunds, payment attempts | `created_at desc` | per-order history, newest first (were `id desc`) |
| admin order history | `occurred_at asc` | the status timeline reads top-down, oldest first |
| admin customer segments | `is_pinned desc, name asc` | pinned segments, then alphabetical |
| admin customer tags, tax classes | `name asc` | short reference lists picked by name |
| admin categories, brands, tags, shipping classes, attribute terms, variations | `menu_order asc, id asc` | their drag-and-drop position (the workbenches sort brands / tags / attributes by name in the browser over the whole set) |
| admin attributes | `id asc` | the order they were added (no translated name column to sort by on the server) |
| admin payment gateways | `ordering asc, id asc` | the checkout order the owner dragged |
| admin tax rates | `priority asc, ordering asc, id asc` | the order rates are applied |
| admin shipping zones | `is_fallback asc, name asc` | zones by name, the catch-all zone last |
| admin shipping methods | `title_default asc` | by name |
| stock report (not a TableView) | `stock asc` | lowest stock first, untracked items last: the rows to restock (ties by inventory id) |
| account orders, reviews, order notes | `created_at desc` | the shopper's latest first (were `id desc`) |
| account returns | `requested_at desc` | the latest request first |
| account downloads, wishlist items, recently viewed, product alerts | newest first | as declared |
| account addresses | default address first, last used, then `id asc` | the controller pre-orders; the view adds the tail |
| composer versions | `number desc` | the latest published version first |
| platform tenants, invoices / payments, subscriptions | newest first / `current_period_end asc` | the console's queue order |

Lists that are not TableViews order explicitly and end on their id: coupon redemptions, marketing
consent history, status history, the customer timeline's sources, downloads, import / export
history, import rows, the Composer pickers, wishlist items. Report tables sort in memory through
`sortRows(rows, key, dir, tiebreak)`, which ties on the row's id and puts missing values last.

## Validator + controller

```ts
// apps/api/app/validators/admin/order_validator.ts
import vine from "@vinejs/vine";
import { adminOrdersView } from "#table_views/admin/orders";

export const adminOrderListValidator = vine.compile(
    vine.object({
        ...adminOrdersView.schema.getProperties(),
        // endpoint extensions outside the TableView grammar:
        q: vine.string().trim().minLength(1).maxLength(120).optional(),
        trashed: vine.boolean().optional(),
    }),
);
```

```ts
// apps/api/app/controllers/admin/orders_controller.ts
import { adminOrdersView, type AdminOrdersViewQuery } from "#table_views/admin/orders";

async index(ctx: HttpContext) {
    const payload = (await ctx.request.validateUsing(adminOrderListValidator)) as AdminOrdersViewQuery & {
        q?: string;
        trashed?: boolean;
    };

    /** Controller owns the soft-delete + preload + free-text-search scopes — the view applies
     * the operator-supplied predicates on top of this pre-scoped builder. */
    const builder = Order.query()
        .whereNull("orders.deleted_at")
        .preload("lineItems")
        .preload("couponLines");

    if (payload.q !== undefined) {
        const needle = `%${payload.q.toLowerCase()}%`;
        builder.where((sub) => sub.whereRaw("LOWER(billing_email) LIKE ?", [needle]));
    }

    const { data, meta } = await adminOrdersView.run<Order>(builder, payload);
    return { data: data.map((o) => new OrderTransformer(o).forList()), meta };
}
```

## Run-time overrides

For trusted scopes that must not be exposed to the URL — tenant IDs, locale, role gates — pass
them as `run()` overrides. Overrides win on conflict with wire-supplied filters on the same
field, and they bypass the filterable/orderable whitelist for fields the view didn't have to
know about.

```ts
const { data, meta } = await userAffiliateCodesView.run(builder, parsed, {
    filter: { ownerUserId: { op: "eq", value: ctx.auth.user!.id } },
});
```

## Relations (v1: one level)

Single-level relation joins compose into the builder automatically:

```ts
export const adminCustomersView = createTableView({
    model: Customer,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    relations: {
        user: {
            columns: {
                email: { type: "string", filterable: true, orderable: true },
            },
        },
    },
});

// wire: ?filter[]=user.email:ilike:%@raayti.dev
// sql:  inner join "users" ... where "users"."email" ILIKE '%@raayti.dev'
```

The runtime adds each relation's JOIN at most once regardless of how many filter / sort
entries reference its columns. Multi-level relations (`customer.country.code`) are deferred
to v2.

## Endpoint extensions

Many endpoints need filters that don't fit a per-field predicate — multi-column free-text
search, aggregate having-clauses, existence checks across joined tables, bespoke tab scopes,
soft-delete flips, response-shape flags. **Keep these as top-level wire params on the
validator**, layered on top of the TableView surface:

```ts
export const adminCustomerListValidator = vine.compile(
    vine.object({
        ...adminCustomersView.schema.getProperties(),
        q: vine.string().trim().minLength(1).maxLength(120).optional(),
        tab: vine.enum(["any", "account", "guest", "big", "new", "inactive", "no_address", "trashed"]).optional(),
        cities: csvArray().optional(),
        opt_in_email: vine.boolean().optional(),
        has_national_id: vine.boolean().optional(),
        with_orders: vine.boolean().optional(),
        order_count_min: vine.number().min(0).optional(),
        // …
    }),
);
```

The controller handles these manually before calling `view.run(builder, payload)`.

## OpenAPI

Reference the shared parameter components on each migrated endpoint:

```yaml
parameters:
    - $ref: "../../../common/components/parameters/table-view/Page.yaml"
    - $ref: "../../../common/components/parameters/table-view/Limit.yaml"
    - $ref: "../../../common/components/parameters/table-view/Filter.yaml"
    - $ref: "../../../common/components/parameters/table-view/FilterOr.yaml"
    - $ref: "../../../common/components/parameters/table-view/Sort.yaml"
```

Enumerate the endpoint's allowed filterable / orderable fields in the path's `description`
so the rendered docs make the contract honest. The view's `view.allowedFields` accessor
returns the sorted lists for tooling that wants the machine form.

## Testing

The primitive ships with:

- **Unit tests** for the validators ([validators.spec.ts](../../../tests/unit/table_view/validators.spec.ts))
  — every grammar branch, every op, every type-validity rejection. 32 cases.
- **Runtime tests** ([runtime.spec.ts](../../../tests/unit/table_view/runtime.spec.ts))
  — each operator's SQL shape via `query.toQuery()`, AND vs OR composition, override behaviour,
  relation join idempotency. 22 cases.

Migrated endpoints add functional Japa coverage — see
[`tests/functional/admin/orders.spec.ts`](../../../tests/functional/admin/orders.spec.ts) for
the reference shape: 401, 403, happy-path with `assertAgainstApiSpec`, plus one test per
meaningful filter dimension + OR composition + 422 paths.

## Limitations to know

- **Multi-level relations and join-condition extras (e.g. `kind = 'billing'` on `order_addresses`)
  are out of scope for v1.** Stay controller-side via `whereExists` until a real second-level
  need lands.
- **The default snake-case naming strategy renames `getMeta()` keys** (`current_page`,
  `per_page`). The runtime reads paginator instance properties directly (`paginator.currentPage`,
  `.perPage`) so the meta shape stays consistent regardless of the project's naming strategy.

## Migration status

Every paginated list endpoint on the API speaks the unified wire grammar
(`page` / `limit` / `filter[]` / `filterOr[]` / `sort[]`), returns the
`{ data, meta: { page, limit, total, lastPage } }` envelope, and goes through
`view.compileStrict({ extras })` so unknown top-level query keys return 422 instead of
silently dropping. The wire param for free-text search is `q` everywhere it exists.

**Admin:**

- `GET /api/v1/admin/orders` — full migration incl. date-picker adapter
- `GET /api/v1/admin/customers` — simple per-column filters on TableView; `tab` / `q` / tags /
  aggregate-based filters stay as declared endpoint extras
- `GET /api/v1/admin/catalog/products` — sort + pagination + col filters; `name` and
  `stock_quantity` use the primitive's `sortRaw` hook for joined-subquery ORDER BYs;
  `applyListSort` / `SORTABLE_COLUMNS` are gone; `maxLimit: 500` (the reviews product-lookup
  stopgap pulls `limit=200`)
- `GET /api/v1/admin/catalog/brands` / `categories` / `tags` — `used_count` is an orderable
  column via `sortRaw`; `q` searches slug + translated name; `defaultLimit: 100`, `maxLimit: 500`
  (selector / tree pickers fetch the whole set in one shot, e.g. `useCategoriesTree` → `limit=500`)
- `GET /api/v1/admin/catalog/attributes` + `attributes/:id/terms` — `maxLimit: 500` (selector lists)
- `GET /api/v1/admin/catalog/variations` — sub-resource scoped by `product_id` + soft-delete;
  `maxLimit: 500` (the grid renders every version of a product in one shot)
- `GET /api/v1/admin/catalog/tax-classes` / `shipping-classes` — `maxLimit: 500` (selector lists)
- `GET /api/v1/admin/payment-attempts`
- `GET /api/v1/admin/coupons` — bulk of per-column filters move; tab / `q` /
  has_*_constraints / brand pivot stay as extras
- `GET /api/v1/admin/orders/:order_id/refunds` — sub-resource
- `GET /api/v1/admin/orders/:order_id/notes` — sub-resource; `type` keyword alias retained as
  an extra
- `GET /api/v1/admin/orders/:order_id/history` — sub-resource
- `GET /api/v1/admin/customer-tags` — `?q=` prefix-search retained as an extra for the combobox UX
- `GET /api/v1/admin/customers/:customer_id/notes` — sub-resource
- `GET /api/v1/admin/customers/:id/timeline` — stitched in-controller; the wire grammar /
  envelope still match (post-merge pagination + inline strict-keys validation)
- `GET /api/v1/admin/customer-segments` — owner-scope pre-applied as a security invariant
- `GET /api/v1/admin/catalog/reviews` — moderation queue
- `GET /api/v1/admin/media` — `q` multi-col free-text + bespoke WP-style extras (`type`
  MIME-group, `month` window, `uploaded_by`); `defaultLimit: 60`
- `GET /api/v1/admin/payment-gateways`

**Account-side (storefront-facing):**

- `GET /api/v1/account/orders`
- `GET /api/v1/account/orders/:order_id/history` — `viewOrder` ability + parent-id pre-scope
- `GET /api/v1/account/orders/:order_id/notes` — `visibility = 'customer'` pre-scope
- `GET /api/v1/account/addresses` — customer-scope pre-scope; `field_metadata` lives as a
  top-level sibling of `data`/`meta` (was previously under `meta.field_metadata`)
- `GET /api/v1/account/downloads` — customer-scope + active-grant predicate pre-scope

All known follow-up work has landed in this PR. The FE list pages
(`orders-list`, `customers-list`, `products-list`, `reviews-list`, `coupons-list`) are on
the new composition pattern (`useTableView` for URL state + `useColumnState` for persisted
UI + `useSelectionState` for selection); the legacy `useDataTable` hook is deleted.
