import { createPaletteMemory } from "@calibra/shared/palette-memory";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { boostOf, readMemory, rememberRun } from "./memory";

const DAY = 24 * 60 * 60 * 1000;

describe("palette memory", () => {
    beforeEach(() => {
        /** A Map-backed Storage: the test runtime's own `localStorage` is not guaranteed to exist. */
        const store = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => void store.set(key, value),
            removeItem: (key: string) => void store.delete(key),
            clear: () => store.clear(),
        });
    });

    it("keeps recents newest first, de-duplicated and per user", () => {
        rememberRun(1, "a", { kind: "order", id: "order:1", title: "#1" });
        rememberRun(1, "b", { kind: "order", id: "order:2", title: "#2" });
        rememberRun(1, "a", { kind: "order", id: "order:1", title: "#1" });
        expect(readMemory(1).recent.map((r) => r.id)).toEqual(["order:1", "order:2"]);
        expect(readMemory(2).recent).toEqual([]);
    });

    it("caps the recent list at eight", () => {
        for (let i = 0; i < 12; i++) rememberRun(1, `c${i}`, { kind: "page", id: `page:${i}`, title: `${i}` });
        expect(readMemory(1).recent).toHaveLength(8);
        expect(readMemory(1).recent[0]?.id).toBe("page:11");
    });

    it("boosts frequent, recent use and decays it over time", () => {
        const now = Date.now();
        rememberRun(1, "often", undefined, now);
        rememberRun(1, "often", undefined, now);
        rememberRun(1, "once", undefined, now);
        const boost = boostOf(readMemory(1), now);
        expect(boost("often")).toBeGreaterThan(boost("once"));
        expect(boost("never")).toBe(0);
        expect(boostOf(readMemory(1), now + 30 * DAY)("often")).toBeLessThan(boost("often"));
    });

    it("survives corrupt storage", () => {
        localStorage.setItem("calibra.admin.palette:1", "{not json");
        expect(readMemory(1)).toEqual({ recent: [], uses: {} });
    });

    it("keeps each panel's namespace apart", () => {
        const console = createPaletteMemory("calibra.platform.palette");
        console.remember(1, "x", { kind: "shop", id: "shop:7", title: "Aurora" });
        expect(console.read(1).recent.map((r) => r.id)).toEqual(["shop:7"]);
        expect(readMemory(1).recent).toEqual([]);
    });

    it("works the same when storage throws", () => {
        vi.stubGlobal("localStorage", {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("blocked");
            },
        });
        expect(rememberRun(1, "a", { kind: "page", id: "page:/", title: "Home" }).recent).toHaveLength(1);
        expect(readMemory(1)).toEqual({ recent: [], uses: {} });
    });
});
