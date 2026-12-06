import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import fa from "../../../../messages/fa.json";
import Loading from "../../../app/[locale]/[shop]/(authenticated)/analytics/loading";

import { AnalyticsChrome } from "./analytics-chrome";

/**
 * The analytics section keeps its chrome — title row, report tabs, toolbar — in the layout, so a
 * tab switch only swaps the body. These pin that split: the chrome reads the report from the
 * pathname (title, current tab, the toolbar that report asks for), and the section's
 * `loading.tsx` is the body alone, in the opened report's shape.
 */
const nav = vi.hoisted(() => ({ pathname: "/analytics", pending: false }));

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
    useLinkStatus: () => ({ pending: nav.pending }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as unknown as typeof ResizeObserver;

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
    nav.pathname = "/analytics";
});

function render(pathname: string, node: ReactNode) {
    nav.pathname = pathname;
    act(() =>
        root.render(
            <QueryClientProvider client={new QueryClient()}>
                <NuqsTestingAdapter>
                    <NextIntlClientProvider locale="fa" messages={fa} timeZone="Asia/Tehran">
                        {node}
                    </NextIntlClientProvider>
                </NuqsTestingAdapter>
            </QueryClientProvider>,
        ),
    );
}

const title = () => container.querySelector("h1")?.textContent;
const currentTab = () => container.querySelector('nav a[aria-current="page"]')?.textContent;
const toolbar = () => container.querySelector("[data-analytics-toolbar]");

describe("analytics layout chrome", () => {
    it("titles the page and marks the tab from the pathname, with the report under the toolbar", () => {
        render("/analytics/orders", <AnalyticsChrome>{<p data-testid="report">body</p>}</AnalyticsChrome>);
        expect(title()).toBe(fa.Analytics.reports.orders);
        expect(currentTab()).toBe(fa.Nav.reportOrders);
        expect(toolbar()).not.toBeNull();
        const body = container.querySelector("[data-analytics-body]")!;
        expect(body.querySelector("[data-testid=report]")).not.toBeNull();
        expect(body.contains(toolbar())).toBe(false);
    });

    it("leads with the overview on the section root", () => {
        render("/analytics", <AnalyticsChrome>{null}</AnalyticsChrome>);
        expect(title()).toBe(fa.Analytics.reports.overview);
        expect(currentTab()).toBe(fa.Nav.analyticsOverview);
    });

    it("drops the toolbar on Stock and keeps its snapshot description", () => {
        render("/analytics/stock", <AnalyticsChrome>{null}</AnalyticsChrome>);
        expect(title()).toBe(fa.Analytics.reports.stock);
        expect(toolbar()).toBeNull();
        expect(container.textContent).toContain(fa.Analytics.descriptions.stock);
    });

    it("subtitles every report with what it shows, never its freshness", () => {
        render("/analytics/categories", <AnalyticsChrome>{null}</AnalyticsChrome>);
        expect(container.textContent).toContain(fa.Analytics.descriptions.categories);
        const header = container.querySelector("header, [data-slot='page-header']") ?? container;
        expect(header.textContent).not.toContain("به‌روزرسانی");
    });

    it("gives the map the window alone plus its metric toggle", () => {
        render("/analytics/map", <AnalyticsChrome>{null}</AnalyticsChrome>);
        expect(toolbar()!.querySelector(`[aria-label="${fa.Analytics.mapMetric.label}"]`)).not.toBeNull();
        expect(toolbar()!.textContent).not.toContain(fa.Analytics.compare.label);
    });
});

describe("analytics loading.tsx", () => {
    it.each(["/analytics", "/analytics/orders", "/analytics/stock", "/analytics/map"])(
        "is the report body alone on %s: no title row, no tabs, no toolbar",
        (pathname) => {
            render(pathname, <Loading />);
            expect(container.querySelector("h1, header, nav, [data-analytics-toolbar]")).toBeNull();
            expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
        },
    );

    it("takes the opened report's shape: Stock's fill-height grid, not the windowed cards", () => {
        render("/analytics/stock", <Loading />);
        expect(container.querySelector("[data-fill-page]")).not.toBeNull();
        render("/analytics/orders", <Loading />);
        expect(container.querySelector("[data-fill-page]")).toBeNull();
    });
});
