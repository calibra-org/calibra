import { Editor } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";

import type { EditorKeyHandlers } from "../core/extensions";

import { buildDescriptionExtensions, descriptionHtml } from "./description";

const editors: Editor[] = [];

const KEYS: { current: EditorKeyHandlers } = {
    current: { link: () => undefined, focusToolbar: () => undefined, escape: () => false },
};

function editor(content: string, dir: "ltr" | "rtl" = "rtl"): Editor {
    const instance = new Editor({ extensions: buildDescriptionExtensions({ placeholder: "توضیحات", dir, keys: KEYS }), content });
    editors.push(instance);
    return instance;
}

afterEach(() => {
    while (editors.length > 0) editors.pop()?.destroy();
});

/** Every node and mark the description offers, plus what it must drop (h1, h5, a code block, a script). */
const SAMPLE = [
    "<h1>عنوان صفحه</h1>",
    '<h2 style="text-align: center">ویژگی‌ها</h2>',
    "<h3>جزئیات</h3>",
    '<h4 style="text-align: right">نکته</h4>',
    "<h5>سطح پنجم</h5>",
    '<p style="text-align: end">متن <strong>پررنگ</strong> <em>کج</em> <u>زیرخط</u> <s>خط‌خورده</s> <code>code</code> و ',
    '<a href="https://example.com/a" target="_self">پیوند</a><br>خط دوم</p>',
    "<ul><li><p>یک</p></li><li><p>دو</p></li></ul>",
    "<ol><li><p>اول</p></li></ol>",
    "<blockquote><p>نقل قول</p></blockquote>",
    "<hr>",
    '<figure data-size="medium" data-align="start"><img src="https://media.test/t/1/a.webp" alt="لامپ" width="1200" height="800"><figcaption>زیرنویس</figcaption></figure>',
    '<table><tbody><tr><th colspan="2"><p>سر</p></th></tr><tr><td><p>الف</p></td><td><p>ب</p></td></tr></tbody></table>',
    "<pre><code>const a = 1;</code></pre>",
    "<script>alert(1)</script>",
].join("");

describe("description preset", () => {
    it("serializes a sample document to the same HTML as before the core split", () => {
        const instance = editor(SAMPLE);
        expect(instance.getHTML()).toMatchInlineSnapshot(
            `"<p>عنوان صفحه</p><h2 style="text-align: center;">ویژگی‌ها</h2><h3>جزئیات</h3><h4>نکته</h4><p>سطح پنجم</p><p style="text-align: end;">متن <strong>پررنگ</strong> <em>کج</em> <u>زیرخط</u> <s>خط‌خورده</s> <code>code</code> و <a target="_self" rel="noopener nofollow" href="https://example.com/a">پیوند</a><br>خط دوم</p><ul><li><p>یک</p></li><li><p>دو</p></li></ul><ol><li><p>اول</p></li></ol><blockquote><p>نقل قول</p></blockquote><hr><figure data-size="medium" data-align="start"><img src="https://media.test/t/1/a.webp" alt="لامپ" width="1200" height="800"><figcaption>زیرنویس</figcaption></figure><table style="min-width: 50px;"><colgroup><col style="min-width: 25px;"><col style="min-width: 25px;"></colgroup><tbody><tr><th colspan="2"><p>سر</p></th></tr><tr><td><p>الف</p></td><td><p>ب</p></td></tr></tbody></table><p><code>const a = 1;</code></p>"`,
        );
        expect(descriptionHtml(instance)).toMatchInlineSnapshot(
            `"<p>عنوان صفحه</p><h2 style="text-align: center">ویژگی‌ها</h2><h3>جزئیات</h3><h4>نکته</h4><p>سطح پنجم</p><p style="text-align: end">متن <strong>پررنگ</strong> <em>کج</em> <u>زیرخط</u> <s>خط‌خورده</s> <code>code</code> و <a rel="noopener nofollow" href="https://example.com/a">پیوند</a><br>خط دوم</p><ul><li><p>یک</p></li><li><p>دو</p></li></ul><ol><li><p>اول</p></li></ol><blockquote><p>نقل قول</p></blockquote><hr><figure data-size="medium" data-align="start"><img src="https://media.test/t/1/a.webp" alt="لامپ" width="1200" height="800"><figcaption>زیرنویس</figcaption></figure><table><tbody><tr><th colspan="2"><p>سر</p></th></tr><tr><td><p>الف</p></td><td><p>ب</p></td></tr></tbody></table><p><code>const a = 1;</code></p>"`,
        );
    });

    it("stores an empty editor as an empty string", () => {
        expect(descriptionHtml(editor(""))).toBe("");
        expect(descriptionHtml(editor("<p></p>"))).toBe("");
    });

    it("offers only H2–H4 and no code block", () => {
        const instance = editor("<p>a</p>");
        const { schema } = instance;
        const heading = instance.extensionManager.extensions.find((extension) => extension.name === "heading");
        expect(heading?.options.levels).toEqual([2, 3, 4]);
        expect(schema.nodes.codeBlock).toBeUndefined();
        expect(Object.keys(schema.nodes).toSorted()).toMatchInlineSnapshot(`
          [
            "blockquote",
            "bulletList",
            "doc",
            "hardBreak",
            "heading",
            "horizontalRule",
            "image",
            "listItem",
            "orderedList",
            "paragraph",
            "table",
            "tableCell",
            "tableHeader",
            "tableRow",
            "text",
          ]
        `);
        expect(Object.keys(schema.marks).toSorted()).toMatchInlineSnapshot(`
          [
            "bold",
            "code",
            "italic",
            "link",
            "strike",
            "underline",
          ]
        `);
    });

    it("maps the right-align shortcut to the logical side of the text direction", () => {
        const rtl = editor("<p>راست</p>", "rtl");
        rtl.commands.setTextSelection(1);
        rtl.commands.keyboardShortcut("Mod-Shift-l");
        expect(descriptionHtml(rtl)).toBe('<p style="text-align: end">راست</p>');

        const ltr = editor("<p>left</p>", "ltr");
        ltr.commands.setTextSelection(1);
        ltr.commands.keyboardShortcut("Mod-Shift-r");
        expect(descriptionHtml(ltr)).toBe('<p style="text-align: end">left</p>');
    });
});
