// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ value: { token: "act_x" } as { token: string } | null }));
vi.mock("#/lib/api", () => ({ bearerApiServer: () => ({ storefront: { GET: get } }) }));
vi.mock("#/lib/api-origin", () => ({ clientIpHeaders: () => ({}) }));
vi.mock("#/lib/auth", () => ({ getSession: async () => session.value }));

const { GET } = await import("./route");
const ask = (slug: string) => GET(new NextRequest(`http://admin.test/api/shop-slug?slug=${encodeURIComponent(slug)}`));

describe("GET /api/shop-slug", () => {
    beforeEach(() => {
        get.mockReset();
        session.value = { token: "act_x" };
    });

    it("passes the verdict on", async () => {
        const verdict = { slug: "bahar", available: false, reason: "taken", suggestions: ["bahar-shop"] };
        get.mockResolvedValue({ data: { data: verdict } });
        expect(await (await ask("bahar")).json()).toEqual(verdict);
    });

    it("answers null when the API refuses, and never asks it for a stranger or an empty address", async () => {
        get.mockRejectedValue(new Error("429"));
        expect(await (await ask("bahar")).json()).toBeNull();
        get.mockReset();
        expect(await (await ask(" ")).json()).toBeNull();
        session.value = null;
        expect((await ask("bahar")).status).toBe(401);
        expect(get).not.toHaveBeenCalled();
    });
});
