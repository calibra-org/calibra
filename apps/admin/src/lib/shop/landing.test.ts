import { describe, expect, it } from "vitest";

import { resolveLanding } from "./landing";

/** The `/` resolver (`docs/multi-workspace.md` §2.1.1): the last-shop cookie is a hint, never authority. */
const m = (slug: string, status = "active") => ({ shop: { slug, status } });

describe("resolveLanding", () => {
    it("opens the last-used shop while the account still belongs to it and it is open", () => {
        expect(resolveLanding([m("aurora"), m("mehr")], "mehr")).toEqual({ kind: "shop", slug: "mehr" });
    });

    it("ignores a last shop the account left, or one that closed", () => {
        expect(resolveLanding([m("aurora"), m("mehr")], "kasra")).toEqual({ kind: "shops" });
        expect(resolveLanding([m("aurora"), m("mehr", "suspended")], "mehr")).toEqual({ kind: "shop", slug: "aurora" });
    });

    it("opens the only open shop", () => {
        expect(resolveLanding([m("aurora")], null)).toEqual({ kind: "shop", slug: "aurora" });
        expect(resolveLanding([m("aurora"), m("old", "archived")], null)).toEqual({ kind: "shop", slug: "aurora" });
    });

    it.each([
        ["several shops and no hint", [m("aurora"), m("mehr")]],
        ["no shop", []],
        ["only closed shops", [m("a", "suspended"), m("b", "archived")]],
    ])("lists the shops for %s", (_label, memberships) => {
        expect(resolveLanding(memberships, null)).toEqual({ kind: "shops" });
    });

    it("treats maintenance as open (the shop page explains it)", () => {
        expect(resolveLanding([m("aurora", "maintenance")], null)).toEqual({ kind: "shop", slug: "aurora" });
    });
});
