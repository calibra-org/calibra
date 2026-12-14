import { describe, expect, it } from "vitest";

import { liveScope, type MediaOverview, scopeFolderId } from "#/components/media-library/library-model";

import { readRememberedScope, rememberScope, startScope } from "./scope-memory";

function memoryStorage() {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
    };
}

const overview = (folderIds: number[]): MediaOverview => ({
    total: 0,
    images: 0,
    files: 0,
    unfiled: 0,
    folders: folderIds.map((id) => ({ id, parentId: null, name: `f${id}`, position: id, mediaCount: 0 })),
    groups: { products: 0, categories: 0, brands: 0, collections: 0, banners: 0, design: 0, pages: 0, posts: 0, unused: 0 },
});

describe("where the picker opens", () => {
    it("remembers the last folder or group of this tab", () => {
        const storage = memoryStorage();
        expect(readRememberedScope(storage)).toBeNull();
        rememberScope({ kind: "folder", id: 12 }, storage);
        expect(readRememberedScope(storage)).toEqual({ kind: "folder", id: 12 });
        rememberScope({ kind: "group", group: "products" }, storage);
        expect(readRememberedScope(storage)).toEqual({ kind: "group", group: "products" });
    });

    it("falls back to memory when storage throws (a private window)", () => {
        const blocked = {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("blocked");
            },
        };
        rememberScope({ kind: "unfiled" }, blocked);
        expect(readRememberedScope(blocked)).toEqual({ kind: "unfiled" });
    });

    it("opens on the consumer's scope first, then the remembered one, then everything", () => {
        expect(startScope({ kind: "group", group: "products" }, { kind: "folder", id: 3 })).toEqual({
            kind: "group",
            group: "products",
        });
        expect(startScope(undefined, { kind: "folder", id: 3 })).toEqual({ kind: "folder", id: 3 });
        expect(startScope(undefined, null)).toEqual({ kind: "all" });
    });

    it("drops a remembered folder that was deleted since, once the overview says so", () => {
        const scope = { kind: "folder", id: 7 } as const;
        expect(liveScope(scope, undefined)).toBe(scope);
        expect(liveScope(scope, overview([7, 8]))).toBe(scope);
        expect(liveScope(scope, overview([8]))).toEqual({ kind: "all" });
        expect(liveScope({ kind: "group", group: "unused" }, overview([]))).toEqual({ kind: "group", group: "unused" });
    });

    it("uploads into the folder on screen, unfiled anywhere else", () => {
        expect(scopeFolderId({ kind: "folder", id: 4 })).toBe(4);
        expect(scopeFolderId({ kind: "group", group: "products" })).toBeNull();
        expect(scopeFolderId({ kind: "all" })).toBeNull();
    });
});
