import { describe, expect, it, vi } from "vitest";

import { pushRecent, readRecents, resolveQueryString, searchQueryString, writeRecents } from "./client";
import { pickerKeyAction, type PickerKeyContext } from "./keyboard";
import { type LinkValue, linkKey } from "./model";
import type { LinkTarget } from "./rank";
import { createLinkSearch, type LinkSearchResult } from "./search";

function target(id: number): LinkTarget {
    const link: LinkValue = { v: 1, kind: "category", id };
    return {
        key: linkKey(link),
        kind: "category",
        link,
        label: `c${id}`,
        secondary: null,
        path: null,
        thumbnail: null,
        published: true,
    };
}

describe("query strings", () => {
    it("search", () => {
        expect(searchQueryString({ q: " گوشی ", group: "all", parent: 4 })).toBe(`q=${encodeURIComponent("گوشی")}`);
        expect(searchQueryString({ q: "", group: "categories", parent: 4 })).toBe("kinds=category&parent=4");
        expect(searchQueryString({ q: "", group: "pages", parent: null })).toBe("kinds=deals%2Cpage%2Csearch%2Cpath%2Cshop_page");
    });

    it("resolve keeps entity refs only, deduped", () => {
        const links: LinkValue[] = [
            { kind: "category", id: 1 },
            { kind: "category", id: 1 },
            { kind: "deals" },
            { kind: "product", id: 2 },
        ];
        expect(resolveQueryString(links)).toBe("refs=category%3A1%2Cproduct%3A2");
        expect(resolveQueryString([], ["/category/x"])).toBe("path=%2Fcategory%2Fx");
    });
});

describe("recents", () => {
    it("dedupes, caps and survives junk storage", () => {
        let list: LinkTarget[] = [];
        for (let id = 1; id <= 10; id += 1) list = pushRecent(list, target(id));
        list = pushRecent(list, target(5));
        expect(list.map((entry) => entry.key)).toEqual([
            "category:5",
            "category:10",
            "category:9",
            "category:8",
            "category:7",
            "category:6",
            "category:4",
            "category:3",
        ]);
        const store = new Map<string, string>();
        const storage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => void store.set(key, value),
        };
        writeRecents(storage, "k", list);
        expect(readRecents(storage, "k")).toHaveLength(8);
        store.set("k", "{nope");
        expect(readRecents(storage, "k")).toEqual([]);
        store.set(
            "k",
            JSON.stringify([
                { link: { kind: "url", href: "javascript:x" }, label: "x" },
                { link: { kind: "deals" }, label: "d", thumbnail: "javascript:1" },
            ]),
        );
        expect(readRecents(storage, "k")).toMatchObject([{ kind: "deals", thumbnail: null }]);
        const throwing = {
            getItem: () => {
                throw new Error("denied");
            },
            setItem: () => {
                throw new Error("denied");
            },
        };
        expect(readRecents(throwing, "k")).toEqual([]);
        expect(() => writeRecents(throwing, "k", list)).not.toThrow();
    });
});

