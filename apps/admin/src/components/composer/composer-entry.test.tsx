import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StaffView } from "#/views/settings/staff/staff-view";

import en from "../../../messages/en.json";

import { AdminAccessProvider, type AdminAccess } from "./access";
import { CustomizeShopButton, CustomizeShopForm } from "./customize-shop";

/**
 * The admin's Composer entry points: "Customize shop" is a form POST (never a fetch that could leak
 * the bearer) to the launch route, in a new tab, carrying the CSRF double-submit value; it only
 * shows with the Design storefront permission. The Staff page lets only the owner change grants and
 * never the owner's own row.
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

function render(node: ReactNode, access: AdminAccess) {
    act(() => {
        root.render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tehran">
                <QueryClientProvider client={client}>
                    <AdminAccessProvider value={access}>{node}</AdminAccessProvider>
                </QueryClientProvider>
            </NextIntlClientProvider>,
        );
    });
}

const OWNER: AdminAccess = { isShopOwner: true, permissions: ["design_storefront"] };
const STAFF: AdminAccess = { isShopOwner: false, permissions: [] };

describe("Customize shop", () => {
    it("is hidden without the Design storefront permission", () => {
        render(<CustomizeShopButton />, STAFF);
        expect(container.querySelector("[data-testid=topbar-customize-shop]")).toBeNull();
    });

    it("is shown to a granted staff member", () => {
        render(<CustomizeShopButton />, { isShopOwner: false, permissions: ["design_storefront"] });
        expect(container.querySelector("[data-testid=topbar-customize-shop]")?.textContent).toContain("Edit shop design");
    });

    it("posts to the launch route in a new tab with the page and the CSRF value set at submit", () => {
        render(
            <CustomizeShopForm page="product">
                <button type="submit">go</button>
            </CustomizeShopForm>,
            OWNER,
        );
        const form = container.querySelector<HTMLFormElement>("form")!;
        expect(form.getAttribute("method")).toBe("post");
        expect(form.getAttribute("action")).toBe("/api/composer/launch");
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

const STAFF_ROWS = [
    { id: 1, name: "Mina", email: "mina@shop.test", is_shop_owner: true, permissions: ["design_storefront"] },
    { id: 2, name: "Reza", email: "reza@shop.test", is_shop_owner: false, permissions: [] },
];

async function renderStaff(access: AdminAccess) {
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ data: STAFF_ROWS }), { status: 200 })),
    );
    render(<StaffView currentUserId={1} />, access);
    for (let attempt = 0; attempt < 50; attempt += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        const rows = [...container.querySelectorAll<HTMLElement>("[data-testid=staff-row]")];
        if (rows.length > 0) return rows;
    }
    return [];
}

function switchOf(row: HTMLElement) {
    return row.querySelector<HTMLElement>("[data-testid=staff-design-switch]")!;
}

describe("Staff permissions", () => {
    it("lists the owner with a badge and an always-on, locked switch", async () => {
        const [owner] = await renderStaff(OWNER);
        expect(owner!.textContent).toContain("Owner");
        expect(owner!.textContent).toContain("You");
        expect(switchOf(owner!).getAttribute("aria-checked")).toBe("true");
        expect(switchOf(owner!).hasAttribute("data-disabled")).toBe(true);
    });

    it("lets the owner toggle a staff member", async () => {
        const [, staff] = await renderStaff(OWNER);
        expect(switchOf(staff!).getAttribute("aria-checked")).toBe("false");
        expect(switchOf(staff!).hasAttribute("data-disabled")).toBe(false);
    });

    it("is read only for everyone else", async () => {
        const [, staff] = await renderStaff(STAFF);
        expect(switchOf(staff!).hasAttribute("data-disabled")).toBe(true);
        expect(container.textContent).toContain("Only the shop owner can change permissions.");
    });
});
