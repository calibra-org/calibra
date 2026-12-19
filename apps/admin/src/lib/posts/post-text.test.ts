import type { PostDocument } from "@raayti/composer/post";
import { describe, expect, it } from "vitest";

import { postStats } from "./post-text";

const words = (count: number) => Array.from({ length: count }, (_, index) => `واژه${index}`).join(" ");
const para = (text: string, marks?: unknown[]) => ({
    type: "paragraph",
    content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
});
const link = (value: unknown) => [{ type: "link", attrs: { link: value } }];

describe("postStats", () => {
    it("counts an empty body as nothing", () => {
        expect(postStats({ type: "doc", content: [{ type: "paragraph" }] } as PostDocument, "fa")).toEqual({
            words: 0,
            readingMinutes: 0,
            headings: 0,
            internalLinks: 0,
            externalLinks: 0,
            images: 0,
            imagesWithoutAlt: 0,
            firstImageWithoutAlt: null,
        });
    });

    it("reads words, headings, links and images of a draft", () => {
        const document = {
            type: "doc",
            content: [
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "تیتر" }] },
                para(words(400)),
                para("محصول", link({ v: 1, kind: "product", id: 4 })),
                para("بیرون", link({ v: 1, kind: "url", href: "https://example.com" })),
                { type: "image", attrs: { media_id: 1, alt: "کفش" } },
                {
                    type: "gallery",
                    attrs: {
                        items: [
                            { media_id: 2, alt: "" },
                            { media_id: 3, alt: "x" },
                        ],
                    },
                },
                { type: "image", attrs: { media_id: 4, alt: " " } },
            ],
        } as unknown as PostDocument;
        const stats = postStats(document, "fa");
        expect(stats.words).toBeGreaterThan(400);
        expect(stats.readingMinutes).toBeGreaterThanOrEqual(1);
        expect(stats.headings).toBe(1);
        expect(stats.internalLinks).toBe(1);
        expect(stats.externalLinks).toBe(1);
        expect(stats.images).toBe(4);
        expect(stats.imagesWithoutAlt).toBe(2);
        expect(stats.firstImageWithoutAlt).toBe(5);
    });
});