describe("pickerKeyAction", () => {
    const base: PickerKeyContext = {
        count: 4,
        active: -1,
        filters: 7,
        filter: 0,
        dir: "rtl",
        queryEmpty: true,
        activeHasChildren: false,
        canGoUp: false,
    };

    it("moves with wrapping and picks", () => {
        expect(pickerKeyAction({ key: "ArrowDown" }, base)).toEqual({ type: "move", active: 0 });
        expect(pickerKeyAction({ key: "ArrowDown" }, { ...base, active: 3 })).toEqual({ type: "move", active: 0 });
        expect(pickerKeyAction({ key: "ArrowUp" }, base)).toEqual({ type: "move", active: 3 });
        expect(pickerKeyAction({ key: "PageDown" }, { ...base, active: 1 })).toEqual({ type: "move", active: 3 });
        expect(pickerKeyAction({ key: "Enter" }, { ...base, active: 2 })).toEqual({ type: "pick", index: 2 });
        expect(pickerKeyAction({ key: "Enter" }, base)).toEqual({ type: "none" });
        expect(pickerKeyAction({ key: "ArrowDown" }, { ...base, count: 0 })).toEqual({ type: "none" });
        expect(pickerKeyAction({ key: "Enter", isComposing: true }, { ...base, active: 1 })).toEqual({ type: "none" });
    });

    it("cycles filters with Tab and closes on Escape", () => {
        expect(pickerKeyAction({ key: "Tab" }, base)).toEqual({ type: "filter", filter: 1 });
        expect(pickerKeyAction({ key: "Tab", shiftKey: true }, base)).toEqual({ type: "filter", filter: 6 });
        expect(pickerKeyAction({ key: "Escape" }, base)).toEqual({ type: "close" });
    });

    it("drills by the reading direction, only with an empty query", () => {
        const onParent = { ...base, active: 1, activeHasChildren: true, canGoUp: true };
        expect(pickerKeyAction({ key: "ArrowLeft" }, onParent)).toEqual({ type: "drill", index: 1 });
        expect(pickerKeyAction({ key: "ArrowRight" }, onParent)).toEqual({ type: "up" });
        expect(pickerKeyAction({ key: "ArrowRight" }, { ...onParent, dir: "ltr" })).toEqual({ type: "drill", index: 1 });
        expect(pickerKeyAction({ key: "ArrowLeft" }, { ...onParent, queryEmpty: false })).toEqual({ type: "none" });
    });
});

describe("createLinkSearch", () => {
    function setup() {
        const timers: { callback: () => void; ms: number }[] = [];
        const calls: {
            q: string;
            signal: AbortSignal;
            resolve: (value: LinkSearchResult) => void;
            reject: (error: unknown) => void;
        }[] = [];
        const search = createLinkSearch(
            (params, signal) =>
                new Promise<LinkSearchResult>((resolve, reject) => {
                    calls.push({ q: params.q, signal, resolve, reject });
                }),
            {
                setTimer: (callback, ms) => {
                    timers.push({ callback, ms });
                    return timers.length - 1;
                },
                clearTimer: (handle) => {
                    timers[handle as number]!.callback = () => {};
                },
            },
        );
        return { search, timers, calls };
    }
    const result = (id: number): LinkSearchResult => ({ mode: "search", results: [target(id)], trail: [] });

    it("debounces typing, aborts replaced requests and keeps old results while loading", async () => {
        const { search, timers, calls } = setup();
        const listener = vi.fn();
        search.subscribe(listener);
        search.set({ q: "", group: "all", parent: null });
        expect(calls).toHaveLength(1);
        calls[0]!.resolve(result(1));
        await Promise.resolve();
        expect(search.getState()).toMatchObject({ status: "ready", stale: false });

        search.set({ q: "g", group: "all", parent: null });
        search.set({ q: "go", group: "all", parent: null });
        expect(search.getState()).toMatchObject({ status: "loading", stale: true, data: result(1) });
        timers.forEach((timer) => timer.callback());
        expect(calls.map((call) => call.q)).toEqual(["", "go"]);

        search.set({ q: "go", group: "categories", parent: null });
        expect(calls[1]!.signal.aborted).toBe(true);
        calls[1]!.resolve(result(2));
        calls[2]!.resolve(result(3));
        await Promise.resolve();
        expect(search.getState().data).toEqual(result(3));
        expect(listener).toHaveBeenCalled();
    });

    it("serves the cache, reports errors and retries", async () => {
        const { search, calls } = setup();
        search.set({ q: "", group: "all", parent: null });
        calls[0]!.resolve(result(1));
        await Promise.resolve();
        search.set({ q: "", group: "brands", parent: null });
        calls[1]!.reject(new Error("down"));
        await Promise.resolve();
        await Promise.resolve();
        expect(search.getState().status).toBe("error");
        search.set({ q: "", group: "all", parent: null });
        expect(calls).toHaveLength(2);
        expect(search.getState()).toMatchObject({ status: "ready", data: result(1) });
        search.set({ q: "", group: "brands", parent: null });
        search.retry();
        expect(calls.length).toBeGreaterThanOrEqual(3);
        search.dispose();
    });
});
