import { describe, expect, it } from "vitest";

import type { PostDocument } from "#/components/ui/rich-text/post/post-model";

import {
    containsFolded,
    LONG_PARAGRAPH_WORDS,
    LONG_SENTENCE_WORDS,
    MIN_WORDS,
    type SeoCheck,
    type SeoCheckId,
    seoChecks,
    seoScore,
    sentencesOf,
    slugHasKeyword,
} from "./seo-checks";

type Block = Record<string, unknown>;

const text = (value: string, marks?: unknown[]) => ({ type: "text", text: value, ...(marks ? { marks } : {}) });
const para = (...content: unknown[]): Block => ({ type: "paragraph", content });
const p = (value: string) => para(text(value));
const heading = (level: 2 | 3 | 4, value = "تیتر"): Block => ({ type: "heading", attrs: { level }, content: [text(value)] });
const image = (alt: string): Block => ({ type: "image", attrs: { media_id: 1, alt, size: "full", align: "center" } });
const doc = (...content: Block[]) => ({ type: "doc", content }) as unknown as PostDocument;
const words = (count: number, word = "واژه") => Array.from({ length: count }, () => word).join(" ");
const internal = { type: "link", attrs: { link: { kind: "page", id: 3 } } };
const external = { type: "link", attrs: { link: { kind: "url", href: "https://example.com" } } };

const input = (document: PostDocument, over: Partial<Parameters<typeof seoChecks>[0]> = {}) => ({
    document,
    title: "راهنمای خرید گوشی",
    seoTitle: "",
    slug: "راهنمای-خرید-گوشی",
    seoDescription: "ب".repeat(120),
    focusKeyword: "",
    ...over,
});

function check(list: SeoCheck[], id: SeoCheckId): SeoCheck | undefined {
    return list.find((entry) => entry.id === id);
}

describe("containsFolded / slugHasKeyword", () => {
    it.each([
        ["راهنمای خريد گوشي", "خرید گوشی", true],
        ["می‌شود", "می شود", true],
        ["iPhone 17 Pro", "iphone", true],
        ["کفش ورزشی", "کیف", false],
        ["هرچیزی", " ", false],
    ])("%j contains %j → %s", (haystack, needle, expected) => {
        expect(containsFolded(haystack, needle)).toBe(expected);
    });

    it("reads dashes in a slug as spaces", () => {
        expect(slugHasKeyword("خرید-گوشی-ارزان", "گوشی ارزان")).toBe(true);
        expect(slugHasKeyword("buy_cheap-phone", "cheap phone")).toBe(true);
        expect(slugHasKeyword("خرید-کفش", "گوشی")).toBe(false);
    });
});

describe("sentencesOf", () => {
    it("splits after Persian and Latin sentence ends and line breaks", () => {
        expect(sentencesOf("اول است. دوم است؟ سوم!\nچهارم… پنجم")).toEqual(["اول است.", "دوم است؟", "سوم!", "چهارم…", "پنجم"]);
    });
});

