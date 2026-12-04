import { describe, expect, it } from "vitest";

import { runHints } from "../../core/hints";
import { applyCommand, canApply } from "../../core/ops";
import type { DesignDocument, SectionInstance } from "../../core/types";
import { defaultDesign, normalizeDesign, validateDocument } from "../../core/validate";

import { BAZAAR_MANIFEST } from "./index";

const manifest = BAZAAR_MANIFEST;
const fresh = (): DesignDocument => structuredClone(defaultDesign(manifest));
const zone = (doc: DesignDocument, page: string, key: string): SectionInstance[] => doc.pages[page]!.zones[key]!;
const codes = (doc: unknown) => validateDocument(doc, manifest).errors.map((issue) => issue.code);
const types = (list: SectionInstance[]) => list.map((s) => s.type.replace("bazaar.", ""));

function insert(doc: DesignDocument, page: string, zoneKey: string, type: string, index = 0) {
    return applyCommand(doc, manifest, { op: "insert", page, zone: zoneKey, index, type: `bazaar.${type}` });
}

function ok(result: ReturnType<typeof applyCommand>): DesignDocument {
    if (!result.ok) throw new Error(`refused: ${result.reason.key}`);
    return result.doc;
}

const added = (before: DesignDocument, after: DesignDocument, page: string, zoneKey: string) =>
    zone(after, page, zoneKey).find((s) => !zone(before, page, zoneKey).some((b) => b.id === s.id))!;

describe("product page", () => {
    it("defaults to today's blocks in today's order", () => {
        const doc = fresh();
        expect(types(zone(doc, "product", "details"))).toEqual(["pdp_description", "pdp_specs", "pdp_reviews"]);
        expect(types(zone(doc, "product", "rails"))).toEqual([
            "pdp_related",
            "pdp_bought_together",
            "pdp_more_from_brand",
            "pdp_recently_viewed",
        ]);
        expect(doc.pages.product!.settings).toEqual({ key_features: true });
    });

    it("recommendation rails: similar by default, also-viewed as a second rail, goes-with 2–8 (§3.4 W1–W3)", () => {
        const doc = fresh();
        const related = zone(doc, "product", "rails").find((s) => s.type === "bazaar.pdp_related")!;
        expect(related.settings).toMatchObject({ source: "auto", count: 12, title: null });
        const together = zone(doc, "product", "rails").find((s) => s.type === "bazaar.pdp_bought_together")!;
        expect(together.settings).toMatchObject({ count: 4, title: null });

        const second = ok(insert(doc, "product", "rails", "pdp_related", 2));
        const alsoViewed = added(doc, second, "product", "rails");
        alsoViewed.settings.source = "also_viewed";
        expect(codes(second)).toEqual([]);
        expect(insert(second, "product", "rails", "pdp_related").ok).toBe(false);

        const bad = fresh();
        zone(bad, "product", "rails").find((s) => s.type === "bazaar.pdp_related")!.settings.source = "trending";
        expect(codes(bad)).toContain("setting_invalid");
        const tooMany = fresh();
        zone(tooMany, "product", "rails").find((s) => s.type === "bazaar.pdp_bought_together")!.settings.count = 9;
        expect(codes(tooMany)).toContain("setting_invalid");
        const tooFew = fresh();
        zone(tooFew, "product", "rails").find((s) => s.type === "bazaar.pdp_bought_together")!.settings.count = 1;
        expect(codes(tooFew)).toContain("setting_invalid");
    });

    it("keeps the description, specs and reviews (hide only), never the buy box", () => {
        const doc = fresh();
        expect(canApply(doc, manifest, { op: "remove", page: "product", id: "p_reviews" }).ok).toBe(false);
        expect(canApply(doc, manifest, { op: "hide", page: "product", id: "p_reviews", device: "mobile", hidden: true }).ok).toBe(
            true,
        );
        expect(insert(doc, "product", "buy_box", "pdp_note").ok).toBe(false);
        const withBuyBox = fresh();
        withBuyBox.pages.product!.zones.buy_box = [];
        expect(codes(withBuyBox)).toContain("locked_zone");
    });

    it("places blocks only in their zones", () => {
        const doc = fresh();
        expect(insert(doc, "product", "rails", "pdp_note").ok).toBe(false);
        expect(insert(doc, "product", "details", "pdp_collection").ok).toBe(false);
        expect(insert(doc, "home", "main", "pdp_trust").ok).toBe(false);
        expect(insert(doc, "product", "details", "pdp_trust").ok).toBe(true);
        expect(insert(doc, "product", "rails", "pdp_trust").ok).toBe(true);
    });

    it("allows trust once per page, notes and collections three times", () => {
        const withTrust = ok(insert(fresh(), "product", "details", "pdp_trust"));
        expect(insert(withTrust, "product", "rails", "pdp_trust").ok).toBe(false);

        let doc = fresh();
        for (let i = 0; i < 3; i += 1) doc = ok(insert(doc, "product", "rails", "pdp_collection"));
        expect(insert(doc, "product", "rails", "pdp_collection").ok).toBe(false);
        const note = ok(insert(fresh(), "product", "details", "pdp_note"));
        const id = zone(note, "product", "details").find((s) => s.type === "bazaar.pdp_note")!.id;
        expect(canApply(note, manifest, { op: "duplicate", page: "product", id }).ok).toBe(true);
    });

    it("rejects HTML in a note and an unknown badge icon", () => {
        const doc = fresh();
        zone(doc, "product", "details").push({
            id: "note_html",
            type: "bazaar.pdp_note",
            v: 1,
            settings: { body: { fa: "<script>alert(1)</script>" } },
        });
        expect(codes(doc)).toContain("text_html");

        const badges = fresh();
        zone(badges, "product", "details").push({
            id: "badges_x",
            type: "bazaar.pdp_badges",
            v: 1,
            settings: { items: [{ icon: "Skull", title: { fa: "ارسال سریع" } }] },
        });
        expect(codes(badges).length).toBeGreaterThan(0);
    });

    it("accepts the key-features switch and refuses anything else", () => {
        const doc = fresh();
        expect(applyCommand(doc, manifest, { op: "page_setting", page: "product", key: "key_features", value: false }).ok).toBe(
            true,
        );
        expect(applyCommand(doc, manifest, { op: "page_setting", page: "product", key: "key_features", value: "no" }).ok).toBe(
            false,
        );
    });

    it("hints: an empty collection or note, few badges, the description away from the top", () => {
        let doc = ok(insert(fresh(), "product", "rails", "pdp_collection"));
        doc = ok(insert(doc, "product", "details", "pdp_note", 3));
        doc = ok(insert(doc, "product", "details", "pdp_badges", 3));
        const badges = zone(doc, "product", "details").find((s) => s.type === "bazaar.pdp_badges")!;
        doc = ok(
            applyCommand(doc, manifest, {
                op: "setting",
                page: "product",
                id: badges.id,
                key: "items",
                value: [{ icon: "Truck", title: { fa: "ارسال سریع" } }],
            }),
        );
        doc = ok(applyCommand(doc, manifest, { op: "move", page: "product", id: "p_description", zone: "details", index: 2 }));
        const hints = runHints(doc, manifest, "product").sections.flatMap((s) => s.hints.map((h) => h.message));
        expect(hints).toEqual(
            expect.arrayContaining([
                "composer.sections.pdp_collection.hints.empty",
                "composer.sections.pdp_note.hints.empty",
                "composer.sections.pdp_badges.hints.few",
                "composer.sections.pdp_description.hints.first",
            ]),
        );
        expect(runHints(fresh(), manifest, "product").sections).toEqual([]);
    });
});

