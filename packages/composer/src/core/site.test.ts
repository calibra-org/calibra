import { describe, expect, it } from "vitest";

import { DEFAULT_FOOTER_COLUMNS, FOOTER_LINKS, FOOTER_SEALS, FOOTER_SOCIAL } from "../templates/bazaar/footer";
import { BAZAAR_MANIFEST } from "../templates/bazaar/index";

import { applyCommand, canApply, type Command, findSection } from "./ops";
import { isSiteZone, pageView, sectionPathOf, zoneSections } from "./scope";
import type { DesignDocument } from "./types";
import { DESIGN_SCHEMA, defaultDesign, normalizeDesign, upgradeDocument, validateDocument } from "./validate";

const manifest = BAZAAR_MANIFEST;
const fresh = (): DesignDocument => defaultDesign(manifest);
const footer = (doc: DesignDocument) => doc.site.zones.footer!.map((section) => section.id);

function apply(doc: DesignDocument, command: Command): DesignDocument {
    const result = applyCommand(doc, manifest, command);
    if (!result.ok) throw new Error(result.reason.key);
    expect(validateDocument(result.doc, manifest).errors).toEqual([]);
    return result.doc;
}

describe("the site-wide scope (footer)", () => {
    it("is part of the default design and every page shows it", () => {
        const doc = fresh();
        expect(doc.schema).toBe(DESIGN_SCHEMA);
        expect(footer(doc)).toEqual([
            "d_footer_contact",
            "d_footer_promises",
            "d_footer_links",
            "d_footer_social",
            "d_footer_about",
            "d_footer_seals",
        ]);
        for (const page of ["home", "product", "listing"]) {
            expect(isSiteZone(manifest, page, "footer")).toBe(true);
            expect(zoneSections(doc, page, "footer")).toBe(doc.site.zones.footer);
            expect(doc.pages[page]!.zones.footer).toBeUndefined();
        }
        expect(isSiteZone(manifest, "home", "main")).toBe(false);
    });

    it("seeds the hand-written footer's three link columns", () => {
        const links = fresh().site.zones.footer!.find((section) => section.type === FOOTER_LINKS.type)!;
        expect(links.settings.columns).toEqual(DEFAULT_FOOTER_COLUMNS);
        expect(validateDocument(fresh(), manifest).errors).toEqual([]);
    });

    it("pageView is stable for the same document (editor selectors rely on it)", () => {
        const doc = fresh();
        expect(pageView(doc, "home")).toBe(pageView(doc, "home"));
        expect(pageView(doc, "home")!.zones.main).toBe(doc.pages.home!.zones.main);
    });

    it("a move on one page reorders the footer of every page, and stays in the site scope", () => {
        const before = fresh();
        const doc = apply(before, { op: "move", page: "product", id: "d_footer_seals", zone: "footer", index: 0 });
        expect(footer(doc)[0]).toBe("d_footer_seals");
        expect(zoneSections(doc, "home", "footer")[0]!.id).toBe("d_footer_seals");
        expect(doc.pages).toBe(before.pages);
    });

    it("hides, edits and removes footer sections through the usual commands", () => {
        let doc = apply(fresh(), { op: "hide", page: "home", id: "d_footer_promises", device: "mobile", hidden: true });
        expect(findSection(doc, "listing", "d_footer_promises")!.section.hidden).toEqual({ mobile: true });
        doc = apply(doc, {
            op: "setting",
            page: "home",
            id: "d_footer_social",
            key: "links",
            value: [{ network: "instagram", handle: "https://instagram.com/volta.shop/" }],
        });
        expect(doc.site.zones.footer!.find((s) => s.id === "d_footer_social")!.settings.links).toEqual([
            { network: "instagram", handle: "volta.shop" },
        ]);
        doc = apply(doc, { op: "remove", page: "home", id: "d_footer_social" });
        expect(footer(doc)).not.toContain("d_footer_social");
        doc = apply(doc, { op: "insert", page: "listing", zone: "footer", index: 1, type: FOOTER_SOCIAL.type, id: "s_social1" });
        expect(footer(doc)[1]).toBe("s_social1");
    });

    it("keeps page and site sections apart", () => {
        const doc = fresh();
        expect(canApply(doc, manifest, { op: "move", page: "home", id: "d_footer_seals", zone: "main", index: 0 }).ok).toBe(
            false,
        );
        expect(canApply(doc, manifest, { op: "move", page: "home", id: "d_hero", zone: "footer", index: 0 }).ok).toBe(false);
        expect(canApply(doc, manifest, { op: "insert", page: "home", zone: "main", index: 0, type: FOOTER_SEALS.type }).ok).toBe(
            false,
        );
        expect(
            canApply(doc, manifest, { op: "insert", page: "home", zone: "footer", index: 0, type: FOOTER_SEALS.type }),
        ).toEqual({ ok: false, reason: { key: "composer.reasons.unique", params: { section: FOOTER_SEALS.label } } });
    });

    it("refuses footer sections written into a page, and page sections written into the site", () => {
        const doc = structuredClone(fresh()) as unknown as Record<string, any>;
        doc.pages.home.zones.footer = [];
        expect(validateDocument(doc, manifest).errors.map((issue) => issue.code)).toContain("unknown_zone");
        const site = structuredClone(fresh()) as unknown as Record<string, any>;
        site.site.zones.footer.push(structuredClone(fresh().pages.home!.zones.main![0]));
        expect(validateDocument(site, manifest).errors).toContainEqual(
            expect.objectContaining({ code: "section_not_allowed_on_page", path: ["site", "zones", "footer", 6, "type"] }),
        );
    });

    it("keeps ids unique across pages and the site", () => {
        const doc = structuredClone(fresh()) as unknown as Record<string, any>;
        doc.site.zones.footer[0].id = "d_hero";
        expect(validateDocument(doc, manifest).errors.map((issue) => issue.code)).toContain("duplicate_id");
    });

    it("maps site and page issue paths to the section the editor shows", () => {
        expect(sectionPathOf(["site", "zones", "footer", 2, "settings", "columns"], "home")).toEqual({
            zone: "footer",
            index: 2,
            rest: ["settings", "columns"],
        });
        expect(sectionPathOf(["pages", "home", "zones", "main", 0], "home")).toEqual({ zone: "main", index: 0, rest: [] });
        expect(sectionPathOf(["pages", "product", "zones", "details", 0], "home")).toBeNull();
    });
});

