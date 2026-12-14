import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every single-record page renders through the record kit (`docs/detail-pages.md` §5.1): a
 * `<RecordPage` (archetypes A / B) or, for records edited from their list, a record sheet or dialog.
 * A source scan is enough to catch a page sliding back to `DetailPageShell` or a hand-rolled layout.
 * A new full-page record view joins `MIGRATED`.
 */
const VIEWS = join(process.cwd(), "src/views");

/** View file → why it is a record page (route). */
const MIGRATED: Record<string, string> = {
    "coupons/detail/coupon-editor.tsx": "/coupons/[id], /coupons/new",
    "products/detail/product-detail.tsx": "/products/[id], /products/new",
    "orders/detail/orders-detail.tsx": "/orders/[id]",
    "orders/new/new-order.tsx": "/orders/new",
    "customers/detail/customers-detail.tsx": "/customers/[id]",
    "returns/return-detail.tsx": "/returns/[id]",
    "marketing/collections/collection-editor.tsx": "/marketing/collections/[id], /marketing/collections/new",
    "pages/detail/page-settings.tsx": "/pages/[id]",
    "pages/create/page-create.tsx": "/pages/new",
    "posts/editor/post-editor.tsx": "/posts/[id]",
    "posts/editor/post-create.tsx": "/posts/new",
    "store-config/payments/payment-gateway-detail-view.tsx": "/payments/[code]",
};

describe("record pages render through RecordPage", () => {
    it.each(Object.entries(MIGRATED))("%s (%s)", (file) => {
        const source = readFileSync(join(VIEWS, file), "utf8");
        expect(source).toMatch(/<RecordPage[\s>]/);
        expect(source).not.toMatch(/DetailPageShell|DraggableSectionGrid|SectionCard/);
    });
});