describe("seoChecks", () => {
    it("asks for a focus keyword (info) instead of the keyword checks when none is set", () => {
        const list = seoChecks(input(doc(p("سلام"))));
        expect(check(list, "keywordSet")).toEqual({ id: "keywordSet", status: "info" });
        expect(check(list, "keywordInTitle")).toBeUndefined();
    });

    it("checks the keyword in the title, slug, first paragraph and an H2", () => {
        const pass = seoChecks(
            input(doc(p("این راهنمای خرید گوشی است."), heading(2, "چرا خرید گوشی سخت است")), { focusKeyword: "خرید گوشی" }),
        );
        for (const id of ["keywordInTitle", "keywordInSlug", "keywordInIntro", "keywordInHeading"] as const) {
            expect(check(pass, id)?.status).toBe("pass");
        }
        const fail = seoChecks(
            input(doc(p("مقدمه"), heading(3, "خرید گوشی")), { focusKeyword: "خرید گوشی", title: "مقاله", slug: "maghale" }),
        );
        for (const id of ["keywordInTitle", "keywordInSlug", "keywordInIntro", "keywordInHeading"] as const) {
            expect(check(fail, id)?.status).toBe("warn");
        }
    });

    it("finds the keyword in the SEO title too", () => {
        const list = seoChecks(input(doc(p("x")), { title: "مقاله", seoTitle: "خرید گوشی ارزان", focusKeyword: "خرید گوشی" }));
        expect(check(list, "keywordInTitle")?.status).toBe("pass");
    });

    it(`warns under ${MIN_WORDS} words and passes at it`, () => {
        expect(check(seoChecks(input(doc(p(words(MIN_WORDS - 1))))), "length")).toEqual({
            id: "length",
            status: "warn",
            count: MIN_WORDS - 1,
        });
        expect(check(seoChecks(input(doc(p(words(MIN_WORDS))))), "length")?.status).toBe("pass");
    });

    it.each([
        ["", "warn", "missing"],
        ["ب".repeat(69), "warn", "short"],
        ["ب".repeat(70), "pass", undefined],
        ["ب".repeat(160), "pass", undefined],
        ["ب".repeat(161), "warn", "long"],
    ])("meta description of %j chars → %s", (description, status, reason) => {
        const result = check(seoChecks(input(doc(p("x")), { seoDescription: description })), "metaDescription");
        expect(result?.status).toBe(status);
        expect(result?.reason).toBe(reason);
    });

    it("counts images and gallery pictures without alt text", () => {
        const gallery = {
            type: "gallery",
            attrs: {
                items: [
                    { media_id: 1, alt: "" },
                    { media_id: 2, alt: "ب" },
                ],
            },
        };
        expect(check(seoChecks(input(doc(image(""), image("کفش"), gallery))), "imageAlt")).toEqual({
            id: "imageAlt",
            status: "warn",
            count: 2,
        });
        expect(check(seoChecks(input(doc(image("کفش")))), "imageAlt")?.status).toBe("pass");
    });

    it("wants an internal link: an external address does not count, a shop link or a button to one does", () => {
        expect(check(seoChecks(input(doc(para(text("بیرون", [external]))))), "internalLink")?.status).toBe("warn");
        expect(check(seoChecks(input(doc(para(text("صفحه", [internal]))))), "internalLink")?.status).toBe("pass");
        const button = { type: "button", attrs: { label: "خرید", link: { kind: "category", id: 2 } } };
        expect(check(seoChecks(input(doc(button))), "internalLink")?.status).toBe("pass");
    });

    it("notes (info) when no product is shown; a product block or product link passes", () => {
        expect(check(seoChecks(input(doc(p("x")))), "productRef")?.status).toBe("info");
        expect(check(seoChecks(input(doc({ type: "productCard", attrs: { product_id: 4 } }))), "productRef")?.status).toBe(
            "pass",
        );
        const productLink = { type: "link", attrs: { link: { kind: "product", id: 4 } } };
        expect(check(seoChecks(input(doc(para(text("گوشی", [productLink]))))), "productRef")?.status).toBe("pass");
    });

    it("tells a missing H2 apart from a skipped level", () => {
        const list = seoChecks(input(doc(heading(3), heading(2), heading(4), heading(2), heading(3))));
        expect(check(list, "headingH2First")).toEqual({ id: "headingH2First", status: "warn", count: 1 });
        expect(check(list, "headingSkipped")).toEqual({ id: "headingSkipped", status: "warn", count: 1 });
        const clean = seoChecks(input(doc(heading(2), heading(3), heading(4), heading(2))));
        expect(check(clean, "headingH2First")?.status).toBe("pass");
        expect(check(clean, "headingSkipped")?.status).toBe("pass");
    });

    it("flags long paragraphs and long sentences", () => {
        const longParagraph = p(`${words(LONG_SENTENCE_WORDS)}. ${words(LONG_PARAGRAPH_WORDS - LONG_SENTENCE_WORDS + 1)}`);
        const list = seoChecks(input(doc(longParagraph, p("کوتاه است."))));
        expect(check(list, "longParagraphs")).toEqual({ id: "longParagraphs", status: "warn", count: 1 });
        expect(check(list, "longSentences")).toEqual({ id: "longSentences", status: "warn", count: 1 });
        const short = seoChecks(input(doc(p(`${words(LONG_SENTENCE_WORDS)}.`))));
        expect(check(short, "longSentences")?.status).toBe("pass");
    });

    it("counts typography fixes, never inside code or a link's text", () => {
        expect(check(seoChecks(input(doc(p("كتاب هاي خوب")))), "typography")?.status).toBe("warn");
        expect(check(seoChecks(input(doc(p("کتاب‌های خوب")))), "typography")?.status).toBe("pass");
        const code = { type: "codeBlock", content: [text("كتاب هاي")] };
        const link = para(text("كتاب هاي", [internal]));
        expect(check(seoChecks(input(doc(code, link))), "typography")?.status).toBe("pass");
    });

    it("lists the checks in a fixed order", () => {
        expect(seoChecks(input(doc(p("x")), { focusKeyword: "x" })).map((entry) => entry.id)).toEqual([
            "keywordInTitle",
            "keywordInSlug",
            "keywordInIntro",
            "keywordInHeading",
            "length",
            "metaDescription",
            "imageAlt",
            "internalLink",
            "productRef",
            "headingH2First",
            "headingSkipped",
            "longParagraphs",
            "longSentences",
            "typography",
        ]);
    });
});

describe("seoScore", () => {
    it("counts passes among the checks that can pass (info never counts)", () => {
        expect(
            seoScore([
                { id: "length", status: "pass" },
                { id: "imageAlt", status: "warn" },
                { id: "productRef", status: "info" },
            ]),
        ).toEqual({ passed: 1, total: 2 });
    });
});