describe("schema 1 → 2", () => {
    const v1 = () => {
        const { site: _site, ...rest } = fresh();
        const doc = { ...rest, schema: 1 } as Record<string, unknown>;
        (doc.pages as DesignDocument["pages"]).home!.zones.main!.reverse();
        return doc;
    };

    it("upgrades a stored version-1 document with the default footer and keeps its pages", () => {
        const upgraded = upgradeDocument(v1(), manifest) as DesignDocument;
        expect(upgraded.schema).toBe(2);
        expect(upgraded.site).toEqual(fresh().site);
        expect(upgraded.pages.home!.zones.main![0]!.id).toBe("d_trust_strip");
        expect(validateDocument(v1(), manifest).errors).toEqual([]);
        expect(normalizeDesign(v1(), manifest).site).toEqual(fresh().site);
    });

    it("ignores a `site` smuggled into a version-1 document", () => {
        const doc = { ...v1(), site: { zones: { footer: [] }, settings: {} } };
        expect((upgradeDocument(doc, manifest) as DesignDocument).site).toEqual(fresh().site);
    });

    it("leaves current and unknown documents alone", () => {
        const current = fresh();
        expect(upgradeDocument(current, manifest)).toBe(current);
        expect(upgradeDocument("nope", manifest)).toBe("nope");
        expect(validateDocument({ schema: 3, template: "bazaar", pages: {} }, manifest).errors[0]!.code).toBe("invalid_document");
    });

    it("fills a missing site with the default (a document from before the footer was composable)", () => {
        const { site: _site, ...rest } = fresh();
        expect(normalizeDesign(rest, manifest).site).toEqual(fresh().site);
    });
});

