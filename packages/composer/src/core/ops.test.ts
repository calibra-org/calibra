import { describe, expect, it } from "vitest";

import { BAZAAR_MANIFEST } from "../templates/bazaar/index";

import { runHints } from "./hints";
import { applyCommand, canApply, type Command } from "./ops";
import type { DesignDocument } from "./types";
import { defaultDesign, validateDocument } from "./validate";

const manifest = BAZAAR_MANIFEST;
const fresh = (): DesignDocument => defaultDesign(manifest);
const order = (doc: DesignDocument) => doc.pages.home!.zones.main!.map((s) => s.id);

function apply(doc: DesignDocument, command: Command): DesignDocument {
    const result = applyCommand(doc, manifest, command);
    if (!result.ok) throw new Error(result.reason.key);
    expect(validateDocument(result.doc, manifest).errors).toEqual([]);
    return result.doc;
}

describe("commands", () => {
    it("moves a section and leaves the input untouched", () => {
        const doc = fresh();
        const next = apply(doc, { op: "move", page: "home", id: "d_trust_strip", zone: "main", index: 0 });
        expect(order(next)[0]).toBe("d_trust_strip");
        expect(order(doc)[0]).toBe("d_hero");
    });

    it("refuses moving into a locked zone or another page's zone", () => {
        const doc = fresh();
        expect(canApply(doc, manifest, { op: "move", page: "home", id: "d_hero", zone: "header", index: 0 })).toEqual({
            ok: false,
            reason: { key: "composer.reasons.locked_zone" },
        });
        expect(canApply(doc, manifest, { op: "move", page: "product", id: "p_related", zone: "details", index: 0 }).ok).toBe(
            false,
        );
    });

    it("inserts with defaults, enforces unique and page caps", () => {
        const doc = fresh();
        const next = apply(doc, {
            op: "insert",
            page: "home",
            zone: "main",
            index: 2,
            type: "bazaar.promo_tiles",
            id: "new_tiles",
        });
        expect(order(next)[2]).toBe("new_tiles");
        expect(next.pages.home!.zones.main![2]!.settings).toMatchObject({ divider_before: "none", slides: [] });
        const unique = canApply(doc, manifest, { op: "insert", page: "home", zone: "main", index: 0, type: "bazaar.shortcuts" });
        expect(unique.ok ? null : unique.reason.key).toBe("composer.reasons.unique");
    });

    it("removes, refuses removing required, duplicates where allowed", () => {
        const doc = fresh();
        expect(order(apply(doc, { op: "remove", page: "home", id: "d_shortcuts" }))).not.toContain("d_shortcuts");
        expect(canApply(doc, manifest, { op: "remove", page: "product", id: "p_specs" }).ok).toBe(false);
        const dup = apply(doc, { op: "duplicate", page: "home", id: "d_pair_upper", newId: "pair_copy" });
        expect(order(dup).indexOf("pair_copy")).toBe(order(dup).indexOf("d_pair_upper") + 1);
        expect(canApply(doc, manifest, { op: "duplicate", page: "home", id: "d_hero" }).ok).toBe(false);
    });

    it("hides per device and validates settings", () => {
        let doc = apply(fresh(), { op: "hide", page: "home", id: "d_brands", device: "mobile", hidden: true });
        expect(doc.pages.home!.zones.main!.find((s) => s.id === "d_brands")!.hidden).toEqual({ mobile: true });
        doc = apply(doc, { op: "hide", page: "home", id: "d_brands", device: "mobile", hidden: false });
        expect(doc.pages.home!.zones.main!.find((s) => s.id === "d_brands")!.hidden).toBeUndefined();
        expect(
            canApply(doc, manifest, { op: "setting", page: "home", id: "d_brands", key: "divider_before", value: "huge" }).ok,
        ).toBe(false);
        expect(canApply(doc, manifest, { op: "page_setting", page: "listing", key: "card_style", value: "dense" }).ok).toBe(true);
    });

    it("applies theme presets and refuses bad colours", () => {
        const doc = apply(fresh(), { op: "theme_preset", preset: "mono_minimal" });
        expect(doc.theme).toMatchObject({ preset: "mono_minimal", corners: "sharp", fonts: "plex" });
        expect(canApply(doc, manifest, { op: "theme", patch: { brand_color: "url(javascript:x)" } }).ok).toBe(false);
    });
});

describe("hints", () => {
    it("suggests the hero first and flags sections hidden everywhere", () => {
        let doc = apply(fresh(), { op: "move", page: "home", id: "d_hero", zone: "main", index: 3 });
        doc = apply(doc, { op: "hide", page: "home", id: "d_brands", device: "both", hidden: true });
        const hints = runHints(doc, manifest, "home");
        const byId = Object.fromEntries(hints.sections.map((s) => [s.sectionId, s.hints.map((h) => h.id)]));
        expect(byId.d_hero).toContain("prefer_first");
        expect(byId.d_brands).toContain("hidden_everywhere");
        expect(hints.page.map((h) => h.id)).not.toContain("page_too_long");
    });

    it("never flags the untouched default pages as too long, only pages grown past the limit", () => {
        for (const page of ["home", "product", "listing"]) {
            expect(runHints(fresh(), manifest, page).page.map((h) => h.id)).not.toContain("page_too_long");
        }
        let doc = fresh();
        for (let i = 0; i < 4; i += 1) {
            doc = apply(doc, {
                op: "insert",
                page: "home",
                zone: "main",
                index: 0,
                type: "bazaar.image_banner",
                id: `banner_${i}x`,
            });
        }
        expect(runHints(doc, manifest, "home").page.map((h) => h.id)).toContain("page_too_long");
    });
});
