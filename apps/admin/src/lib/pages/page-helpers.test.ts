import { describe, expect, it } from "vitest";

import { apiErrorCode } from "#/lib/api-errors";
import { ProxyError } from "#/lib/queries/api-client";
import type { AdminPagePreset, PageReference } from "#/lib/queries/pages";

import {
    autoSlug,
    groupReferences,
    linkedFromFooter,
    pageFieldErrors,
    pageTitle,
    readablePagePath,
    recommendedToCreate,
    referenceComposerTarget,
    referencesFromError,
    seoDescriptionHint,
    seoTitleHint,
    shopHost,
    slugBlocksSave,
    snippetTitle,
    slugState,
    statusTone,
    storefrontPageUrl,
    typingSlug,
} from "./page-helpers";

const ref = (overrides: Partial<PageReference>): PageReference => ({
    surface: "design_draft",
    page_id: null,
    post_id: null,
    page_key: "footer",
    section_id: "s1",
    label: { fa: "طراحی فروشگاه", en: "Shop design" },
    ...overrides,
});

describe("pageTitle", () => {
    it("shows the main language's title, falling back to any stored one", () => {
        expect(pageTitle({ fa: "درباره ما", en: "About us" }, "fa")).toBe("درباره ما");
        expect(pageTitle({ fa: "درباره ما", en: "About us" }, "en")).toBe("About us");
        expect(pageTitle({ fa: "", en: "About us" }, "fa")).toBe("About us");
        expect(pageTitle({ fa: "درباره ما", en: null }, "en")).toBe("درباره ما");
    });
});

describe("addresses", () => {
    it("shows the decoded path for reading", () => {
        expect(readablePagePath("درباره-ما")).toBe("/pages/درباره-ما");
    });

    it("builds the shopper URL with the slug encoded once and the /en prefix", () => {
        expect(storefrontPageUrl("https://shop.example/", "about", "fa")).toBe("https://shop.example/pages/about");
        expect(storefrontPageUrl("https://shop.example", "about", "en")).toBe("https://shop.example/en/pages/about");
        expect(storefrontPageUrl("https://shop.example", "درباره", "fa")).toBe(
            `https://shop.example/pages/${encodeURIComponent("درباره")}`,
        );
    });

    it("refuses to guess a host", () => {
        expect(storefrontPageUrl("", "about", "fa")).toBeNull();
        expect(storefrontPageUrl(undefined, "about", "fa")).toBeNull();
        expect(storefrontPageUrl("not a url", "about", "fa")).toBeNull();
        expect(storefrontPageUrl("javascript:alert(1)", "about", "fa")).toBeNull();
    });
});

describe("autoSlug", () => {
    it("prefers the preset's short slug", () => {
        expect(autoSlug("درباره ما", "about")).toBe("about");
    });

    it("derives the slug from the title being written, Latin or Persian", () => {
        expect(autoSlug("Summer Sale!")).toBe("summer-sale");
        expect(autoSlug("فروش ویژهٔ تابستان")).toBe("فروش-ویژه-تابستان");
        expect(autoSlug("")).toBe("");
    });
});

describe("typingSlug", () => {
    it("normalizes as the operator types, keeping a trailing separator for the next word", () => {
        expect(typingSlug("About ")).toBe("about-");
        expect(typingSlug("About Us")).toBe("about-us");
        expect(typingSlug("درباره‌")).toBe("درباره-");
        expect(typingSlug("--")).toBe("");
        expect(typingSlug("كتاب ۱۲")).toBe("کتاب-12");
    });
});

describe("slugState", () => {
    it("catches local problems without waiting for the server", () => {
        expect(slugState("", undefined).kind).toBe("empty");
        expect(slugState("123", undefined).kind).toBe("invalid");
        expect(slugState("new", undefined).kind).toBe("reserved");
    });

    it("treats the saved slug as unchanged", () => {
        expect(slugState("about", undefined, "about").kind).toBe("unchanged");
    });

    it("waits for the check of the slug on screen", () => {
        expect(slugState("about", undefined).kind).toBe("checking");
        expect(slugState("about", { slug: "abou", available: true, reason: null }).kind).toBe("checking");
    });

    it("reads the server's verdict", () => {
        expect(slugState("about", { slug: "about", available: true, reason: null }).kind).toBe("available");
        expect(slugState("about", { slug: "about", available: false, reason: "taken" }).kind).toBe("taken");
        expect(slugState("about", { slug: "about", available: false, reason: "history" }).kind).toBe("history");
        expect(slugState("about", { slug: "about", available: false, reason: "reserved" }).kind).toBe("reserved");
    });

    it("blocks saving only on a definite problem", () => {
        expect(slugBlocksSave({ kind: "available" })).toBe(false);
        expect(slugBlocksSave({ kind: "unchanged" })).toBe(false);
        expect(slugBlocksSave({ kind: "checking" })).toBe(false);
        for (const kind of ["empty", "invalid", "reserved", "taken", "history"] as const) {
            expect(slugBlocksSave({ kind })).toBe(true);
        }
    });
});

describe("statusTone", () => {
    it("gives each display status its own tone", () => {
        expect(statusTone("published")).toBe("success");
        expect(statusTone("hidden")).toBe("warning");
        expect(statusTone("scheduled")).toBe("info");
        expect(statusTone("draft")).toBe("neutral");
        expect(statusTone("trashed")).toBe("danger");
    });
});

