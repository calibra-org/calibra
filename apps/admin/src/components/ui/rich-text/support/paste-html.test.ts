import { describe, expect, it } from "vitest";

import { serializeLightDoc } from "#/lib/support/light-doc";

import { htmlHasStructure, htmlToLightDoc, isCodeEditorClipboard } from "./paste-html";

const stored = (html: string) => serializeLightDoc(htmlToLightDoc(html));

/** A selection copied from a rendered ChatGPT answer (trimmed from a real clipboard). */
const CHATGPT_HTML = [
    '<meta charset="utf-8"><div class="markdown prose w-full break-words dark:prose-invert">',
    '<h3 data-start="0" data-end="20">مشکل پرداخت</h3>',
    '<p data-start="22">برای بررسی <strong>این مراحل</strong> را انجام دهید:</p>',
    "<ol><li><p><strong>تنظیمات درگاه</strong> را باز کنید.</p><ul><li><p>کلید <code>merchant_id</code> را چک کنید.</p></li><li><p>حالت <em>آزمایشی</em> خاموش باشد.</p></li></ul></li>",
    "<li><p>خطای زیر را ببینید:</p></li></ol>",
    '<pre class="overflow-visible!"><div class="contain-inline-size rounded-2xl"><div class="flex items-center text-token-text-secondary px-4 py-2 text-xs">json</div>',
    '<div class="sticky top-9"><div class="absolute end-0"><button class="flex gap-1 items-center"><svg></svg>Copy code</button></div></div>',
    '<div class="overflow-y-auto p-4" dir="ltr"><code class="whitespace-pre! language-json">{ "code": -9 }\n</code></div></div></pre>',
    '<ol start="3"><li><p>به <a href="https://docs.zarinpal.com/" target="_new">راهنمای زرین‌پال</a> سر بزنید.</p></li></ol>',
    "<hr>",
    "<table><thead><tr><th>کد</th><th>معنی</th></tr></thead><tbody><tr><td>-9</td><td>خطای اعتبارسنجی</td></tr></tbody></table>",
    "<blockquote><p><strong>نکته:</strong> کش را پاک کنید.</p></blockquote>",
    "</div>",
].join("");

describe("htmlToLightDoc", () => {
    it("turns a rendered ChatGPT answer into light markdown", () => {
        expect(stored(CHATGPT_HTML)).toBe(
            [
                "**مشکل پرداخت**",
                "",
                "برای بررسی **این مراحل** را انجام دهید:",
                "",
                "1. **تنظیمات درگاه** را باز کنید.",
                "    • کلید `merchant_id` را چک کنید.",
                "    • حالت آزمایشی خاموش باشد.",
                "2. خطای زیر را ببینید:",
                "",
                '```json\n{ "code": -9 }\n```',
                "",
                "3. به راهنمای زرین‌پال (https://docs.zarinpal.com/) سر بزنید.",
                "",
                "- **کد:** -9 · **معنی:** خطای اعتبارسنجی",
                "",
                "> **نکته:** کش را پاک کنید.",
            ].join("\n"),
        );
    });

    it("reads Google Docs' styled spans and keeps Persian ZWNJ", () => {
        const html =
            '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="rtl"><span style="font-weight:700">سفارش‌ها</span><span> ثبت نمی‌شوند</span></p><br><ul><li dir="rtl"><p dir="rtl"><span>یک</span></p></li></ul></b>';
        expect(stored(html)).toBe("**سفارش‌ها** ثبت نمی‌شوند\n\n- یک");
    });

    it("keeps line breaks and drops images and unsafe links", () => {
        const html = '<p>خط اول<br>خط دوم <img src="data:image/png;base64,AAA"><a href="javascript:alert(1)">بد</a></p>';
        expect(stored(html)).toBe("خط اول\nخط دوم بد");
    });

    it("reads loose inline content and a bare URL", () => {
        expect(stored("<span>ببینید https://a.example/x</span>")).toBe("ببینید https://a.example/x");
    });
});

describe("clipboard detection", () => {
    it("knows a code editor's paste", () => {
        expect(isCodeEditorClipboard(["text/plain", "vscode-editor-data"], "")).toBe(true);
        expect(
            isCodeEditorClipboard(
                ["text/plain", "text/html"],
                '<meta charset="utf-8"><div style="color: #d4d4d4;font-family: Consolas, \'Courier New\', monospace;white-space: pre;"><div><span>const</span> a = 1;</div></div>',
            ),
        ).toBe(true);
        expect(isCodeEditorClipboard(["text/plain", "text/html"], CHATGPT_HTML)).toBe(false);
    });

    it("tells structural HTML from a plain wrapper", () => {
        expect(htmlHasStructure(CHATGPT_HTML)).toBe(true);
        expect(htmlHasStructure("<div><span># Title</span></div><div><span>- item</span></div>")).toBe(false);
    });
});
