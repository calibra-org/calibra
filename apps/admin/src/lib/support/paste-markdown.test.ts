import { describe, expect, it } from "vitest";

import { serializeLightDoc } from "./light-doc";
import { classifyPlainText, codeToLightDoc, inlineMarkdownRuns, markdownToLightDoc, plainTextToLightDoc } from "./paste-markdown";

/** What a paste stores, as light markdown. */
const stored = (markdown: string) => serializeLightDoc(markdownToLightDoc(markdown));

/** A ChatGPT "copy" of a Persian answer: heading, bold, nested list, code, table, rule. */
const CHATGPT = `### مشکل پرداخت با زرین‌پال

برای بررسی، این مراحل را انجام دهید:

1. **تنظیمات درگاه** را باز کنید.
   - کلید \`merchant_id\` را چک کنید.
   - حالت *آزمایشی* خاموش باشد.
2. خطای زیر را ببینید:

\`\`\`json
{ "code": -9, "message": "invalid" }
\`\`\`

3. اگر حل نشد، به [راهنمای زرین‌پال](https://docs.zarinpal.com/paymentGateway/) سر بزنید.

---

| کد | معنی |
|---|---|
| -9 | خطای اعتبارسنجی |
| -10 | IP نامعتبر |

> **نکته:** پس از تغییر، کش را پاک کنید.`;

/** A Claude answer in English with a loose bullet list and a setext heading. */
const CLAUDE = `Summary
=======

Here's what I found:

- The webhook returns **500** on \`POST /api/orders\`

- Logs show ***timeout*** after 30s
* Retry with ~~curl~~ \`httpie\`

See <https://status.example.com> for updates.`;

describe("classifyPlainText", () => {
    it("reads AI answers as Markdown", () => {
        expect(classifyPlainText(CHATGPT)).toBe("markdown");
        expect(classifyPlainText(CLAUDE)).toBe("markdown");
        expect(classifyPlainText("- یک\n- دو")).toBe("markdown");
        expect(classifyPlainText("این **مهم** است")).toBe("markdown");
        expect(classifyPlainText("[docs](https://a.example)")).toBe("markdown");
    });

    it("reads code from an editor or a terminal as code", () => {
        expect(classifyPlainText("function pay(order) {\n  const total = order.sum;\n  return gateway.charge(total);\n}")).toBe(
            "code",
        );
        expect(
            classifyPlainText(
                "TypeError: Cannot read properties of undefined\n    at pay (checkout.js:12:5)\n    at submit (form.js:40:3)\n    at HTMLButtonElement.<anonymous> (app.js:1:1)",
            ),
        ).toBe("code");
        expect(classifyPlainText('{\n  "id": 12,\n  "status": "failed",\n}')).toBe("code");
    });

    it("leaves prose and text that merely holds a star alone", () => {
        expect(classifyPlainText("سلام، از دیروز پرداخت کار نمی‌کند.\nلطفاً بررسی کنید.")).toBe("plain");
        expect(classifyPlainText("قیمت 2 * 3 = 6 است")).toBe("plain");
        expect(classifyPlainText("x = a*b + c*d")).toBe("plain");
        expect(classifyPlainText("def f(**kwargs): pass")).toBe("plain");
        expect(classifyPlainText("")).toBe("plain");
    });
});

describe("markdownToLightDoc", () => {
    it("turns a ChatGPT answer into light markdown without losing words", () => {
        expect(stored(CHATGPT)).toBe(
            [
                "**مشکل پرداخت با زرین‌پال**",
                "",
                "برای بررسی، این مراحل را انجام دهید:",
                "",
                "1. **تنظیمات درگاه** را باز کنید.",
                "    - کلید `merchant_id` را چک کنید.",
                "    - حالت آزمایشی خاموش باشد.",
                "2. خطای زیر را ببینید:",
                "",
                '```json\n{ "code": -9, "message": "invalid" }\n```',
                "",
                "3. اگر حل نشد، به راهنمای زرین‌پال (https://docs.zarinpal.com/paymentGateway/) سر بزنید.",
                "",
                "- **کد:** -9 · **معنی:** خطای اعتبارسنجی",
                "- **کد:** -10 · **معنی:** IP نامعتبر",
                "",
                "> **نکته:** پس از تغییر، کش را پاک کنید.",
            ].join("\n"),
        );
    });

    it("reads a Claude answer: setext heading, loose list, bold italic, strike, autolink", () => {
        expect(stored(CLAUDE)).toBe(
            [
                "**Summary**",
                "",
                "Here's what I found:",
                "",
                "- The webhook returns **500** on `POST /api/orders`",
                "- Logs show **timeout** after 30s",
                "- Retry with curl `httpie`",
                "",
                "See https://status.example.com for updates.",
            ].join("\n"),
        );
    });

    it("keeps an interrupted numbered list's numbers", () => {
        expect(stored("1. a\n2. b\n\n```\nx\n```\n\n3. c")).toBe("1. a\n2. b\n\n```\nx\n```\n\n3. c");
    });

    it("keeps an indented fence's code without its indent, and an unclosed fence to the end", () => {
        expect(stored("1. Run:\n   ```bash\n   npm i\n     --save\n   ```")).toBe("1. Run:\n\n```bash\nnpm i\n  --save\n```");
        expect(stored("```\nopen")).toBe("```\nopen\n```");
    });

    it("flattens nested quotes and keeps list markers inside a quote as text", () => {
        expect(stored("> # عنوان\n> - یک\n>> دو")).toBe("> **عنوان**\n> • یک\n> دو");
    });

    it("keeps escaped characters and snake_case literal", () => {
        expect(stored("a \\*not italic\\* and my_var_name and 2*3*4")).toBe("a *not italic* and my_var_name and 2*3*4");
    });

    it("drops horizontal rules and empty headings", () => {
        expect(stored("a\n\n***\n\n#\n\nb")).toBe("a\n\nb");
    });

    it("reads Persian-digit numbered lists and • bullets", () => {
        expect(stored("۱. اول\n۲. دوم\n\n• الف\n• ب")).toBe("1. اول\n2. دوم\n\n- الف\n- ب");
    });

    it("writes an image as its alt text and URL", () => {
        expect(stored("![نمای خطا](https://cdn.example/err.png)")).toBe("نمای خطا https://cdn.example/err.png");
    });

    it("drops unsafe link targets and keeps the words", () => {
        expect(stored("[click](javascript:alert(1))")).toBe("click");
    });
});

describe("inlineMarkdownRuns", () => {
    it("never reads stars inside code as bold", () => {
        expect(inlineMarkdownRuns("`**x**` and **y**")).toEqual([
            { text: "**x**", code: true },
            { text: " and " },
            { text: "y", bold: true },
        ]);
    });

    it("bolds a link inside bold", () => {
        expect(inlineMarkdownRuns("**see [docs](https://a.example/)**")).toEqual([
            { text: "see ", bold: true },
            { text: "docs", href: "https://a.example/", bold: true },
        ]);
    });
});

describe("plainTextToLightDoc / codeToLightDoc", () => {
    it("pastes prose as it is, URLs linked", () => {
        expect(serializeLightDoc(plainTextToLightDoc("سلام\nhttps://a.example/x\n\n\nبند دوم"))).toBe(
            "سلام\nhttps://a.example/x\n\nبند دوم",
        );
    });

    it("pastes code as one block, indentation kept", () => {
        expect(serializeLightDoc(codeToLightDoc("\nif (a) {\n\treturn 1;\n}\n"))).toBe("```\nif (a) {\n    return 1;\n}\n```");
    });
});