describe("listing page", () => {
    it("defaults to today's landing with its two bands, an empty above-grid, shop sort and standard cards", () => {
        const doc = fresh();
        const landing = zone(doc, "listing", "landing");
        expect(types(landing)).toEqual([
            "cat_subcategories",
            "cat_deals",
            "cat_price_tiles",
            "cat_ranked",
            "cat_newest",
            "cat_featured",
            "cat_see_all",
        ]);
        expect(landing.filter((s) => s.settings.divider_before === "band" || s.settings.divider_after === "band")).toEqual([
            expect.objectContaining({
                id: "l_ranked",
                settings: expect.objectContaining({ divider_before: "band", divider_after: "band" }),
            }),
        ]);
        expect(zone(doc, "listing", "above_grid")).toEqual([]);
        expect(doc.pages.listing!.settings).toEqual({ default_sort: "default", card_style: "standard" });
    });

    it("keeps the category hero above the grid only, and the built-in landing blocks on the landing", () => {
        const doc = fresh();
        expect(insert(doc, "listing", "landing", "cat_banner").ok).toBe(false);
        expect(insert(doc, "listing", "above_grid", "cat_banner").ok).toBe(true);
        expect(insert(doc, "listing", "above_grid", "cat_ranked").ok).toBe(false);
        for (const type of ["cat_banners", "cat_collection", "cat_text"]) {
            expect(insert(doc, "listing", "landing", type).ok).toBe(true);
            expect(insert(doc, "listing", "above_grid", type).ok).toBe(true);
        }
        expect(canApply(doc, manifest, { op: "remove", page: "listing", id: "l_see_all" }).ok).toBe(false);
    });

    it("the ranked list may rank by trending (W16), best selling by default; nothing else", () => {
        const doc = fresh();
        const ranked = zone(doc, "listing", "landing").find((section) => section.id === "l_ranked")!;
        expect(ranked.settings.rank).toBe("best_selling");
        ranked.settings.rank = "trending";
        expect(codes(doc)).toEqual([]);
        ranked.settings.rank = "popularity";
        expect(codes(doc)).toContain("setting_invalid");
    });

    it("caps the zone above the grid at four blocks", () => {
        let doc = fresh();
        for (const type of ["cat_banner", "cat_text", "cat_text", "cat_collection"])
            doc = ok(insert(doc, "listing", "above_grid", type));
        expect(insert(doc, "listing", "above_grid", "cat_text").ok).toBe(false);
    });

    it("validates the page settings against their options", () => {
        const doc = fresh();
        for (const value of ["newest", "discount", "default"]) {
            expect(applyCommand(doc, manifest, { op: "page_setting", page: "listing", key: "default_sort", value }).ok).toBe(
                true,
            );
        }
        expect(
            applyCommand(doc, manifest, { op: "page_setting", page: "listing", key: "default_sort", value: "random" }).ok,
        ).toBe(false);
        expect(applyCommand(doc, manifest, { op: "page_setting", page: "listing", key: "card_style", value: "list" }).ok).toBe(
            true,
        );
        expect(applyCommand(doc, manifest, { op: "page_setting", page: "listing", key: "card_style", value: "huge" }).ok).toBe(
            false,
        );
    });

    it("rejects a javascript: link and HTML in a text block", () => {
        const doc = fresh();
        zone(doc, "listing", "above_grid").push({
            id: "text_bad",
            type: "bazaar.cat_text",
            v: 1,
            settings: { title: { fa: "<b>حراج</b>" }, link: "javascript:alert(1)" },
        });
        expect(codes(doc)).toEqual(expect.arrayContaining(["text_html", "link_invalid"]));
    });

    it("hints: empty blocks, a two-slide carousel, see-all not last, a link without a label", () => {
        const before = fresh();
        let doc = ok(insert(before, "listing", "above_grid", "cat_collection"));
        doc = ok(insert(doc, "listing", "above_grid", "cat_banners"));
        doc = ok(applyCommand(doc, manifest, { op: "move", page: "listing", id: "l_see_all", zone: "landing", index: 0 }));
        const withText = ok(insert(doc, "listing", "landing", "cat_text", 1));
        const text = added(doc, withText, "listing", "landing");
        doc = ok(
            applyCommand(withText, manifest, {
                op: "setting",
                page: "listing",
                id: text.id,
                key: "link",
                value: "/products?on_sale=1",
            }),
        );
        doc = ok(
            applyCommand(doc, manifest, {
                op: "setting",
                page: "listing",
                id: text.id,
                key: "body",
                value: { fa: "راهنمای خرید" },
            }),
        );
        const hints = runHints(doc, manifest, "listing").sections.flatMap((s) => s.hints.map((h) => h.message));
        expect(hints).toEqual(
            expect.arrayContaining([
                "composer.sections.cat_collection.hints.empty",
                "composer.sections.cat_banners.hints.empty",
                "composer.sections.cat_see_all.hints.last",
                "composer.sections.cat_text.hints.cta",
            ]),
        );
        expect(runHints(fresh(), manifest, "listing").sections).toEqual([]);
    });

    it("gives a v1 ranked list (stored without its bands) the classic bands back on read", () => {
        const doc = fresh();
        const ranked = zone(doc, "listing", "landing").find((s) => s.id === "l_ranked")!;
        Object.assign(ranked, { v: 1, settings: { divider_before: "none", divider_after: "none" } });
        const read = zone(normalizeDesign(doc, manifest), "listing", "landing").find((s) => s.id === "l_ranked")!;
        expect(read).toMatchObject({ v: 2, settings: { divider_before: "band", divider_after: "band" } });

        const chosen = fresh();
        const own = zone(chosen, "listing", "landing").find((s) => s.id === "l_ranked")!;
        Object.assign(own, { v: 2, settings: { divider_before: "none", divider_after: "none" } });
        expect(
            zone(normalizeDesign(chosen, manifest), "listing", "landing").find((s) => s.id === "l_ranked")!.settings,
        ).toMatchObject({
            divider_before: "none",
        });
    });
});
