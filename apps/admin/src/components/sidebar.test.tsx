import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import fa from "../../messages/fa.json";

import { NavCollapseProvider } from "./nav/nav-collapse-provider";
import type { NavCountKey, NavGroupId } from "./nav/nav-config";
import { SidebarFooterNav, SidebarNav } from "./Sidebar";

/**
 * The sidebar's behaviour (spec §6.11.3–§6.11.8): one active link per route, the five groups opening
 * and closing the same way, auto-open on entry, saved toggles, the closed-group signals, and counts.
 */

const nav = vi.hoisted(() => ({ pathname: "/dashboard", counts: {} as Partial<Record<string, number>> }));

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    useLinkStatus: () => ({ pending: false }),
    usePathname: () => nav.pathname,
}));

vi.mock("#/lib/auth-actions", () => ({ chooseShopAction: async () => ({ ok: true }) }));

vi.mock("./nav/use-nav-counts", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./nav/use-nav-counts")>()),
    useNavCounts: () => nav.counts as Partial<Record<NavCountKey, number>>,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function Shell({ initialClosed = null }: { initialClosed?: NavGroupId[] | null }) {
    return (
        <NextIntlClientProvider locale="fa" messages={fa}>
            <NavCollapseProvider userId={7} initialClosed={initialClosed}>
                <SidebarNav />
                <SidebarFooterNav />
            </NavCollapseProvider>
        </NextIntlClientProvider>
    );
}

function render(pathname: string, initialClosed: NavGroupId[] | null = null) {
    nav.pathname = pathname;
    act(() => root.render(<Shell initialClosed={initialClosed} />));
}

/** Re-renders at a new path, as a client navigation does. */
function navigate(pathname: string) {
    nav.pathname = pathname;
    act(() => root.render(<Shell />));
}

const trigger = (id: NavGroupId) => container.querySelector<HTMLButtonElement>(`[data-nav-group="${id}"]`)!;
const current = () => [...container.querySelectorAll('[aria-current="page"]')].map((node) => node.textContent);

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    nav.counts = {};
    window.localStorage.clear();
    document.cookie = "raayti-admin-nav=; max-age=0; path=/";
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe("Sidebar", () => {
    it("renders the groups as disclosure buttons, all open by default, under one labelled nav", () => {
        render("/dashboard");
        expect(container.querySelector("nav")?.getAttribute("aria-label")).toBe("ناوبری اصلی");
        for (const id of ["sales", "catalog", "marketing", "blog", "onlineStore"] as const) {
            expect(trigger(id).tagName).toBe("BUTTON");
            expect(trigger(id).getAttribute("aria-expanded")).toBe("true");
        }
        expect(container.querySelectorAll("svg[aria-hidden='true'].stroke-\\[1\\.75\\]")).toHaveLength(10);
    });

    it.each([
        ["/dashboard", "داشبورد"],
        ["/analytics/taxes", "تحلیل و گزارش"],
        ["/products/import", "محصولات"],
        ["/products/categories", "دسته‌بندی‌ها"],
        ["/design", "طراحی فروشگاه"],
        ["/tax/rates", "تنظیمات"],
    ])("lights exactly one link on %s", (pathname, label) => {
        render(pathname);
        expect(current()).toEqual([label]);
    });

    it("closes and reopens a group on click and saves the choice per user", () => {
        render("/dashboard");
        act(() => trigger("marketing").click());
        expect(trigger("marketing").getAttribute("aria-expanded")).toBe("false");
        expect(window.localStorage.getItem("raayti-admin-nav.v1:7")).toBe('{"closed":["marketing"]}');
        expect(decodeURIComponent(document.cookie)).toContain('{"u":7,"closed":["marketing"]}');
        act(() => trigger("marketing").click());
        expect(trigger("marketing").getAttribute("aria-expanded")).toBe("true");
        expect(window.localStorage.getItem("raayti-admin-nav.v1:7")).toBe('{"closed":[]}');
    });

    it("starts from the saved state, auto-opens on entry without saving, and keeps it open after leaving", () => {
        render("/dashboard", ["catalog"]);
        expect(trigger("catalog").getAttribute("aria-expanded")).toBe("false");
        navigate("/products/tags");
        expect(trigger("catalog").getAttribute("aria-expanded")).toBe("true");
        expect(window.localStorage.getItem("raayti-admin-nav.v1:7")).toBeNull();
        navigate("/dashboard");
        expect(trigger("catalog").getAttribute("aria-expanded")).toBe("true");
    });

    it("gives a closed group that holds the active page the active style", () => {
        render("/orders/42");
        expect(trigger("sales").hasAttribute("data-active")).toBe(false);
        act(() => trigger("sales").click());
        expect(trigger("sales").hasAttribute("data-active")).toBe(true);
    });

    it("shows counts as Persian digits capped at ۹۹+, with a spoken label, and hides zero", () => {
        nav.counts = { ordersProcessing: 3, returnsRequested: 0, reviewsPending: 250 };
        render("/dashboard");
        const orders = container.querySelector('a[href="/orders"]')!;
        expect(orders.textContent).toContain("۳");
        expect(orders.querySelector(".sr-only")?.textContent).toBe("۳ سفارش در حال پردازش");
        expect(container.querySelector('a[href="/returns"] .sr-only')).toBeNull();
        expect(container.querySelector('a[href="/products/reviews"]')?.textContent).toContain("۹۹+");
    });

    it("marks a closed group hiding a pending count with a dot", () => {
        nav.counts = { ordersProcessing: 3 };
        render("/dashboard");
        expect(trigger("sales").querySelector("[data-nav-pending-dot]")).toBeNull();
        act(() => trigger("sales").click());
        expect(trigger("sales").querySelector("[data-nav-pending-dot]")).not.toBeNull();
        expect(trigger("sales").textContent).toContain("موارد در انتظار رسیدگی");
        expect(trigger("catalog").querySelector("[data-nav-pending-dot]")).toBeNull();
    });

    it("hides a closed group's links from the tab order", () => {
        render("/dashboard");
        act(() => trigger("marketing").click());
        const panel = container.querySelector('a[href="/coupons"]')?.closest("[hidden]");
        expect(panel).not.toBeNull();
    });

    it("drops the links a member's role does not hold, and keeps the rest", () => {
        nav.pathname = "/dashboard";
        const staff = testShopValue({ role: "staff", capabilities: testCapabilities(["design.manage"], "admin") });
        act(() =>
            root.render(
                <NextIntlClientProvider locale="fa" messages={fa}>
                    <TestShop value={staff}>
                        <NavCollapseProvider userId={7} initialClosed={null}>
                            <SidebarNav />
                        </NavCollapseProvider>
                    </TestShop>
                </NextIntlClientProvider>,
            ),
        );
        expect(container.querySelector('a[href="/design"]')).toBeNull();
        expect(container.querySelector('a[href="/templates"]')).toBeNull();
        expect(container.querySelector('a[href="/orders"]')).not.toBeNull();
    });

    it("shows the design links to a role that holds them", () => {
        nav.pathname = "/dashboard";
        act(() =>
            root.render(
                <NextIntlClientProvider locale="fa" messages={fa}>
                    <TestShop>
                        <NavCollapseProvider userId={7} initialClosed={null}>
                            <SidebarNav />
                        </NavCollapseProvider>
                    </TestShop>
                </NextIntlClientProvider>,
            ),
        );
        expect(container.querySelector('a[href="/design"]')).not.toBeNull();
    });
});