describe("API errors", () => {
    const referenced = new ProxyError("409", 409, {
        errors: [{ message: "Still linked", code: "E_PAGE_REFERENCED", references: [ref({})] }],
    });
    const validation = new ProxyError("422", 422, {
        errors: [
            { message: "Taken", rule: "E_PAGE_SLUG_TAKEN", field: "slug" },
            { message: "Too long", rule: "maxLength", field: "seo.en.title" },
            { message: "Second slug message", rule: "required", field: "slug" },
            { message: "Unknown", rule: "x", field: "mystery" },
        ],
    });

    it("finds the domain code in either envelope", () => {
        expect(apiErrorCode(referenced)).toBe("E_PAGE_REFERENCED");
        expect(apiErrorCode(validation)).toBe("E_PAGE_SLUG_TAKEN");
        expect(apiErrorCode(new Error("network"))).toBeUndefined();
    });

    it("reads the references of a refused delete", () => {
        expect(referencesFromError(referenced)).toHaveLength(1);
        expect(referencesFromError(validation)).toBeNull();
    });

    it("maps the editing language's field errors to form fields, first message wins, others dropped", () => {
        expect(pageFieldErrors(validation, "en")).toEqual({ slug: "Taken", seoTitle: "Too long" });
        expect(pageFieldErrors(validation, "fa")).toEqual({ slug: "Taken" });
        expect(pageFieldErrors(referenced, "fa")).toEqual({});
    });
});

describe("references", () => {
    it("merges the draft and live copies of one place", () => {
        const groups = groupReferences([
            ref({ surface: "design_draft", section_id: "footer-links" }),
            ref({ surface: "design_published", section_id: "footer-links" }),
            ref({ surface: "page_draft", page_id: 7, page_key: "content", section_id: "a", label: { fa: "تماس" } }),
            ref({ surface: "page_draft", page_id: 7, page_key: "content", section_id: "b", label: { fa: "تماس" } }),
        ]);
        expect(groups).toHaveLength(2);
        expect(groups[0]).toMatchObject({ key: "design:footer", pageId: null, live: true, draft: true, sections: 1 });
        expect(groups[1]).toMatchObject({ key: "page:7", pageId: 7, live: false, draft: true, sections: 2 });
    });

    it("knows when the footer links to the page", () => {
        expect(linkedFromFooter([ref({ page_key: "footer" })])).toBe(true);
        expect(linkedFromFooter([ref({ page_key: "home" })])).toBe(false);
        expect(linkedFromFooter([ref({ surface: "page_draft", page_id: 3, page_key: "footer" })])).toBe(false);
    });
});

describe("SEO guidance", () => {
    it("warns past 60 title characters, counting letters not UTF-16 units", () => {
        expect(seoTitleHint("a".repeat(60))).toBe("ok");
        expect(seoTitleHint("a".repeat(61))).toBe("long");
        expect(seoTitleHint("😀".repeat(60))).toBe("ok");
    });

    it("warns on a description under 70 or over 160, and never on an empty one", () => {
        expect(seoDescriptionHint("")).toBe("ok");
        expect(seoDescriptionHint("a".repeat(69))).toBe("short");
        expect(seoDescriptionHint("a".repeat(70))).toBe("ok");
        expect(seoDescriptionHint("a".repeat(160))).toBe("ok");
        expect(seoDescriptionHint("a".repeat(161))).toBe("long");
    });
});

describe("recommendedToCreate", () => {
    it("lists the recommended presets the shop has no page for", () => {
        const preset = (key: AdminPagePreset["key"], recommended: boolean, exists: boolean): AdminPagePreset => ({
            key,
            slug: key,
            title: { fa: key },
            legal: false,
            recommended,
            exists,
        });
        const out = recommendedToCreate([preset("about", true, true), preset("terms", true, false), preset("faq", false, false)]);
        expect(out.map((item) => item.key)).toEqual(["terms"]);
    });
});

describe("search snippet", () => {
    it("titles like the storefront: the SEO title as is, else the page title and the shop name", () => {
        expect(snippetTitle("  Our story  ", "About", "Volta")).toBe("Our story");
        expect(snippetTitle("", "درباره ما", "ولتا")).toBe("درباره ما | ولتا");
        expect(snippetTitle("", "About", null)).toBe("About");
        expect(snippetTitle("", "  ", "Volta")).toBe("");
    });

    it("shows the store's host on the address line", () => {
        expect(shopHost("https://volta.example.com")).toBe("volta.example.com");
        expect(shopHost("http://localhost:13001/")).toBe("localhost:13001");
        expect(shopHost(null)).toBe("");
        expect(shopHost("not a url")).toBe("");
    });
});

describe("referenceComposerTarget", () => {
    it("opens the linking page, else the design page the link lives on", () => {
        expect(referenceComposerTarget({ pageId: 7, postId: null, scope: null })).toBe("page:7");
        expect(referenceComposerTarget({ pageId: null, postId: null, scope: "footer" })).toBe("home");
        expect(referenceComposerTarget({ pageId: null, postId: null, scope: "listing" })).toBe("listing");
        expect(referenceComposerTarget({ pageId: null, postId: null, scope: "content" })).toBeNull();
        expect(referenceComposerTarget({ pageId: null, postId: 3, scope: null })).toBeNull();
    });

    it("a scheduled publish counts as a page reference (draft side)", () => {
        const groups = groupReferences([
            { surface: "page_scheduled", page_id: 4, page_key: "content", section_id: "s1", label: { fa: "x" } },
        ] as PageReference[]);
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({ pageId: 4, live: false, draft: true });
    });

    it("a blog post's draft and live body read as one post row", () => {
        const post = (surface: PageReference["surface"]): PageReference => ({
            surface,
            page_id: null,
            post_id: 9,
            page_key: null,
            section_id: null,
            label: { fa: "راهنمای خرید" },
        });
        const groups = groupReferences([post("post_draft"), post("post_published"), ref({})]);
        expect(groups).toHaveLength(2);
        expect(groups[0]).toMatchObject({ key: "post:9", postId: 9, pageId: null, scope: null, live: true, draft: true });
    });
});
