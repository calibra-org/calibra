import { type PostDocument, samplePostDocument } from "@raayti/composer/post";
import { resolveHref } from "@raayti/links";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PostBody, type PostBodyProps, postProductNeeds, type PostProducts, postToc } from "./post-body";

interface Card {
    id: number;
    name: string;
}

const h = createElement;

const REFS = {
    media: {
        "11": { url: "https://media.test/a.webp", width: 800, height: 600, mime: "image/webp" },
        "12": { url: "https://media.test/b.webp", width: 400, height: 400, mime: "image/webp" },
    },
    collections: { "31": { id: 31, slug: "summer", title: "Summer" } },
};
const LINKS = { "product:21": { slug: "phone", label: "Phone", published: true } };
const PRODUCTS: PostProducts<Card> = {
    byId: { 21: { id: 21, name: "Card product" }, 22: { id: 22, name: "Grid A" } },
    byCollection: { 31: [{ id: 40, name: "From collection" }] },
};

function props(doc: PostDocument, overrides: Partial<PostBodyProps<Card>> = {}): PostBodyProps<Card> {
    return {
        doc,
        refs: REFS,
        products: PRODUCTS,
        locale: "fa",
        classes: { anchor: "anchor" },
        anchorPrefix: "p-",
        tableLabel: "جدول",
        eagerImage: true,
        hrefOf: (link) => resolveHref(link, { template: "bazaar", entities: LINKS }),
        renderLink: ({ href, external, children, key }) =>
            h("a", { key, href, rel: external ? "nofollow noopener" : undefined }, children),
        renderImage: ({ image, key }) =>
            h("img", { key, src: image.url, alt: image.alt, "data-priority": String(image.priority) }),
        renderCallout: ({ tone, children, key }) => h("aside", { key, role: "note", "data-tone": tone }, children),
        renderEmbed: ({ provider, caption, key }) => h("button", { key, "data-provider": provider }, caption ?? "play"),
        renderGallery: ({ items, key }) => h("figure", { key, "data-count": items.length }),
        renderProductCard: ({ product, note, key }) => h("article", { key }, product.name, note),
        renderProductGrid: ({ products, collection, key }) =>
            h("section", { key, "data-collection": collection?.slug }, ...products.map((p, i) => h("span", { key: i }, p.name))),
        renderButton: ({ label, href, key }) => h("a", { key, href, "data-button": "" }, label),
        renderToc: ({ entries, key }) =>
            h("nav", { key }, ...entries.map((entry) => h("a", { key: entry.id, href: `#${entry.id}` }, entry.text))),
        ...overrides,
    };
}

const render = (doc: PostDocument, overrides: Partial<PostBodyProps<Card>> = {}) =>
    renderToStaticMarkup(h(() => PostBody(props(doc, overrides))));

const doc = (...content: unknown[]) => ({ type: "doc", content }) as PostDocument;
const paragraph = (text: string, marks?: unknown[]) => ({ type: "paragraph", content: [{ type: "text", text, marks }] });

