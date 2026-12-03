import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every single-record page renders through the record kit (`docs/detail-pages.md` §5.1): a
 * `<RecordPage` (archetypes A / B) or, for records edited from their list, a record sheet or dialog.
 * A source scan is enough to catch a page sliding back to `DetailPageShell` or a hand-rolled layout.
 *
 * `MIGRATED` lists the views already on the kit. `PENDING` lists the ones the product, order and
 * half-A / half-B tracks still move; a track moves its rows from `PENDING` to `MIGRATED` (the todo
 * then turns into a real assertion). Nothing may be added back to `PENDING`.
 */
const VIEWS = join(process.cwd(), "src/views");

/** View file → why it is a record page (route). */
const MIGRATED: Record<string, string> = {
    "coupons/detail/coupon-editor.tsx": "/coupons/[id], /coupons/new",
    "marketing/collections/collection-editor.tsx": "/marketing/collections/[id], /marketing/collections/new",
    "pages/detail/page-settings.tsx": "/pages/[id]",
    "pages/create/page-create.tsx": "/pages/new",
};

const PENDING: Record<string, string> = {
    "products/detail/product-detail.tsx": "/products/[id], /products/new (§2)",
    "orders/detail/orders-detail.tsx": "/orders/[id] (§3)",
    "orders/new/new-order.tsx": "/orders/new (§4.B)",
    "customers/detail/customers-detail.tsx": "/customers/[id] (§4.B)",
    "returns/return-detail.tsx": "/returns/[id] (§4.B)",
    "store-config/payments/payment-gateway-detail-view.tsx": "/payments/[code] (§4.B)",
};

describe("record pages render through RecordPage", () => {
    it.each(Object.entries(MIGRATED))("%s (%s)", (file) => {
        const source = readFileSync(join(VIEWS, file), "utf8");
        expect(source).toMatch(/<RecordPage[\s>]/);
        expect(source).not.toMatch(/DetailPageShell|DraggableSectionGrid|SectionCard/);
    });

    for (const [file, route] of Object.entries(PENDING)) {
        it.todo(`${file} (${route})`);
    }

    it("a view is never both migrated and pending", () => {
        expect(Object.keys(MIGRATED).filter((file) => file in PENDING)).toEqual([]);
    });
});
