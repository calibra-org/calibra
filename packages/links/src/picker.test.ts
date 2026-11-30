import { describe, expect, it } from "vitest";

import { type LinkValue, linkKey } from "./model";
import { parseLinkInput } from "./parse";
import { flattenOptions, optionLink, pickerSections } from "./picker";
import type { LinkTarget } from "./rank";
import type { LinkSearchResult } from "./search";

function target(link: LinkValue, label: string, extra: Partial<LinkTarget> = {}): LinkTarget {
    return {
        key: linkKey(link),
        kind: link.kind,
        link,
        label,
        secondary: null,
        path: null,
        thumbnail: null,
        published: true,
        ...extra,
    };
}

const phones = target({ kind: "category", id: 1 }, "Phones", { has_children: true });
const laptops = target({ kind: "category", id: 2 }, "Laptops");
const home = target({ kind: "page", key: "home" }, "Home");
const s25 = target({ kind: "product", id: 7 }, "Galaxy S25");
const samsung = target({ kind: "brand", id: 3 }, "Samsung");

const result = (mode: LinkSearchResult["mode"], results: LinkTarget[], trail: LinkTarget[] = []): LinkSearchResult => ({
    mode,
    results,
    trail,
});

describe("pickerSections", () => {
    it("suggests recents first, then pages, categories and brands", () => {
        const sections = pickerSections({
            query: "",
            group: "all",
            data: result("suggest", [phones, samsung, home]),
            recents: [s25],
            paste: null,
        });
        expect(sections.map((section) => section.kind)).toEqual(["recent", "pages", "categories", "brands"]);
        expect(sections[2]!.options[0]).toMatchObject({ type: "target", drill: true });
    });

    it("filters recents by the kind filter", () => {
        const sections = pickerSections({
            query: "",
            group: "categories",
            data: result("suggest", []),
            recents: [s25, laptops],
            paste: null,
        });
        expect(flattenOptions(sections).map((option) => option.id)).toEqual(["r:category:2"]);
    });

    it("groups search results by their best hit and ends with search + external actions", () => {
        const sections = pickerSections({
            query: "gal",
            group: "all",
            data: result("search", [s25, phones]),
            recents: [],
            paste: null,
        });
        expect(sections.map((section) => section.kind)).toEqual(["products", "categories", "actions"]);
        const actions = sections.at(-1)!.options;
        expect(actions.map((option) => option.type)).toEqual(["search", "external"]);
        expect(optionLink(actions[0]!)).toEqual({ v: 1, kind: "search", query: "gal" });
        expect(optionLink(actions[1]!)).toBeNull();
    });

    it("offers no shop search under a non-page filter", () => {
        const sections = pickerSections({
            query: "gal",
            group: "products",
            data: result("search", [s25]),
            recents: [],
            paste: null,
        });
        expect(sections.at(-1)!.options.map((option) => option.type)).toEqual(["external"]);
    });

    it("browses the tree with the current category first", () => {
        const sections = pickerSections({
            query: "",
            group: "categories",
            data: result("browse", [laptops], [phones]),
            recents: [],
            paste: null,
        });
        expect(flattenOptions(sections).map((option) => option.type)).toEqual(["parent", "target"]);
    });

    it("turns a paste into one option and prefers the looked-up target", () => {
        const parsed = parseLinkInput("/category/phones");
        const pending = pickerSections({
            query: "/category/phones",
            group: "all",
            data: null,
            recents: [],
            paste: { input: "/category/phones", parsed, resolved: null, pending: true },
        });
        expect(flattenOptions(pending)[0]).toMatchObject({ type: "paste", pending: true, link: { kind: "path" } });
        const done = pickerSections({
            query: "/category/phones",
            group: "all",
            data: null,
            recents: [],
            paste: {
                input: "/category/phones",
                parsed,
                resolved: { input: "/category/phones", link: phones.link, target: phones },
                pending: false,
            },
        });
        expect(flattenOptions(done)[0]).toMatchObject({ type: "paste", link: { kind: "category", id: 1 }, target: phones });
        const external = pickerSections({
            query: "http://x.ir",
            group: "all",
            data: null,
            recents: [],
            paste: { input: "http://x.ir", parsed: parseLinkInput("http://x.ir"), resolved: null, pending: false },
        });
        expect(flattenOptions(external)[0]).toMatchObject({ type: "paste", external: true, insecure: true });
        const invalid = pickerSections({
            query: "javascript:x",
            group: "all",
            data: null,
            recents: [],
            paste: { input: "javascript:x", parsed: parseLinkInput("javascript:x"), resolved: null, pending: false },
        });
        expect(flattenOptions(invalid).map((option) => option.type)).toEqual(["external"]);
    });
});
