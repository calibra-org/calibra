import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSalesStats } from "#/lib/queries/analytics";
import { TestShop } from "#/test/shop-fixture";

import fa from "../../../../messages/fa.json";

import { AnalyticsChrome } from "./analytics-chrome";
import { useReportFreshness } from "./analytics-shell";
import { FRESHNESS_SLOT_CLASS } from "./analytics-toolbar";

/**
 * The analytics toolbar's refresh: it refetches only the shown report's queries, asking the API for
 * fresh numbers (`fresh=1`, which recomputes past the report cache), and the freshness label moves
 * with the new `generated_at` inside a slot whose width never changes.
 */
const nav = vi.hoisted(() => ({ pathname: "/analytics/revenue" }));

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({
        children,
        href: _href,
        prefetch: _prefetch,
        ...props
    }: {
        children: ReactNode;
        href: string;
        prefetch?: unknown;
    }) => <a {...props}>{children}</a>,
    usePathname: () => nav.pathname,
    useLinkStatus: () => ({ pending: false }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as unknown as typeof ResizeObserver;

const WINDOW = { from: "2026-11-01", to: "2026-11-30" };
const T0 = Date.parse("2026-12-03T10:00:00Z");

let container: HTMLDivElement;
let root: Root;
let generatedAt: string;
const requests: URL[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    vi.setSystemTime(T0 + 24_000);
    generatedAt = new Date(T0).toISOString();
    requests.length = 0;
    vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
            const url = new URL(input, "http://admin.test");
            requests.push(url);
            if (url.searchParams.get("fresh") === "1") generatedAt = new Date(Date.now()).toISOString();
            return new Response(JSON.stringify({ totals: {}, intervals: [], comparison: null, generated_at: generatedAt }), {
                status: 200,
                headers: { "content-type": "application/json" },
            });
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
    vi.useRealTimers();
});

function RevenueReport() {
    const stats = useSalesStats(WINDOW);
    useReportFreshness(stats.data?.generated_at);
    return null;
}

/** Another report's query, cached but not on screen: the refresh must leave it alone. */
function seedInactive(client: QueryClient, otherFn: () => Promise<unknown>) {
    client.setQueryData(["analytics", "coupons-stats", { locale: "fa", ...WINDOW }], { generated_at: "x" });
    client.setQueryDefaults(["analytics", "coupons-stats"], { queryFn: otherFn });
}

async function flush() {
    for (let i = 0; i < 5; i += 1) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
        });
    }
}

function renderReport(client: QueryClient, body: ReactNode) {
    act(() =>
        root.render(
            <QueryClientProvider client={client}>
                <TestShop>
                    <NuqsTestingAdapter>
                        <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                            <AnalyticsChrome>{body}</AnalyticsChrome>
                        </NextIntlClientProvider>
                    </NuqsTestingAdapter>
                </TestShop>
            </QueryClientProvider>,
        ),
    );
}

const slot = () => container.querySelector<HTMLElement>("[data-analytics-freshness]")!;
const refresh = () => container.querySelector<HTMLButtonElement>("[data-analytics-refresh]")!;
const status = () => container.querySelector("[data-analytics-toolbar] output")!;

describe("analytics refresh", () => {
    it("refetches only the shown report with fresh=1 and moves the freshness label", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        const otherFn = vi.fn(async () => ({ generated_at: "y" }));
        seedInactive(client, otherFn);

        renderReport(client, <RevenueReport />);
        /** Before the report lands, the slot is already there at its full width. */
        expect(slot().className).toBe(FRESHNESS_SLOT_CLASS);
        expect(slot().textContent).toBe(" ");

        await flush();
        expect(requests).toHaveLength(1);
        expect(requests[0]!.pathname).toBe("/api/admin/aurora/reports/sales-stats");
        expect(requests[0]!.searchParams.has("fresh")).toBe(false);
        const before = slot().textContent;
        expect(before).toContain("۲۴");

        vi.setSystemTime(T0 + 90_000);
        act(() => refresh().click());
        expect(refresh().disabled).toBe(true);
        expect(refresh().querySelector("svg")!.getAttribute("class")).toContain("motion-safe:animate-spin");
        await flush();

        expect(requests).toHaveLength(2);
        expect(requests[1]!.pathname).toBe("/api/admin/aurora/reports/sales-stats");
        expect(requests[1]!.searchParams.get("fresh")).toBe("1");
        expect(requests[1]!.searchParams.get("date_from")).toBe(WINDOW.from);
        expect(otherFn).not.toHaveBeenCalled();

        expect(refresh().disabled).toBe(false);
        expect(slot().textContent).not.toBe(before);
        expect(slot().textContent).toContain(fa.Analytics.updated.replace(" {when}", ""));
        expect(slot().className).toBe(FRESHNESS_SLOT_CLASS);
        expect(status().textContent).toBe(fa.Analytics.refreshed);
    });

    it("a later background refetch of the same report is a normal cached read again", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        renderReport(client, <RevenueReport />);
        await flush();
        await act(async () => {
            refresh().click();
        });
        await flush();
        await act(async () => {
            await client.refetchQueries({ queryKey: ["analytics"] });
        });
        await flush();
        expect(requests.map((url) => url.searchParams.get("fresh"))).toEqual([null, "1", null]);
    });

    it("ticks the relative time on screen without a refetch", async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        renderReport(client, <RevenueReport />);
        await flush();
        const first = slot().textContent;
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });
        expect(slot().textContent).not.toBe(first);
        expect(requests).toHaveLength(1);
    });
});
