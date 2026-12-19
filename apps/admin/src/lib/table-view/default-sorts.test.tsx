import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable as SimpleDataTable } from "#/components/DataTable";
import type { ColumnDef } from "#/components/ui/data-grid";
import type { SortState } from "#/components/ui/data-grid/types";
import { buildCouponColumns } from "#/views/coupons/list/columns";
import { buildCustomerColumns } from "#/views/customers/list/columns";
import { buildOrderColumns } from "#/views/orders/list/columns";
import { buildPageColumns } from "#/views/pages/list/columns";
import { buildPostCommentColumns } from "#/views/posts/comments/columns";
import { buildPostColumns } from "#/views/posts/list/columns";
import { buildPostTagColumns } from "#/views/posts/tags/columns";
import { buildProductColumns } from "#/views/products/list/columns";
import { buildReviewColumns } from "#/views/products/reviews/columns";

import fa from "../../../messages/fa.json";

import { defaultSortFor, effectiveSort, type ListSortKey, sortToWire } from "./default-sorts";
import DEFAULT_SORTS from "./default-sorts.json";

vi.mock("#/lib/i18n/navigation", () => ({
    Link: () => null,
    getPathname: () => "/",
    usePathname: () => "/",
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function render(node: ReactNode) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="fa" messages={fa}>
                {node}
            </NextIntlClientProvider>,
        );
    });
}

describe("effectiveSort / sortToWire", () => {
    it("shows the list's default, marked, when the URL names no sort", () => {
        expect(effectiveSort([], "admin/orders")).toEqual({ id: "created_at", direction: "desc", isDefault: true });
    });

    it("shows the URL's sort when there is one", () => {
        expect(effectiveSort([{ field: "grand_total", dir: "asc" }], "admin/orders")).toEqual({
            id: "grand_total",
            direction: "asc",
        });
    });

    it("keeps the URL clean for the default and for a cleared sort", () => {
        expect(sortToWire({ id: "created_at", direction: "desc" }, "admin/orders")).toEqual([]);
        expect(sortToWire(undefined, "admin/orders")).toEqual([]);
        expect(sortToWire({ id: "created_at", direction: "asc" }, "admin/orders")).toEqual([{ field: "created_at", dir: "asc" }]);
    });

    it("has one entry per list, each a field and a direction", () => {
        for (const key of Object.keys(DEFAULT_SORTS) as ListSortKey[]) {
            const sort = defaultSortFor(key);
            expect(sort.field.length).toBeGreaterThan(0);
            expect(["asc", "desc"]).toContain(sort.dir);
        }
    });
});

/**
 * A stand-in for every list's column context: `sort` is the list's effective default, every
 * translator echoes its key, every handler is a no-op.
 */
function columnContext(sort: SortState): never {
    const t = (key: unknown) => String(key);
    return new Proxy(
        {},
        {
            get(_target, prop) {
                if (prop === "sort") return sort;
                if (prop === "locale") return "fa";
                if (prop === "sortLabels") return { asc: "asc", desc: "desc", hide: "hide" };
                if (prop === "then") return undefined;
                return t;
            },
        },
    ) as never;
}

const GRIDS: Array<{ key: ListSortKey; build: (ctx: never) => ColumnDef<never>[] }> = [
    { key: "admin/orders", build: buildOrderColumns as never },
    { key: "admin/products", build: buildProductColumns as never },
    { key: "admin/customers", build: buildCustomerColumns as never },
    { key: "admin/coupons", build: buildCouponColumns as never },
    { key: "admin/reviews", build: buildReviewColumns as never },
    { key: "admin/pages", build: buildPageColumns as never },
    { key: "admin/posts", build: buildPostColumns as never },
    { key: "admin/post_tags", build: buildPostTagColumns as never },
    { key: "admin/post_comments", build: buildPostCommentColumns as never },
];

describe("every data grid draws its default sort from the first paint", () => {
    for (const { key, build } of GRIDS) {
        it(`${key}: the default column carries the arrow, and only it`, () => {
            const sort = effectiveSort([], key);
            const columns = build(columnContext(sort));
            const active: string[] = [];
            for (const column of columns) {
                if (typeof column.header !== "function" || column.id === "select" || column.id === "actions") continue;
                const header = column.header as (ctx: unknown) => ReactNode;
                render(header({}));
                const trigger = container.querySelector("[data-sort-active]");
                if (trigger !== null) active.push(`${column.id}:${trigger.getAttribute("data-sort-active")}`);
            }
            expect(active).toHaveLength(1);
            expect(active[0]?.endsWith(`:${sort.direction}`)).toBe(true);
        });
    }

    it("the default sort offers no «clear sort» (it would land on the same order)", () => {
        const sort = effectiveSort([], "admin/orders");
        const date = buildOrderColumns(columnContext(sort)).find((column) => column.id === "date");
        render((date!.header as (ctx: unknown) => ReactNode)({}));
        const trigger = container.querySelector<HTMLButtonElement>("[data-sort-active]");
        expect(trigger?.getAttribute("data-sort-active")).toBe("desc");
        act(() => {
            trigger?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
            trigger?.click();
        });
        /** The menu did open (its asc / desc items are there), it just has no clear item. */
        const items = Array.from(document.querySelectorAll("[role='menuitem']")).map((item) => item.textContent);
        expect(items).toEqual(expect.arrayContaining(["asc", "desc"]));
        expect(items.join(" ")).not.toContain(fa.DataGrid.columns.clearSort);
    });
});

describe("simple tables mark the order their rows arrive in", () => {
    it("renders aria-sort and the arrow on the sorted column only", () => {
        render(
            <SimpleDataTable<{ id: number; name: string }>
                columns={[
                    { id: "name", header: "Name", cell: (row) => row.name },
                    { id: "slug", header: "Slug", cell: (row) => String(row.id) },
                ]}
                rows={[{ id: 1, name: "a" }]}
                getRowKey={(row) => row.id}
                emptyState={null}
                sort={{ column: "name", direction: defaultSortFor("admin/tax_classes").dir }}
            />,
        );
        const headers = Array.from(container.querySelectorAll("th"));
        expect(headers.map((th) => th.getAttribute("aria-sort"))).toEqual(["ascending", null]);
        expect(headers[0]?.querySelector("[data-sort-glyph='asc']")).not.toBeNull();
        expect(headers[1]?.querySelector("[data-sort-glyph]")).toBeNull();
    });
});
