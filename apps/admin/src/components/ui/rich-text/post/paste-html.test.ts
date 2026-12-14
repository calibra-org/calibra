import { POST_LIST_MAX_DEPTH } from "@raayti/composer/post";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { cleanPostPastedHtml } from "./paste-html";

function fixture(name: string): string {
    return readFileSync(join(__dirname, "__fixtures__", `${name}.html`), "utf8").trim();
}

describe("cleanPostPastedHtml", () => {
    it("cleans a Google Docs paste: marks from styles, h1 → h2, h5 → h4, the image lifted out with its alt", () => {
        expect(cleanPostPastedHtml(fixture("google-docs"))).toBe(
            [
                "<h2>راهنمای خريد گوشي</h2>",
                "<p><strong>نکته مهم:</strong><em> باتری 5000 ميلي‌آمپر</em> را ببینید.</p>",
                '<img src="https://lh7-rt.googleusercontent.com/docsz/AD_4nXabc123" alt="گوشی روی میز">',
                "<ul><li><p>صفحه نمایش</p></li>",
                '<li><p><a href="https://example.com/review">نقد و بررسی</a></p></li></ul>',
                "<h4>جمع‌بندی</h4>",
            ].join(""),
        );
    });

    it("cleans a Word paste: conditional comments, mso lists, spacers and table styles go; a local file image is dropped", () => {
        expect(cleanPostPastedHtml(fixture("word"))).toBe(
            [
                "<h2>معرفی محصول</h2>",
                "<p><strong>قيمت</strong> این محصول ۲۵۰ هزار تومان است.</p>",
                "<ul><li>کیفیت بالا</li><li>ارسال سریع</li></ul>",
                "<table><tbody><tr><td><p>رنگ</p></td><td><p>مشکی</p></td></tr></tbody></table>",
            ].join(""),
        );
    });

    it("cleans a web page paste: scripts and ads go, data: images drop, deep lists flatten, quote headings become bold text", () => {
        expect(cleanPostPastedHtml(fixture("web-page"))).toBe(
            [
                "<h2>چرا این گوشی؟</h2>",
                '<p>در این <a href="https://shop.example/blog/x">نوشته</a> و <a href="mailto:hi@example.com">ایمیل</a> و اسکریپت می‌خوانید.</p>',
                '<figure><img src="https://cdn.example.com/uploads/phone.jpg" alt="نمای پشت گوشی"><figcaption>نمای پشت</figcaption></figure>',
                "<ul><li>یک<ul><li>دو<ul><li>سه<ul><li>چهار</li><li>پنج</li><li>شش</li></ul></li></ul></li></ul></li></ul>",
                "<blockquote><p><strong>نقل مهم</strong></p><p>متن نقل</p></blockquote>",
                "<pre><code>const a = 1;</code></pre>",
                "<h4>پایان</h4>",
            ].join(""),
        );
    });

    it("keeps several images of one paragraph in order after it, and the paragraph's text", () => {
        expect(
            cleanPostPastedHtml('<p>الف<img src="https://a.test/1.jpg">ب<img src="http://a.test/2.png" alt="دو"></p><p>ج</p>'),
        ).toBe('<p>الفب</p><img src="https://a.test/1.jpg"><img src="http://a.test/2.png" alt="دو"><p>ج</p>');
    });

    it("keeps a table cell whose only content was an image, so the row keeps its columns", () => {
        expect(
            cleanPostPastedHtml('<table><tr><td><p><img src="https://a.test/1.jpg"></p></td><td><p>متن</p></td></tr></table>'),
        ).toBe('<table><tbody><tr><td></td><td><p>متن</p></td></tr></tbody></table><img src="https://a.test/1.jpg">');
    });

    it("drops images that are not http(s)", () => {
        expect(cleanPostPastedHtml('<p>x</p><img src="blob:https://a.test/1"><img src="/relative.jpg"><img>')).toBe("<p>x</p>");
    });

    it("passes the editor's own copy through untouched", () => {
        const own = '<figure data-media-id="4" data-pm-slice="0 0 []"><img src="https://cdn.test/a.webp"></figure>';
        expect(cleanPostPastedHtml(own)).toBe(own);
    });

    it("flattens to the post's list depth", () => {
        const depth = POST_LIST_MAX_DEPTH + 2;
        const html = "<ul><li>x".repeat(depth) + "</li></ul>".repeat(depth);
        const body = new DOMParser().parseFromString(cleanPostPastedHtml(html), "text/html").body;
        const deepest = Math.max(
            ...[...body.querySelectorAll("li")].map((li) =>
                li.querySelectorAll(":scope ul, :scope ol").length === 0 ? ancestorsOf(li) : 0,
            ),
        );
        expect(deepest).toBe(POST_LIST_MAX_DEPTH);
    });
});

/** How many lists hold `node`. */
function ancestorsOf(node: Element): number {
    let count = 0;
    for (let at = node.parentElement; at !== null; at = at.parentElement)
        if (at.tagName === "UL" || at.tagName === "OL") count += 1;
    return count;
}
