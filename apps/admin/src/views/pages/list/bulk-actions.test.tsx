import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPageBulkItem, AdminPageSummary, PageReference } from "#/lib/queries/pages";
import { reasonOf } from "#/test/button-reason";
import { TestShop } from "#/test/shop-fixture";

import en from "../../../../messages/en.json";

const toastAdd = vi.fn();
vi.mock("#/components/ui/toast", () => ({ toast: { add: (...args: unknown[]) => toastAdd(...args) } }));
vi.mock("#/lib/i18n/navigation", () => ({
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const { PageBulkActions } = await import("./bulk-actions");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The Pages bulk bar's wiring: the actions each tab offers, the request each one sends, the one
 * toast that reports done + skipped pages, skipped pages staying selected, and the permanent-delete
 * confirm listing the pages that are still linked.
 */

const FOOTER: PageReference = {
    surface: "design_published",
    page_id: null,
    post_id: null,
    page_key: "footer",
    section_id: "d_footer_links",
    label: { fa: "طراحی فروشگاه", en: "Shop design" },
};

const summary = (id: number, en: string): AdminPageSummary => ({
    id,
    slug: `p-${id}`,
    url_path: `/pages/p-${id}`,
    title: { fa: en, en },
    visible: true,
    display_status: "published",
    has_unpublished_changes: false,
    noindex: false,
    template_key: "bazaar",
    preset: "blank",
    published_at: null,
    scheduled_publish_at: null,
    updated_at: "2026-11-01T00:00:00.000Z",
    deleted_at: null,
});

const PAGES = new Map([
    [1, summary(1, "About")],
    [2, summary(2, "Terms")],
    [3, summary(3, "FAQ")],
]);

let container: HTMLDivElement;
let root: Root;
let requests: Array<{ method: string; url: string; body: unknown }>;
let bulkResults: AdminPageBulkItem[];
let referencesById: Map<number, PageReference[]>;

const item = (id: number, overrides: Partial<AdminPageBulkItem> = {}): AdminPageBulkItem => ({
    id,
    ok: true,
    changed: true,
    code: null,
    message: null,
    references: [],
    page: null,
    ...overrides,
});

beforeEach(() => {
    toastAdd.mockReset();
    document.cookie = "admin_csrf=test-csrf";
    requests = [];
    bulkResults = [];
    referencesById = new Map();
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            requests.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
            const refs = /pages\/(\d+)\/references/.exec(url);
            const payload = refs
                ? { data: referencesById.get(Number(refs[1])) ?? [] }
                : { data: { action: "x", results: bulkResults, succeeded: 0, failed: 0 } };
            return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
        }),
    );
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
    });
}

async function render(tab: "all" | "trash", selected: number[], handlers: { onSelect?: () => void; onClear?: () => void } = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSelect = vi.fn(handlers.onSelect);
    const onClear = vi.fn(handlers.onClear);
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryClientProvider client={client}>
                    <TestShop>
                        <PageBulkActions
                            selectedIds={new Set(selected.map(String))}
                            onSelect={onSelect}
                            onClear={onClear}
                            tab={tab}
                            pageOf={(id) => PAGES.get(id)}
                        />
                    </TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    return { onSelect, onClear };
}

const button = (action: string) => document.body.querySelector<HTMLButtonElement>(`[data-testid=pages-bulk-${action}]`);
const bulkRequests = () => requests.filter((request) => request.url.includes("pages/bulk"));

