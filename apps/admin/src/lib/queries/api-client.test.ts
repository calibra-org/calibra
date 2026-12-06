import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CSRF_COOKIE } from "#/lib/cookie-names";

import { adminProxyUrl, apiGet, apiMutate, setActiveShop, staffProxyUrl } from "./api-client";

/**
 * The browser transport's shop rule (`docs/multi-workspace.md` §5.2.5): reads default to the shop
 * the shell renders, mutations always name the shop their hook captured, so a write queued in one
 * shop never lands in the next one after a switch.
 */

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
    fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    document.cookie = `${CSRF_COOKIE}=csrf-value; path=/`;
});

afterEach(() => {
    setActiveShop(null);
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    document.cookie = `${CSRF_COOKIE}=; path=/; max-age=0`;
});

function calledUrl(index = 0): string {
    return String(fetchMock.mock.calls[index]?.[0]);
}

describe("adminProxyUrl", () => {
    it("puts the active shop in the proxy path and repeats array keys", () => {
        setActiveShop("aurora");
        expect(adminProxyUrl("/orders", { "filter[]": ["status:eq:paid", "total:gt:0"], page: 2, q: undefined })).toBe(
            "/api/admin/aurora/orders?filter%5B%5D=status%3Aeq%3Apaid&filter%5B%5D=total%3Agt%3A0&page=2",
        );
    });

    it("lets an explicit shop win over the active one", () => {
        setActiveShop("aurora");
        expect(adminProxyUrl("products", undefined, "mehr")).toBe("/api/admin/mehr/products");
    });

    it("refuses to build a shop URL on an account page (no active shop)", () => {
        expect(() => adminProxyUrl("orders")).toThrow();
    });

    it("keeps account calls off the shop path", () => {
        setActiveShop("aurora");
        expect(staffProxyUrl("/me", { locale: "fa" })).toBe("/api/staff/me?locale=fa");
    });
});

describe("apiGet", () => {
    it("reads from the active shop by default", async () => {
        setActiveShop("kasra");
        await apiGet("orders", { locale: "fa" });
        expect(calledUrl()).toBe("/api/admin/kasra/orders");
    });
});

describe("apiMutate", () => {
    it("writes to the captured shop even after the shell switched to another one", async () => {
        setActiveShop("aurora");
        const captured = "aurora";
        setActiveShop("mehr");
        await apiMutate("PATCH", "settings/general", { shop: captured, locale: "fa", body: { name: "x" } });
        expect(calledUrl()).toBe("/api/admin/aurora/settings/general");
        const init = fetchMock.mock.calls[0]?.[1] ?? {};
        expect(init.method).toBe("PATCH");
        expect((init.headers as Record<string, string>)["x-csrf-token"]).toBe("csrf-value");
    });

    it("treats a mutation without its shop as a programming error, never falling back to the active shop", async () => {
        setActiveShop("aurora");
        await expect(apiMutate("POST", "orders", { shop: "", locale: "fa" })).rejects.toThrow();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