describe("footer field kinds", () => {
    const set = (id: string, key: string, value: unknown) =>
        applyCommand(fresh(), manifest, { op: "setting", page: "home", id, key, value });

    it("link columns: titles required, ids unique, links structured, caps enforced", () => {
        const column = (id: string, links: unknown[] = []) => ({ id, title: { fa: "راهنما" }, source: "links", links });
        const ok = set("d_footer_links", "columns", [
            column("fc_help1", [{ id: "fl_help1", link: { v: 1, kind: "url", href: "https://example.com/help" } }]),
        ]);
        expect(ok.ok).toBe(true);
        expect(set("d_footer_links", "columns", [{ ...column("fc_help1"), title: null }]).ok).toBe(false);
        expect(set("d_footer_links", "columns", [column("fc_help1"), column("fc_help1")]).ok).toBe(false);
        expect(
            set("d_footer_links", "columns", [
                column("fc_help1", [{ id: "fl_bad001", link: { kind: "url", href: "javascript:alert(1)" } }]),
            ]).ok,
        ).toBe(false);
        expect(set("d_footer_links", "columns", [column("fc_help1", [{ id: "fl_null01", link: null }])]).ok).toBe(false);
        expect(
            set(
                "d_footer_links",
                "columns",
                Array.from({ length: 6 }, (_, i) => column(`fc_col00${i}`)),
            ).ok,
        ).toBe(false);
        expect(
            set("d_footer_links", "columns", [
                column(
                    "fc_help1",
                    Array.from({ length: 11 }, (_, i) => ({ id: `fl_link0${i}`, link: { v: 1, kind: "deals" } })),
                ),
            ]).ok,
        ).toBe(false);
        expect(set("d_footer_links", "columns", [{ ...column("fc_help1"), title: { fa: "<b>x</b>" } }]).ok).toBe(false);
    });

    it("link columns record their rows for the tenant check", () => {
        const doc = apply(fresh(), {
            op: "setting",
            page: "home",
            id: "d_footer_links",
            key: "columns",
            value: [
                {
                    id: "fc_help1",
                    title: { fa: "دسته‌ها" },
                    source: "links",
                    links: [{ id: "fl_cat001", link: { v: 1, kind: "category", id: 12 } }],
                },
            ],
        });
        expect(validateDocument(doc, manifest).refs.links).toEqual([
            { kind: "category", id: 12, path: ["site", "zones", "footer", 2, "settings", "columns", 0, "links", 0, "link"] },
        ]);
    });

    it("contact: phones normalized and deduplicated, email checked", () => {
        const result = set("d_footer_contact", "phones", ["۰۲۱-۶۱۹۳۰۰۰۰", "+98 912 123 4567", "021 6193 0000"]);
        expect(result.ok && result.doc.site.zones.footer![0]!.settings.phones).toEqual(["02161930000", "09121234567"]);
        expect(set("d_footer_contact", "phones", ["call me"]).ok).toBe(false);
        expect(set("d_footer_contact", "phones", ["1", "2", "3", "4"]).ok).toBe(false);
        const email = set("d_footer_contact", "email", " Support@Volta.IR ");
        expect(email.ok && email.doc.site.zones.footer![0]!.settings.email).toBe("Support@volta.ir");
        expect(set("d_footer_contact", "email", "a@b").ok).toBe(false);
        expect(set("d_footer_contact", "email", "a b@c.com").ok).toBe(false);
        expect(set("d_footer_contact", "email", null).ok).toBe(true);
    });

    it("social: one per network, handles normalized, other sites refused", () => {
        expect(set("d_footer_social", "links", [{ network: "telegram", handle: "https://evil.com/volta_shop" }]).ok).toBe(false);
        expect(
            set("d_footer_social", "links", [
                { network: "telegram", handle: "volta_shop" },
                { network: "telegram", handle: "volta_two" },
            ]).ok,
        ).toBe(false);
        expect(set("d_footer_social", "links", [{ network: "myspace", handle: "x" }]).ok).toBe(false);
    });

    it("seals: identifiers only, per provider format", () => {
        const good = set("d_footer_seals", "seals", [{ provider: "enamad", id: "19077", code: "sScdOJOzhFxtcEqkjP7P" }]);
        expect(good.ok && good.doc.site.zones.footer![5]!.settings.seals).toEqual([
            { provider: "enamad", id: "19077", code: "sScdOJOzhFxtcEqkjP7P" },
        ]);
        expect(set("d_footer_seals", "seals", [{ provider: "enamad", id: "19077", code: "<script>" }]).ok).toBe(false);
        expect(
            set("d_footer_seals", "seals", [{ provider: "enamad", id: "1", code: "sScdOJOzhFxtcEqkjP7P", snippet: "<a>" }]).ok,
        ).toBe(false);
    });

    it("about: a long paragraph up to the paragraph cap", () => {
        expect(set("d_footer_about", "body", { fa: "ا".repeat(1500) }).ok).toBe(true);
        expect(set("d_footer_about", "body", { fa: "ا".repeat(1501) }).ok).toBe(false);
        expect(set("d_footer_about", "body", { fa: "a\nb\nc\nd\ne\nf\ng" }).ok).toBe(true);
    });
});