describe("PageBulkActions", () => {
    it("offers the active-tab actions, and Restore + Delete permanently in the trash", async () => {
        await render("all", [1]);
        expect(["show", "hide", "duplicate", "trash"].map((action) => button(action) !== null)).toEqual([true, true, true, true]);
        expect(button("restore")).toBeNull();
        expect(button("publish")).toBeNull();
        await render("trash", [1]);
        expect(button("restore")).not.toBeNull();
        expect(button("delete")).not.toBeNull();
        expect(button("trash")).toBeNull();
    });

    it("hide posts one bulk request with every selected id and toasts the outcome", async () => {
        bulkResults = [item(1), item(2)];
        const { onClear } = await render("all", [1, 2]);
        await act(async () => button("hide")!.click());
        await flush();
        expect(bulkRequests()).toHaveLength(1);
        expect(bulkRequests()[0]).toMatchObject({ method: "POST", body: { action: "hide", ids: [1, 2] } });
        expect(toastAdd).toHaveBeenCalledWith(
            expect.objectContaining({ title: "2 pages hidden from the store", data: { tone: "success" } }),
        );
        expect(onClear).toHaveBeenCalledOnce();
    });

    it("a partial run names why pages were skipped and keeps them selected", async () => {
        bulkResults = [item(1), item(2, { ok: false, changed: false, code: "E_PAGE_NEVER_PUBLISHED" })];
        const { onSelect, onClear } = await render("all", [1, 2]);
        await act(async () => button("show")!.click());
        await flush();
        expect(toastAdd).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "1 page shown on the store",
                description: "1 skipped: never published (publish it in the Composer first)",
                data: { tone: "warning" },
            }),
        );
        expect(onSelect).toHaveBeenCalledWith(new Set(["2"]));
        expect(onClear).not.toHaveBeenCalled();
    });

    it("trash confirms first, then reports a page skipped because it is linked from the footer", async () => {
        bulkResults = [
            item(1),
            item(2),
            item(3),
            item(4, { ok: false, changed: false, code: "E_PAGE_REFERENCED", references: [FOOTER] }),
        ];
        await render("all", [1, 2, 3, 4]);
        await act(async () => button("trash")!.click());
        await flush();
        expect(bulkRequests()).toHaveLength(0);
        expect(document.body.textContent).toContain("Move 4 pages to the trash?");
        const confirm = document.body.querySelector<HTMLButtonElement>("[data-testid=page-dialog-confirm]")!;
        await act(async () => confirm.click());
        await flush();
        expect(bulkRequests()[0]?.body).toEqual({ action: "trash", ids: [1, 2, 3, 4] });
        expect(toastAdd).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "3 pages moved to the trash",
                description: "1 skipped: linked from Shop footer",
            }),
        );
    });

    it("delete permanently lists the linked pages, offers to delete the rest, and sends every id", async () => {
        referencesById = new Map([[2, [FOOTER]]]);
        bulkResults = [item(1), item(2, { ok: false, changed: false, code: "E_PAGE_REFERENCED", references: [FOOTER] })];
        await render("trash", [1, 2]);
        await act(async () => button("delete")!.click());
        await flush();
        const blocked = document.body.querySelector("[data-testid=pages-bulk-blocked]");
        expect(blocked?.textContent).toContain("Terms");
        expect(blocked?.textContent).toContain("Linked from Shop footer");
        expect(blocked?.textContent).not.toContain("About");
        const confirm = document.body.querySelector<HTMLButtonElement>("[data-testid=page-dialog-confirm]")!;
        expect(confirm.textContent).toContain("Delete 1 page");
        expect(reasonOf(confirm)).toBeNull();
        await act(async () => confirm.click());
        await flush();
        expect(bulkRequests()[0]?.body).toEqual({ action: "delete", ids: [1, 2] });
    });

    it("delete permanently is disabled when every selected page is still linked", async () => {
        referencesById = new Map([[1, [FOOTER]]]);
        await render("trash", [1]);
        await act(async () => button("delete")!.click());
        await flush();
        expect(document.body.textContent).toContain(en.Pages.bulk.deleteAllBlocked);
        const confirm = document.body.querySelector<HTMLButtonElement>("[data-testid=page-dialog-confirm]")!;
        expect(reasonOf(confirm)).toBe(en.Pages.bulk.deleteAllBlocked);
    });

    it("a failed request toasts the error and changes nothing", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "boom" }] }), { status: 500 })),
        );
        const { onClear } = await render("all", [1]);
        await act(async () => button("duplicate")!.click());
        await flush();
        expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: en.Pages.bulk.failed, data: { tone: "error" } }));
        expect(onClear).not.toHaveBeenCalled();
    });
});
