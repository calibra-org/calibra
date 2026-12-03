import { describe, expect, it } from "vitest";

import { CATEGORY_ICON_KEYWORDS } from "../category-icons";
import {
    LUCIDE_ICON_CATEGORIES_VERSION,
    LUCIDE_ICON_CATEGORY_MEMBERS_JSON,
    LUCIDE_ICON_CATEGORY_META,
    LUCIDE_ICON_TAGS_JSON,
} from "../lucide-icon-categories";
import { LUCIDE_ICON_NODES_JSON, LUCIDE_ICON_NODES_VERSION } from "../lucide-icon-nodes";

import { lucideIconCatalogue } from "./data";
import { LUCIDE_ICON_KEYWORDS_FA } from "./keywords-fa";

/** The icon list `pnpm icons:sync` wrote with the geometry (the admin test pins it to lucide-react). */
const LUCIDE_ICON_NAMES = Object.keys(JSON.parse(LUCIDE_ICON_NODES_JSON) as Record<string, unknown>).sort();
const LUCIDE_VERSION = LUCIDE_ICON_NODES_VERSION;

const members = JSON.parse(LUCIDE_ICON_CATEGORY_MEMBERS_JSON) as Record<string, string[]>;
const tags = JSON.parse(LUCIDE_ICON_TAGS_JSON) as Record<string, string[]>;
const known = new Set(LUCIDE_ICON_NAMES);

describe("generated lucide categories (run `pnpm icons:sync` if this fails)", () => {
    it("matches the icon-name list's lucide version", () => {
        expect(LUCIDE_ICON_CATEGORIES_VERSION).toBe(LUCIDE_VERSION);
    });

    it("puts every icon in at least one category, «سایر» included", () => {
        const placed = new Set(Object.values(members).flat());
        expect(LUCIDE_ICON_NAMES.filter((name) => !placed.has(name))).toEqual([]);
    });

    it("names no unknown icon, in members, tags or category tabs", () => {
        expect(
            Object.values(members)
                .flat()
                .filter((name) => !known.has(name)),
        ).toEqual([]);
        expect(Object.keys(tags).filter((name) => !known.has(name))).toEqual([]);
        expect(LUCIDE_ICON_CATEGORY_META.filter((category) => !known.has(category.icon))).toEqual([]);
    });

    it("has one member list per category, without duplicates, and closes with «سایر»", () => {
        expect(Object.keys(members)).toEqual(LUCIDE_ICON_CATEGORY_META.map((category) => category.id));
        for (const list of Object.values(members)) expect(new Set(list).size).toBe(list.length);
        expect(LUCIDE_ICON_CATEGORY_META.at(-1)).toMatchObject({ id: "other", fa: "سایر" });
        expect(new Set(LUCIDE_ICON_CATEGORY_META.map((category) => category.id)).size).toBe(LUCIDE_ICON_CATEGORY_META.length);
    });

    it("opens with the shop's categories and titles every one in Persian", () => {
        expect(LUCIDE_ICON_CATEGORY_META.slice(0, 3).map((category) => category.id)).toEqual([
            "shopping",
            "finance",
            "logistics",
        ]);
        for (const category of LUCIDE_ICON_CATEGORY_META) expect(category.fa).toMatch(/[؀-ۿ]/);
    });

    it("keeps upstream membership (an icon may sit in several categories)", () => {
        expect(members.shopping).toContain("shopping-cart");
        expect(members.devices).toContain("smartphone");
        expect(Object.values(members).filter((list) => list.includes("receipt")).length).toBeGreaterThan(1);
    });
});

describe("curated Persian keywords", () => {
    it("only name real lucide icons", () => {
        expect(Object.keys(LUCIDE_ICON_KEYWORDS_FA).filter((name) => !known.has(name))).toEqual([]);
        expect(CATEGORY_ICON_KEYWORDS.filter((entry) => !known.has(entry.icon))).toEqual([]);
    });
});

describe("lucideIconCatalogue", () => {
    const catalogue = lucideIconCatalogue((text) => text.toLowerCase().trim());

    it("covers every icon once, in browse order, without empty categories", () => {
        expect(catalogue.names).toEqual(LUCIDE_ICON_NAMES);
        expect(catalogue.categories[0]?.id).toBe("shopping");
        expect(catalogue.categories.every((category) => category.icons.length > 0)).toBe(true);
    });

    it("is parsed once per fold function", () => {
        const fold = (text: string) => text;
        expect(lucideIconCatalogue(fold)).toBe(lucideIconCatalogue(fold));
    });
});
