import { describe, expect, it } from "vitest";

import { pushRecentIcon, readRecentIcons, recentIconsKey, rememberRecentIcon } from "./recent";

function memoryStorage(initial: Record<string, string> = {}): Storage {
    const data = new Map(Object.entries(initial));
    return {
        get length() {
            return data.size;
        },
        clear: () => data.clear(),
        getItem: (key) => data.get(key) ?? null,
        key: (index) => [...data.keys()][index] ?? null,
        removeItem: (key) => void data.delete(key),
        setItem: (key, value) => void data.set(key, value),
    };
}

const known = new Set(["a", "b", "c"]);

describe("recent icons", () => {
    it("moves a pick to the front without duplicates, capped", () => {
        expect(pushRecentIcon(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
        expect(pushRecentIcon(["a", "b"], "c", 2)).toEqual(["c", "a"]);
    });

    it("stores and reads back, dropping names the catalogue no longer has", () => {
        const storage = memoryStorage({ [recentIconsKey("t")]: JSON.stringify(["gone", "a"]) });
        rememberRecentIcon("t", "b", known, storage);
        expect(readRecentIcons("t", known, storage)).toEqual(["b", "a"]);
    });

    it("keeps one list per namespace", () => {
        const storage = memoryStorage();
        rememberRecentIcon("t", "a", known, storage);
        expect(readRecentIcons("other", known, storage)).toEqual([]);
        expect(recentIconsKey("t")).toBe("raayti.icon-picker.recent.t");
    });

    it("survives corrupt or blocked storage", () => {
        expect(readRecentIcons("t", known, memoryStorage({ [recentIconsKey("t")]: "{oops" }))).toEqual([]);
        expect(readRecentIcons("t", known, memoryStorage({ [recentIconsKey("t")]: '{"a":1}' }))).toEqual([]);
        const blocked = {
            ...memoryStorage(),
            getItem: () => {
                throw new Error("SecurityError");
            },
            setItem: () => {
                throw new Error("QuotaExceededError");
            },
        } as Storage;
        expect(readRecentIcons("t", known, blocked)).toEqual([]);
        expect(() => rememberRecentIcon("t", "a", known, blocked)).not.toThrow();
        expect(readRecentIcons("t", known, null)).toEqual([]);
    });
});
