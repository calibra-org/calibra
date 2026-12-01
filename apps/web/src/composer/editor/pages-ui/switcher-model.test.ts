import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PageSummary } from "../state/store";

import { pageLabel, switcherGroups } from "./switcher-model";

const page = (id: number, fa: string, slug: string, over: Partial<PageSummary> = {}): PageSummary => ({
    id,
    slug,
    title: { fa },
    visible: true,
    display_status: "published",
    has_unpublished_changes: false,
    scheduled_publish_at: null,
    updated_at: "2026-11-20T10:00:00Z",
    ...over,
});

const fixed = [
    { key: "home", label: "Home" },
    { key: "product", label: "Product page" },
];

describe("page switcher", () => {
    it("lists the fixed pages, then the content pages with their status", () => {
        const groups = switcherGroups({
            fixed,
            pages: [
                page(3, "درباره ما", "about", { has_unpublished_changes: true }),
                page(4, "حذف‌شده", "x", { display_status: "trashed" }),
            ],
            locale: "fa",
            query: "",
        });
        assert.deepEqual(
            groups.fixed.map((item) => item.value),
            ["home", "product"],
        );
        assert.deepEqual(groups.pages, [
            { value: "page:3", target: { kind: "page", id: 3 }, label: "درباره ما", status: "published", unpublished: true },
        ]);
    });

    it("a page never published shows its draft status only, not also an unpublished-changes badge", () => {
        const groups = switcherGroups({
            fixed,
            pages: [page(5, "تازه", "new-one", { has_unpublished_changes: true, display_status: "draft" })],
            locale: "fa",
            query: "",
        });
        assert.equal(groups.pages[0]!.unpublished, false);
        assert.equal(groups.pages[0]!.status, "draft");
    });

    it("searches titles and slugs, folding Arabic letters", () => {
        const pages = [page(1, "قوانين و مقررات", "terms"), page(2, "تماس با ما", "contact")];
        assert.deepEqual(
            switcherGroups({ fixed, pages, locale: "fa", query: "قوانین" }).pages.map((item) => item.target),
            [{ kind: "page", id: 1 }],
        );
        assert.deepEqual(
            switcherGroups({ fixed, pages, locale: "fa", query: "CONTACT" }).pages.map((item) => item.value),
            ["page:2"],
        );
        assert.deepEqual(
            switcherGroups({ fixed, pages, locale: "fa", query: "prod" }).fixed.map((item) => item.value),
            ["product"],
        );
    });

    it("labels a page in the editor's language, falling back to Persian then the slug", () => {
        assert.equal(pageLabel({ title: { fa: "درباره", en: "About" }, slug: "about" }, "en"), "About");
        assert.equal(pageLabel({ title: { fa: "درباره" }, slug: "about" }, "en"), "درباره");
        assert.equal(pageLabel({ title: { fa: " " }, slug: "about" }, "fa"), "about");
    });
});
