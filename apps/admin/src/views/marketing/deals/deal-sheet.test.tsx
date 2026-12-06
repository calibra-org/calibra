import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsAdapter } from "nuqs/adapters/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminDeal } from "#/lib/queries/marketing";
import { TestShop } from "#/test/shop-fixture";

import messages from "../../../../messages/en.json";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

const apiMutate = vi.fn();
/** The deals the sheet can load by id (`GET deals/:id`). */
let byId = new Map<number, AdminDeal>();
vi.mock("#/lib/queries/api-client", () => ({
    setActiveShop: () => undefined,
    getActiveShop: () => null,
    apiGet: async (path: string) => {
        const deal = byId.get(Number(path.split("/")[1]));
        if (deal === undefined) throw Object.assign(new Error("404"), { status: 404 });
        return { data: deal };
    },
    proxyErrorStatus: (error: { status?: number }) => error.status,
    apiMutate: (...args: unknown[]) => apiMutate(...args),
    proxyErrorMessage: () => null,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const { dealSheet } = await import("./deal-sheet-definition");

/** Stands in for the deals list: publishes its rows' order for J / K. */
function Rows({ rows }: { rows: AdminDeal[] }) {
    dealSheet.usePublishSequence(rows.map((row) => ({ id: row.id })));
    return null;
}

function deal(overrides: Partial<AdminDeal>): AdminDeal {
    return {
        id: 1,
        product: { id: 10, name: "Phone", sku: "DK-1", type: "simple", image_url: null },
        variation: null,
        deal_price: 900_000,
        regular_price: 1_000_000,
        normal_price: 1_000_000,
        discount_percent: 10,
        starts_at: "2026-11-01T08:00:00Z",
        ends_at: "2026-11-20T08:00:00Z",
        quantity_cap: 20,
        quantity_sold: 5,
        sold_percent: 25,
        remaining: 15,
        per_order_limit: null,
        is_active: true,
        position: 0,
        status: "ended",
        ...overrides,
    } as AdminDeal;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    apiMutate.mockReset();
    apiMutate.mockResolvedValue({ data: {} });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

/** Opens `?sheets=deals.detail~<id>` over a page that holds `rows`. */
async function render(props: { deal: AdminDeal; rows?: AdminDeal[] }) {
    byId = new Map([...(props.rows ?? []), props.deal].map((row) => [row.id, row]));
    window.history.replaceState(null, "", `/marketing/deals?sheets=deals.detail~${props.deal.id}`);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <TestShop>
                    <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Tehran">
                        <NuqsAdapter>
                            <Rows rows={props.rows ?? []} />
                            <dealSheet.Host />
                        </NuqsAdapter>
                    </NextIntlClientProvider>
                </TestShop>
            </QueryClientProvider>,
        );
    });
    /** The sheet portals in after mount and its content chunk loads lazily; wait for its form. */
    for (let attempt = 0; attempt < 60 && document.getElementById("deal-sheet-form") === null; attempt += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
        });
    }
}

describe("DealSheet", () => {
    it("leads an ended deal with how long ago it ended and an Extend action", async () => {
        await render({ deal: deal({ status: "ended", ends_at: new Date(Date.now() - 3 * 86_400_000 - 1000).toISOString() }) });
        expect(document.body.textContent).toContain("This deal ended 3 days ago.");
        const extend = [...document.querySelectorAll("button")].find((button) => button.textContent === "Extend");
        expect(extend).toBeDefined();
    });

    it("does not show the ended callout on a live deal", async () => {
        await render({ deal: deal({ status: "live", ends_at: new Date(Date.now() + 86_400_000).toISOString() }) });
        expect(document.body.textContent).not.toContain("This deal ended");
    });

    it("steps to the next deal with J", async () => {
        const first = deal({ id: 1 });
        const second = deal({ id: 2, product: { id: 11, name: "Tablet", sku: null, type: "simple", image_url: null } });
        await render({ deal: first, rows: [first, second] });
        const length = window.history.length;
        await act(async () => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
        });
        for (let attempt = 0; attempt < 20 && !location.search.includes("deals.detail~2"); attempt += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 15));
            });
        }
        /** A lateral move replaces the history entry: Back leaves the sheet instead of replaying deals. */
        expect(location.search).toBe("?sheets=deals.detail~2");
        expect(window.history.length).toBe(length);
    });

    it("saves the window, cap and the deal price in one PATCH", async () => {
        await render({ deal: deal({ status: "live" }) });
        const form = document.getElementById("deal-sheet-form") as HTMLFormElement;
        await act(async () => {
            form.requestSubmit();
        });
        expect(apiMutate).toHaveBeenCalledTimes(1);
        const [method, path, options] = apiMutate.mock.calls[0] as [string, string, { body: Record<string, unknown> }];
        expect(method).toBe("PATCH");
        expect(path).toBe("deals/1");
        expect(options.body).toMatchObject({ deal_price: 900_000, quantity_cap: 20, per_order_limit: null });
        expect(typeof options.body.starts_at).toBe("string");
    });
});
