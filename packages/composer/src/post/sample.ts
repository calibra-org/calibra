import type { PostDocument } from "./model";

/**
 * A valid document holding one of every node and mark (already normalized): the shared fixture of
 * the validator, storefront renderer and API tests. Ids are placeholders the caller's shop may not
 * hold; pass real ones through `ids` when the tenant checks run.
 */
export function samplePostDocument(
    ids: { media?: [number, number, number]; products?: [number, number, number]; collection?: number } = {},
): PostDocument {
    const [image, galleryA, galleryB] = ids.media ?? [11, 12, 13];
    const [card, gridA, gridB] = ids.products ?? [21, 22, 23];
    const collection = ids.collection ?? 31;
    return {
        type: "doc",
        content: [
            { type: "tocMarker", attrs: { title: "در این نوشته" } },
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "چرا این گوشی؟" }] },
            {
                type: "paragraph",
                content: [
                    { type: "text", text: "این گوشی‌ها " },
                    { type: "text", text: "خیلی", marks: [{ type: "bold" }, { type: "italic" }] },
                    { type: "text", text: " خوب ", marks: [{ type: "underline" }] },
                    { type: "text", text: "است", marks: [{ type: "strike" }] },
                    { type: "hardBreak" },
                    { type: "text", text: "npm i", marks: [{ type: "code" }] },
                    { type: "text", text: " و " },
                    {
                        type: "text",
                        text: "پیوند",
                        marks: [{ type: "link", attrs: { link: { v: 1, kind: "product", id: card } } }],
                    },
                ],
            },
            { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "Centered" }] },
            { type: "heading", attrs: { level: 3, textAlign: "end" }, content: [{ type: "text", text: "Specs" }] },
            { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "Small" }] },
            {
                type: "bulletList",
                content: [
                    {
                        type: "listItem",
                        content: [
                            { type: "paragraph", content: [{ type: "text", text: "one" }] },
                            {
                                type: "bulletList",
                                content: [
                                    {
                                        type: "listItem",
                                        content: [{ type: "paragraph", content: [{ type: "text", text: "nested" }] }],
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
            {
                type: "orderedList",
                attrs: { start: 3 },
                content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "three" }] }] }],
            },
            {
                type: "blockquote",
                attrs: { cite: "Someone" },
                content: [{ type: "paragraph", content: [{ type: "text", text: "A quote" }] }],
            },
            { type: "horizontalRule" },
            { type: "codeBlock", attrs: { language: "html" }, content: [{ type: "text", text: "<div>\n  hi\n</div>" }] },
            {
                type: "table",
                content: [
                    {
                        type: "tableRow",
                        content: [
                            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
                            { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] },
                        ],
                    },
                    {
                        type: "tableRow",
                        content: [
                            {
                                type: "tableCell",
                                attrs: { colspan: 2 },
                                content: [{ type: "paragraph", content: [{ type: "text", text: "wide" }] }],
                            },
                        ],
                    },
                ],
            },
            { type: "image", attrs: { media_id: image, alt: "گوشی", caption: "عکس", size: "medium", align: "center" } },
            {
                type: "callout",
                attrs: { tone: "tip", title: "نکته" },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Charge it" }] }],
            },
            { type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ", caption: "Video", start: 30 } },
            { type: "embed", attrs: { provider: "aparat", id: "AbC12" } },
            {
                type: "gallery",
                attrs: {
                    items: [
                        { media_id: galleryA, alt: "a", caption: "first" },
                        { media_id: galleryB, alt: "b" },
                    ],
                    layout: "grid",
                    columns: 2,
                },
            },
            { type: "productCard", attrs: { product_id: card, layout: "horizontal", note: "پیشنهاد ما" } },
            { type: "productGrid", attrs: { source: "manual", product_ids: [gridA, gridB], columns: 2, title: "بیشتر" } },
            { type: "productGrid", attrs: { source: "collection", collection_id: collection, limit: 4, columns: 4 } },
            {
                type: "button",
                attrs: {
                    label: "خرید",
                    link: { v: 1, kind: "url", href: "https://example.com/" },
                    variant: "primary",
                    align: "center",
                },
            },
        ],
    };
}
