import type { Issue } from "@raayti/composer";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { groupIssues, issueSectionId, publishLocales } from "./publish-model";

const zones = { main: [{ id: "s_heading1" }, { id: "s_rich_0001" }] };
const blank = (index: number, locale: "fa" | "en", key = "intro"): Issue => ({
    code: "placeholder_left",
    path: ["page", "zones", "main", index, "settings", key, locale],
    params: { locale },
});

describe("page publish model", () => {
    test("groups blanks per section and language, keeping the first-seen order", () => {
        const groups = groupIssues(
            [blank(0, "fa"), blank(0, "fa", "title"), blank(1, "fa"), blank(0, "en"), { code: "page_empty", path: ["page"] }],
            zones,
        );
        assert.deepEqual(groups, [
            { code: "placeholder_left", sectionId: "s_heading1", locale: "fa", count: 2 },
            { code: "placeholder_left", sectionId: "s_rich_0001", locale: "fa", count: 1 },
            { code: "placeholder_left", sectionId: "s_heading1", locale: "en", count: 1 },
            { code: "page_empty", sectionId: null, locale: "fa", count: 1 },
        ]);
    });

    test("an issue's section comes from its zone path", () => {
        assert.equal(issueSectionId(blank(1, "fa"), zones), "s_rich_0001");
        assert.equal(issueSectionId({ code: "page_empty", path: ["page"] }, zones), null);
    });

    test("English is checked only with an English title", () => {
        const both = ["fa", "en"] as const;
        assert.deepEqual(publishLocales({}, both), ["fa"]);
        assert.deepEqual(publishLocales({ en: "  " }, both), ["fa"]);
        assert.deepEqual(publishLocales({ en: "About" }, both), ["fa", "en"]);
    });

    test("stored English never blocks a publish while the shop serves only Persian", () => {
        assert.deepEqual(publishLocales({ en: "About" }), ["fa"]);
    });
});
