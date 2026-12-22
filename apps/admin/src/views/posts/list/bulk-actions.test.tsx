import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminPostBulkItem, PostTab } from "#/lib/queries/posts";
import { reasonOf } from "#/test/button-reason";
import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import en from "../../../../messages/en.json";

const toastAdd = vi.fn();
vi.mock("#/components/ui/toast", () => ({ toast: { add: (...args: unknown[]) => toastAdd(...args) } }));
vi.mock("#/lib/i18n/navigation", () => ({
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

const { PostBulkActions } = await import("./bulk-actions");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The Posts bulk bar's wiring: the actions each tab offers to whom, the request each one sends
 * (after a confirm for publish / trash / delete), the one toast that reports done + skipped posts
 * with the reason, and skipped posts staying selected.
 */

let container: HTMLDivElement;
let root: Root;
let requests: Array<{ method: string; url: string; body: unknown }>;
let bulkResults: AdminPostBulkItem[];

const item = (id: number, overrides: Partial<AdminPostBulkItem> = {}): AdminPostBulkItem => ({
    id,
    ok: true,
    changed: true,
    code: null,
    message: null,
    references: [],
    fields: [],
    ...overrides,
});

beforeEach(() => {
    toastAdd.mockReset();
    document.cookie = "admin_csrf=test-csrf";
    requests = [];
    bulkResults = [];
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const method = init?.method ?? "GET";
            requests.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
            const payload = url.includes("post-categories")
                ? { data: [{ id: 7, name: { fa: "راهنما", en: "Guides" }, depth: 0 }] }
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

async function render(tab: PostTab, selected: number[], options: { staff?: boolean } = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onSelect = vi.fn();
    const onClear = vi.fn();
    const shop = options.staff
        ? testShopValue({ role: "staff", capabilities: testCapabilities(["posts.publish", "team.manage"], "admin") })
        : testShopValue();
    await act(async () => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryClientProvider client={client}>
                    <TestShop value={shop}>
                        <PostBulkActions
                            selectedIds={new Set(selected.map(String))}
                            onSelect={onSelect}
                            onClear={onClear}
                            tab={tab}
                        />
                    </TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
    return { onSelect, onClear };
}

const button = (action: string) => document.body.querySelector<HTMLButtonElement>(`[data-testid=posts-bulk-${action}]`);
const bulkRequests = () => requests.filter((request) => request.url.includes("posts/bulk"));
/** The confirm dialog's button with this label (the bar has one of the same name). */
const confirmButton = (text: string) =>
    Array.from(document.body.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")).find(
        (node) => node.textContent?.trim() === text,
    );

describe("PostBulkActions", () => {
    it("offers publish and unpublish to an admin, never to staff, and Restore + Delete in the trash", async () => {
        await render("all", [1]);
        expect(["publish", "unpublish", "add_category", "add_tag", "trash"].map((action) => button(action) !== null)).toEqual([
            true,
            true,
            true,
            true,
            true,
        ]);
        await render("all", [1], { staff: true });
        expect(button("publish")).toBeNull();
        expect(button("unpublish")).toBeNull();
        expect(button("trash")).not.toBeNull();
        await render("trash", [1]);
        expect(button("restore")).not.toBeNull();
        expect(button("delete")).not.toBeNull();
        expect(button("trash")).toBeNull();
    });

    it("unpublish posts one bulk request with every selected id and toasts the outcome", async () => {
        bulkResults = [item(1), item(2)];
        const { onClear } = await render("published", [1, 2]);
        await act(async () => button("unpublish")!.click());
        await flush();
        expect(bulkRequests()).toHaveLength(1);
        expect(bulkRequests()[0]).toMatchObject({ method: "POST", body: { action: "unpublish", ids: [1, 2] } });
        expect(toastAdd).toHaveBeenCalledWith(
            expect.objectContaining({ title: "2 posts hidden from the store", data: { tone: "success" } }),
        );
        expect(onClear).toHaveBeenCalledOnce();
    });

    it("publish confirms first", async () => {
        bulkResults = [item(1)];
        await render("draft", [1]);
        await act(async () => button("publish")!.click());
        await flush();
        expect(bulkRequests()).toHaveLength(0);
        expect(document.body.textContent).toContain("Publish 1 post?");
        await act(async () => confirmButton(en.Posts.bulk.actions.publish)!.click());
        await flush();
        expect(bulkRequests()[0]?.body).toEqual({ action: "publish", ids: [1] });
    });

    it("a staff trash names the live posts only an admin can change and keeps them selected", async () => {
        bulkResults = [item(1), item(2, { ok: false, changed: false, code: "E_FORBIDDEN_CAPABILITY", fields: ["trash"] })];
        const { onSelect, onClear } = await render("all", [1, 2], { staff: true });
        await act(async () => button("trash")!.click());
        await flush();
        expect(document.body.textContent).toContain("Move 2 posts to the trash?");
        await act(async () => confirmButton(en.Posts.bulk.actions.trash)!.click());
        await flush();
        expect(bulkRequests()[0]?.body).toEqual({ action: "trash", ids: [1, 2] });
        expect(toastAdd).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "1 post moved to the trash",
                description: `1 skipped: ${en.Posts.bulk.reasons.needsAdmin}`,
                data: { tone: "warning" },
            }),
        );
        expect(onSelect).toHaveBeenCalledWith(new Set(["2"]));
        expect(onClear).not.toHaveBeenCalled();
    });

    it("add category opens its picker dialog, with Add off until a category is chosen", async () => {
        bulkResults = [item(1), item(2)];
        await render("all", [1, 2]);
        await act(async () => button("add_category")!.click());
        await flush();
        const apply = await vi.waitFor(() => {
            const node = document.body.querySelector<HTMLButtonElement>("[data-testid=posts-bulk-taxonomy-apply]");
            if (node === null) throw new Error("the dialog is not open yet");
            return node;
        });
        expect(reasonOf(apply)).toBe(en.Posts.bulk.categoryRequired);
        expect(document.body.textContent).toContain(en.Posts.bulk.categoryTitle);
    });

    it("a failed request toasts the error and changes nothing", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "boom" }] }), { status: 500 })),
        );
        const { onClear } = await render("published", [1]);
        await act(async () => button("unpublish")!.click());
        await flush();
        expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: en.Posts.bulk.failed, data: { tone: "error" } }));
        expect(onClear).not.toHaveBeenCalled();
    });
});
