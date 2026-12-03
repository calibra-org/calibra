import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminDeal } from "#/lib/queries/marketing";

import messages from "../../../../messages/en.json";

/** React only flushes `act` batches synchronously when this flag is set. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
};

const apiMutate = vi.fn();
vi.mock("#/lib/queries/api-client", () => ({
    apiGet: vi.fn(),
    apiMutate: (...args: unknown[]) => apiMutate(...args),
    proxyErrorMessage: () => null,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const { DealSheet } = await import("./deal-sheet");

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

async function render(props: { deal: AdminDeal; rows?: AdminDeal[]; onNavigate?: (deal: AdminDeal) => void }) {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    await act(async () => {
        root.render(
            <QueryClientProvider client={client}>
                <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Tehran">
                    <DealSheet open deal={props.deal} rows={props.rows} onNavigate={props.onNavigate} onClose={() => {}} />
                </NextIntlClientProvider>
            </QueryClientProvider>,
        );
    });
    /** The sheet portals its popup in after mount; wait for its form. */
    for (let attempt = 0; attempt < 20 && document.getElementById("deal-sheet-form") === null; attempt += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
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
        const onNavigate = vi.fn();
        await render({ deal: first, rows: [first, second], onNavigate });
        await act(async () => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
        });
        expect(onNavigate).toHaveBeenCalledWith(second);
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
