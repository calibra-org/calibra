import { LINK_VERSION, type LinkTarget, type LinkValue } from "@calibra/links";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import en from "../../../messages/en.json";
import fa from "../../../messages/fa.json";

import { describeLink } from "./describe";
import { previewUrl, richTextHref, withHttps } from "./href";
import { LinkChip } from "./link-chip";
import { LinkPicker } from "./link-picker";

const category: LinkValue = { v: LINK_VERSION, kind: "category", id: 12 };
const collection: LinkValue = { v: LINK_VERSION, kind: "collection", id: 4 };

function target(overrides: Partial<LinkTarget> = {}): LinkTarget {
    return {
        key: "category:12",
        kind: "category",
        link: category,
        label: "گوشی موبایل",
        secondary: null,
        path: "/category/%DA%AF%D9%88%D8%B4%DB%8C",
        thumbnail: null,
        published: true,
        ...overrides,
    };
}

function render(node: ReactNode, locale: "fa" | "en" = "en"): string {
    return renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} messages={locale === "fa" ? fa : en}>
            {node}
        </NextIntlClientProvider>,
    );
}

describe("richTextHref", () => {
    it("uses the id route for entity links, so a rename never breaks the description", () => {
        expect(richTextHref(category, target())).toBe("/category/12");
        expect(richTextHref({ v: 1, kind: "product", id: 7 }, null)).toBe("/product/7");
    });

    it("falls back to the resolved path for a collection, which has no id route", () => {
        const picked = target({ key: "collection:4", kind: "collection", link: collection, path: "/collections/summer" });
        expect(richTextHref(collection, picked)).toBe("/collections/summer");
    });

    it("has nothing to store for a collection without a resolved path", () => {
        expect(richTextHref(collection, null)).toBeNull();
    });

    it("keeps an external address, normalized", () => {
        expect(richTextHref({ v: 1, kind: "url", href: "https://example.com" }, null)).toBe("https://example.com/");
    });

    it("refuses an unsafe external address", () => {
        expect(richTextHref({ v: 1, kind: "url", href: "javascript:alert(1)" }, null)).toBeNull();
    });

    it("links a shop search to the search page with its query", () => {
        expect(richTextHref({ v: 1, kind: "search", query: "کفش" }, null)).toMatch(/^\/search\?q=/);
    });
});

describe("previewUrl", () => {
    it("puts a shop path on the storefront origin", () => {
        expect(previewUrl(category, "/category/phones", "https://shop.example.ir/")).toBe(
            "https://shop.example.ir/category/phones",
        );
    });

    it("has no preview for a shop path without a storefront origin", () => {
        expect(previewUrl(category, "/category/phones", "")).toBeNull();
    });

    it("opens an external link as is", () => {
        expect(previewUrl({ v: 1, kind: "url", href: "https://example.com/a" }, null, "")).toBe("https://example.com/a");
    });
});

describe("withHttps", () => {
    it.each([
        ["example.com/x", "https://example.com/x"],
        ["http://example.com", "http://example.com"],
        ["  ", ""],
    ])("%s → %s", (input, expected) => {
        expect(withHttps(input)).toBe(expected);
    });
});

describe("describeLink", () => {
    const t = (key: string, values?: Record<string, string | number>) => `${key}${values ? JSON.stringify(values) : ""}`;

    it("leaves entity links to the API", () => {
        expect(describeLink(category, t)).toBeNull();
    });

    it("names a shop page from the catalogue", () => {
        expect(describeLink({ v: 1, kind: "page", key: "cart" }, t)?.label).toBe("pages.cart");
    });

    it("shows an external address by host and path", () => {
        const described = describeLink({ v: 1, kind: "url", href: "https://example.com/about" }, t);
        expect(described?.label).toBe("example.com/about");
        expect(described?.secondary).toBe("https://example.com/about");
    });
});

describe("LinkChip", () => {
    it("shows the resolved target's name, kind and readable left-to-right path", () => {
        const html = render(<LinkChip link={category} target={target()} />, "fa");
        expect(html).toContain("گوشی موبایل");
        expect(html).toContain(fa.LinkPicker.kinds.category);
        expect(html).toContain('dir="ltr"');
        expect(html).toContain("/category/گوشی");
    });

    it("notes a target shoppers cannot see instead of its path", () => {
        const html = render(<LinkChip link={category} target={target({ published: false })} />);
        expect(html).toContain(en.LinkPicker.hidden);
        expect(html).not.toContain("/category/");
    });

    it("says when the target no longer exists", () => {
        const html = render(<LinkChip link={category} target="missing" />);
        expect(html).toContain(en.LinkPicker.missing);
    });

    it("shows the thumbnail when the target has one", () => {
        const html = render(<LinkChip link={category} target={target({ thumbnail: "https://cdn.example.com/a.webp" })} />);
        expect(html).toContain('src="https://cdn.example.com/a.webp"');
    });

    it("keeps a loading line while the target resolves", () => {
        const html = render(<LinkChip link={category} target={null} />);
        expect(html).toContain('aria-busy="true"');
        expect(html).toContain(en.LinkPicker.loadingChip);
    });
});

describe("LinkPicker", () => {
    it("invites a choice when empty, with no clear action", () => {
        const html = render(<LinkPicker value={null} onChange={() => {}} id="banner-link" />, "fa");
        expect(html).toContain(fa.LinkPicker.choose);
        expect(html).toContain('id="banner-link"');
        expect(html).not.toContain(fa.LinkPicker.clear);
    });

    it("describes a page link in the browser and offers change and clear", () => {
        const html = render(<LinkPicker value={{ v: 1, kind: "page", key: "cart" }} onChange={() => {}} />);
        expect(html).toContain(en.LinkPicker.pages.cart);
        expect(html).toContain(en.LinkPicker.change);
        expect(html).toContain(en.LinkPicker.clear);
    });
});