describe("post body", () => {
    it("renders the sample document with no script and no iframe (video is a facade until clicked)", () => {
        const html = render(samplePostDocument());
        assert.ok(!html.includes("<script"));
        assert.ok(!html.includes("<iframe"));
        assert.ok(html.includes('data-provider="youtube"') || html.includes('data-provider="aparat"'));
    });

    it("anchors H2 and H3 by their position among them, like postHeadings, and lists them in the TOC", () => {
        const sample = samplePostDocument();
        const html = render(sample);
        const toc = postToc(sample, "p-");
        assert.ok(toc.length >= 2);
        for (const entry of toc) {
            assert.ok(html.includes(`id="${entry.id}"`), entry.id);
            assert.ok(html.includes(`href="#${entry.id}"`), entry.id);
        }
        assert.equal(toc[0]!.id, "p-h-0");
        assert.ok(!/<h4[^>]* id=/.test(html), "H4 gets no anchor");
    });

    it("resolves links through the template and drops the anchor when the target is not live", () => {
        const link = { v: 1, kind: "product", id: 21 };
        const live = render(doc(paragraph("buy", [{ type: "link", attrs: { link } }])));
        assert.ok(live.includes('<a href="/product/phone">buy</a>'), live);
        const gone = render(doc(paragraph("buy", [{ type: "link", attrs: { link: { v: 1, kind: "product", id: 99 } } }])));
        assert.ok(!gone.includes("<a"));
        assert.ok(gone.includes("buy"));
    });

    it("marks outside addresses nofollow", () => {
        const url = { v: 1, kind: "url", href: "https://example.com/x" };
        const html = render(doc(paragraph("out", [{ type: "link", attrs: { link: url } }])));
        assert.ok(html.includes('rel="nofollow noopener"'), html);
    });

    it("escapes markup-looking text everywhere", () => {
        const html = render(
            doc(
                paragraph("</p><script>alert(1)</script>"),
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "<img src=x onerror=alert(1)>" }] },
                { type: "codeBlock", content: [{ type: "text", text: "<script>x</script>" }] },
                { type: "blockquote", attrs: { cite: "<b>me</b>" }, content: [paragraph("q")] },
            ),
        );
        assert.ok(!html.includes("<script"));
        assert.ok(!html.includes("<img"));
        assert.ok(!html.includes("<b>"));
        assert.ok(html.includes("&lt;script&gt;"));
    });

    it("frames code left to right with its language label; plain text has none", () => {
        const html = render(
            doc(
                { type: "codeBlock", attrs: { language: "typescript" }, content: [{ type: "text", text: "const a = 1;" }] },
                { type: "codeBlock", attrs: { language: "plaintext" }, content: [{ type: "text", text: "plain" }] },
            ),
            { classes: { codeBlock: "frame", codeLabel: "label", pre: "code" } },
        );
        assert.ok(
            html.includes(
                '<figure dir="ltr" class="frame"><figcaption class="label">TypeScript</figcaption><pre tabindex="0" class="code"><code data-language="typescript">const a = 1;</code></pre></figure>',
            ),
            html,
        );
        assert.ok(
            html.includes('<figure dir="ltr" class="frame"><pre tabindex="0" class="code"><code>plain</code></pre></figure>'),
            html,
        );
    });

    it("ignores unknown and reserved nodes", () => {
        const html = render(doc({ type: "details", content: [paragraph("hidden")] }, { type: "mystery" }, paragraph("shown")));
        assert.ok(!html.includes("hidden"));
        assert.ok(html.includes("shown"));
    });

    it("leaves out blocks whose data is missing: media, products, unlinked buttons", () => {
        const html = render(
            doc(
                { type: "image", attrs: { media_id: 404, alt: "x", size: "full", align: "center" } },
                { type: "productCard", attrs: { product_id: 404, layout: "horizontal" } },
                { type: "productGrid", attrs: { source: "manual", product_ids: [404, 405], columns: 3 } },
                { type: "button", attrs: { label: "Go", variant: "primary", align: "start" } },
                {
                    type: "button",
                    attrs: { label: "", link: { v: 1, kind: "product", id: 21 }, variant: "primary", align: "start" },
                },
                { type: "gallery", attrs: { items: [{ media_id: 404, alt: "" }], layout: "grid", columns: 2 } },
                paragraph("end"),
            ),
        );
        assert.equal(html, "<div><p>end</p></div>");
    });

    it("renders product blocks from the loaded catalog data, collection grids included", () => {
        const html = render(
            doc(
                { type: "productCard", attrs: { product_id: 21, layout: "horizontal", note: "Our pick" } },
                { type: "productGrid", attrs: { source: "manual", product_ids: [22, 404, 22], columns: 3 } },
                { type: "productGrid", attrs: { source: "collection", collection_id: 31, limit: 4, columns: 4 } },
            ),
        );
        assert.ok(html.includes("<article>Card productOur pick</article>"), html);
        assert.equal(html.match(/Grid A/g)?.length, 2);
        assert.ok(html.includes('data-collection="summer"'));
        assert.ok(html.includes("From collection"));
    });

    it("loads the first image near the top eagerly and the rest lazily", () => {
        const image = (id: number) => ({ type: "image", attrs: { media_id: id, alt: "a", size: "full", align: "center" } });
        const html = render(doc(image(11), image(12)));
        assert.ok(html.includes('data-priority="true"'));
        assert.ok(html.includes('data-priority="false"'));
        const late = render(doc(paragraph("a"), paragraph("b"), paragraph("c"), image(11)));
        assert.ok(!late.includes('data-priority="true"'));
    });

    it("loads no body image eagerly under a cover, which keeps the priority", () => {
        const image = (id: number) => ({ type: "image", attrs: { media_id: id, alt: "a", size: "full", align: "center" } });
        const html = render(doc(image(11), image(12)), { eagerImage: false });
        assert.ok(!html.includes('data-priority="true"'));
        assert.equal(html.match(/data-priority="false"/g)?.length, 2);
    });

    it("wraps tables in a labelled, focusable scroll region", () => {
        const sample = samplePostDocument();
        const html = render(sample);
        assert.ok(html.includes('role="region" aria-label="جدول" tabindex="0"'), html);
        assert.ok(html.includes("<th"));
    });

    it("lists what the page must read from the catalog", () => {
        const needs = postProductNeeds(
            doc(
                { type: "productCard", attrs: { product_id: 3, layout: "compact" } },
                { type: "productGrid", attrs: { source: "manual", product_ids: [3, 4], columns: 2 } },
                { type: "productGrid", attrs: { source: "collection", collection_id: 7, limit: 3, columns: 3 } },
                { type: "productGrid", attrs: { source: "collection", collection_id: 7, limit: 6, columns: 3 } },
            ),
        );
        assert.deepEqual(needs, { productIds: [3, 4], collections: [{ id: 7, limit: 6 }] });
    });
});
