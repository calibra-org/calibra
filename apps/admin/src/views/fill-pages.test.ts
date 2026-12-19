import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * List pages fill the viewport (`apps/admin/AGENTS.md` → "List pages fill the viewport"): their root
 * is panel-kit's `<FillPage>`, so `<main>` stops scrolling and the table scrolls inside its card.
 * Documents (dashboards, reports, settings forms, detail pages) keep page scroll and must not use it.
 * A source scan is enough to catch a list page sliding back to a plain `<section>` root.
 */
/** Vitest runs from the app root (`apps/admin`). */
const VIEWS = join(process.cwd(), "src/views");

const LIST_VIEWS = [
    "coupons/list/coupons-list.tsx",
    "customers/list/customers-list.tsx",
    "marketing/collections/collections-view.tsx",
    "marketing/deals/deals-view.tsx",
    "media/media-view.tsx",
    "messages/messages-log.tsx",
    "orders/list/orders-list.tsx",
    "pages/list/pages-list.tsx",
    "posts/categories/post-categories-view.tsx",
    "posts/comments/post-comments-list.tsx",
    "posts/list/posts-list.tsx",
    "posts/tags/post-tags-list.tsx",
    "products/attributes/attributes-view.tsx",
    "products/brands/brands-view.tsx",
    "products/categories/categories-view.tsx",
    "products/list/products-list.tsx",
    "products/reviews/reviews-list.tsx",
    "products/tags/tags-view.tsx",
    "returns/returns-list.tsx",
    "analytics/stock/stock-view.tsx",
];

/** View folders that are documents: a `<FillPage>` there would clip a form or a report. */
const DOCUMENT_FOLDERS = ["analytics", "dashboard", "profile", "settings", "store-config"];

function filesUnder(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return filesUnder(path);
        return path.endsWith(".tsx") && !path.endsWith(".test.tsx") ? [path] : [];
    });
}

describe("fill-height list pages", () => {
    it.each(LIST_VIEWS)("%s renders a <FillPage> root", (file) => {
        const source = readFileSync(join(VIEWS, file), "utf8");
        expect(source).toMatch(/return \(\s*<FillPage[\s>]/);
    });

    it("documents never fill the viewport", () => {
        const offenders = DOCUMENT_FOLDERS.flatMap((folder) => filesUnder(join(VIEWS, folder)))
            /** The stock report is a list (a data grid of current stock, no chart), so it fills like one. */
            .filter((path) => !LIST_VIEWS.includes(relative(VIEWS, path)))
            .filter((path) => /<FillPage[\s>]/.test(readFileSync(path, "utf8")))
            .map((path) => relative(VIEWS, path));
        expect(offenders).toEqual([]);
    });
});
