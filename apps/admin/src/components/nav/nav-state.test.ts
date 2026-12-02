import { describe, expect, it } from "vitest";

import {
    enterGroup,
    isGroupOpen,
    navStorageKey,
    parseNavCookie,
    parseNavStorage,
    serializeNavCookie,
    serializeNavStorage,
    toggleSaved,
} from "./nav-state";

describe("nav state cookie", () => {
    it("round-trips the closed set for the same user", () => {
        expect(parseNavCookie(serializeNavCookie(7, ["marketing", "sales"]), 7)).toEqual(["sales", "marketing"]);
        expect(parseNavCookie(serializeNavCookie("7", []), 7)).toEqual([]);
    });

    it("ignores another user's cookie, a missing one and a malformed one", () => {
        expect(parseNavCookie(serializeNavCookie(7, ["sales"]), 8)).toBeNull();
        expect(parseNavCookie(undefined, 7)).toBeNull();
        expect(parseNavCookie("", 7)).toBeNull();
        expect(parseNavCookie("%7Bnot-json", 7)).toBeNull();
        expect(parseNavCookie(encodeURIComponent("null"), 7)).toBeNull();
    });

    it("drops unknown and repeated group ids", () => {
        const raw = encodeURIComponent(JSON.stringify({ u: 7, closed: ["catalog", "analytics", "catalog", 3] }));
        expect(parseNavCookie(raw, 7)).toEqual(["catalog"]);
    });

    it("reads an already-decoded cookie value too", () => {
        expect(parseNavCookie(JSON.stringify({ u: 7, closed: ["onlineStore"] }), 7)).toEqual(["onlineStore"]);
    });
});

describe("nav state storage", () => {
    it("keys the entry per user and version", () => {
        expect(navStorageKey(12)).toBe("raayti-admin-nav.v1:12");
    });

    it("round-trips and rejects junk", () => {
        expect(parseNavStorage(serializeNavStorage(["onlineStore"]))).toEqual(["onlineStore"]);
        expect(parseNavStorage(null)).toBeNull();
        expect(parseNavStorage("oops")).toBeNull();
        expect(parseNavStorage('{"closed":"sales"}')).toEqual([]);
    });
});

describe("group open state", () => {
    it("is open by default and closed when saved closed", () => {
        expect(isGroupOpen("sales", { overrides: {}, savedClosed: [], activeGroup: undefined })).toBe(true);
        expect(isGroupOpen("sales", { overrides: {}, savedClosed: ["sales"], activeGroup: undefined })).toBe(false);
    });

    it("opens the group that holds the current route over the saved state", () => {
        expect(isGroupOpen("sales", { overrides: {}, savedClosed: ["sales"], activeGroup: "sales" })).toBe(true);
    });

    it("lets this visit's toggle win over the route", () => {
        expect(isGroupOpen("sales", { overrides: { sales: false }, savedClosed: [], activeGroup: "sales" })).toBe(false);
    });

    it("opens a group on entry and keeps it open after leaving", () => {
        const entered = enterGroup({}, undefined, "catalog");
        expect(entered).toEqual({ catalog: true });
        expect(isGroupOpen("catalog", { overrides: entered, savedClosed: ["catalog"], activeGroup: undefined })).toBe(true);
    });

    it("re-opens a group the user closed when they enter it again, but not while they stay", () => {
        const closedInside = { catalog: false };
        expect(enterGroup(closedInside, "catalog", "catalog")).toBe(closedInside);
        expect(enterGroup(closedInside, undefined, "catalog")).toEqual({ catalog: true });
    });

    it("leaves the overrides untouched when the route is outside every group", () => {
        const overrides = { sales: false };
        expect(enterGroup(overrides, "sales", undefined)).toBe(overrides);
    });

    it("saves explicit toggles only", () => {
        expect(toggleSaved([], "marketing", false)).toEqual(["marketing"]);
        expect(toggleSaved(["marketing", "sales"], "marketing", true)).toEqual(["sales"]);
        expect(toggleSaved(["sales"], "sales", false)).toEqual(["sales"]);
    });
});
