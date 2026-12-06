import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestShop, testCapabilities, testShopValue } from "#/test/shop-fixture";

import en from "../../../messages/en.json";

import { CustomizeShopButton, CustomizeShopForm, ViewShopButton } from "./customize-shop";
import { DesignCard } from "./design-card";

vi.mock("#/lib/i18n/navigation", () => ({
    Link: ({ children, href, ...props }: { children: ReactNode; href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

/**
 * The admin's Composer entry points: "Customize shop" is a form POST (never a fetch that could leak
 * the bearer) to the launch route, in a new tab, carrying the CSRF double-submit value. Every admin
 * account is an owner of the shop, so the button always shows; the API re-checks ownership.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let client: QueryClient;

beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    document.cookie = "admin_csrf=csrf-123; path=/";
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

function render(node: ReactNode) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryClientProvider client={client}>
                    <TestShop>{node}</TestShop>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
}

describe("Customize shop", () => {
    it("is shown to the shop's owner", () => {
        render(<CustomizeShopButton />);
        expect(container.querySelector("[data-testid=topbar-customize-shop]")?.textContent).toContain("Edit shop design");
    });

    it("posts to the launch route in a new tab with the page and the CSRF value set at submit", () => {
        render(
            <CustomizeShopForm page="product">
                <button type="submit">go</button>
            </CustomizeShopForm>,
        );
        const form = container.querySelector<HTMLFormElement>("form")!;
        expect(form.getAttribute("method")).toBe("post");
        expect(form.getAttribute("action")).toBe("/api/composer/aurora/launch");
        expect(form.getAttribute("target")).toBe("_blank");
        expect(form.querySelector<HTMLInputElement>("input[name=page]")!.value).toBe("product");
        const csrf = form.querySelector<HTMLInputElement>("input[name=csrf]")!;
        expect(csrf.value).toBe("");
        form.addEventListener("submit", (event) => event.preventDefault());
        act(() => {
            form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        });
        expect(csrf.value).toBe("csrf-123");
    });
});

describe("View shop", () => {
    it("opens the storefront origin the API resolved, in a new tab without an opener", () => {
        render(<ViewShopButton storefrontUrl="https://volta.ir" />);
        const link = container.querySelector<HTMLAnchorElement>("[data-testid=topbar-view-shop]")!;
        expect(link.getAttribute("href")).toBe("https://volta.ir/");
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toBe("noopener");
        expect(link.getAttribute("aria-label")).toBe("View shop (opens in a new tab)");
        expect(link.textContent).toContain("View shop");
    });

    it.each([null, "", "not a url", "javascript:alert(1)"])("renders nothing for %s", (storefrontUrl) => {
        render(<ViewShopButton storefrontUrl={storefrontUrl} />);
        expect(container.querySelector("[data-testid=topbar-view-shop]")).toBeNull();
    });
});

describe("Dashboard design card", () => {
    it("is not shown to staff, and asks the API nothing (every action on it leads to an admin page)", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(
            <TestShop value={testShopValue({ role: "staff", capabilities: testCapabilities(["design.manage"], "admin") })}>
                <DesignCard />
            </TestShop>,
        );
        expect(container.querySelector("[data-testid=dashboard-design-card]")).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
