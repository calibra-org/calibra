import { describe, expect, it } from "vitest";

import { draftState, monogram, olderVersionCount, shopHost } from "./design-model";

describe("shopHost", () => {
    it.each([
        ["https://volta.ir", "volta.ir"],
        ["https://electro.web.local.raayti.localhost:13143/", "electro.web.local.raayti.localhost:13143"],
        ["not a url", null],
        ["", null],
        [null, null],
    ])("%s → %s", (input, expected) => {
        expect(shopHost(input)).toBe(expected);
    });
});

describe("monogram", () => {
    it.each([
        ["ولتا", "و"],
        ["  آرورا", "آ"],
        ["mehr", "M"],
        ["", ""],
    ])("%s → %s", (name, expected) => {
        expect(monogram(name)).toBe(expected);
    });
});

describe("draftState", () => {
    it.each([
        [{ has_unpublished_changes: true, draft_updated_at: "2026-12-01T10:00:00Z" }, "unpublished"],
        [{ has_unpublished_changes: true, draft_updated_at: null }, "unpublished"],
        [{ has_unpublished_changes: false, draft_updated_at: null }, "pristine"],
        [{ has_unpublished_changes: false, draft_updated_at: "2026-12-01T10:00:00Z" }, "in-sync"],
    ] as const)("%j → %s", (status, expected) => {
        expect(draftState(status)).toBe(expected);
    });
});

describe("olderVersionCount", () => {
    it("counts the versions the short list leaves out, never below zero", () => {
        const five = Array.from({ length: 5 }, () => ({}) as never);
        expect(olderVersionCount({ version_count: 12, recent_versions: five })).toBe(7);
        expect(olderVersionCount({ version_count: 5, recent_versions: five })).toBe(0);
        expect(olderVersionCount({ version_count: 0, recent_versions: [] })).toBe(0);
    });
});
