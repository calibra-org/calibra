import { describe, expect, it } from "vitest";

import {
    blockDirection,
    inlineDirection,
    lightMarkdownLinks,
    lightMarkdownToText,
    parseInline,
    parseLightMarkdown,
    safeHref,
    textDirection,
} from "./light-markdown";

describe("parseLightMarkdown: blocks", () => {
    it("returns nothing for blank input", () => {
        expect(parseLightMarkdown("")).toEqual([]);
        expect(parseLightMarkdown("  \n\n \t\n")).toEqual([]);
    });

    it("splits paragraphs on blank lines and keeps single newlines as breaks", () => {
        expect(parseLightMarkdown("سلام\nخط دوم\n\nبند بعدی")).toEqual([
            { type: "paragraph", children: [{ type: "text", text: "سلام" }, { type: "break" }, { type: "text", text: "خط دوم" }] },
            { type: "paragraph", children: [{ type: "text", text: "بند بعدی" }] },
        ]);
    });

    it("reads bullet lists with -, * and •", () => {
        for (const marker of ["-", "*", "•"]) {
            expect(parseLightMarkdown(`${marker} یک\n${marker} دو`)).toEqual([
                {
                    type: "list",
                    ordered: false,
                    start: 1,
                    items: [{ children: [{ type: "text", text: "یک" }] }, { children: [{ type: "text", text: "دو" }] }],
                },
            ]);
        }
    });

    it("reads numbered lists, Persian digits and the start number included", () => {
        expect(parseLightMarkdown("۳. سوم\n۴) چهارم")).toEqual([
            {
                type: "list",
                ordered: true,
                start: 3,
                items: [{ children: [{ type: "text", text: "سوم" }] }, { children: [{ type: "text", text: "چهارم" }] }],
            },
        ]);
    });

    it("starts a new list when the kind changes and ends a list at a plain line", () => {
        const blocks = parseLightMarkdown("- a\n1. b\nplain");
        expect(blocks.map((b) => b.type)).toEqual(["list", "list", "paragraph"]);
    });

    it("keeps an indented line inside the current list item", () => {
        expect(parseLightMarkdown("- first\n  more")).toEqual([
            {
                type: "list",
                ordered: false,
                start: 1,
                items: [{ children: [{ type: "text", text: "first" }, { type: "break" }, { type: "text", text: "more" }] }],
            },
        ]);
    });

    it("nests a marker indented two or more spaces past its parent's, three levels at most", () => {
        const text = (value: string) => [{ type: "text", text: value }];
        expect(parseLightMarkdown("- a\n  - b\n    1. c\n      - d\n  - e\n- f")).toEqual([
            {
                type: "list",
                ordered: false,
                start: 1,
                items: [
                    {
                        children: text("a"),
                        list: {
                            ordered: false,
                            start: 1,
                            items: [
                                {
                                    children: text("b"),
                                    list: { ordered: true, start: 1, items: [{ children: text("c") }, { children: text("d") }] },
                                },
                                { children: text("e") },
                            ],
                        },
                    },
                    { children: text("f") },
                ],
            },
        ]);
        expect(lightMarkdownToText("1. a\n    - b\n2. c")).toBe("1. a\n  - b\n2. c");
        expect(lightMarkdownLinks("- x\n  - https://n.example")).toEqual(["https://n.example/"]);
    });

    it("keeps a deeply indented marker with no list open as a paragraph line", () => {
        expect(parseLightMarkdown("    - not a list")).toEqual([
            { type: "paragraph", children: [{ type: "text", text: "- not a list" }] },
        ]);
    });

    it("reads a leading LRM / RLM as the block's chosen direction", () => {
        expect(parseLightMarkdown("\u200eسلام\n\n> \u200fhello\n\n- \u200eیک")).toEqual([
            { type: "paragraph", dir: "ltr", children: [{ type: "text", text: "سلام" }] },
            { type: "quote", dir: "rtl", children: [{ type: "text", text: "hello" }] },
            { type: "list", ordered: false, start: 1, items: [{ dir: "ltr", children: [{ type: "text", text: "یک" }] }] },
        ]);
        expect(lightMarkdownToText("\u200fhello")).toBe("hello");
    });

    it("reads fenced code literally, with its language", () => {
        expect(parseLightMarkdown('```json\n{ "a": **1** }\nhttps://x.ir\n```')).toEqual([
            { type: "code_block", lang: "json", text: '{ "a": **1** }\nhttps://x.ir' },
        ]);
    });

    it("reads consecutive > lines as one quote, nested markers flattened", () => {
        expect(parseLightMarkdown("قبل\n> **خطا:** پرداخت ناموفق\n>> جزئیات\n\nبعد")).toEqual([
            { type: "paragraph", children: [{ type: "text", text: "قبل" }] },
            {
                type: "quote",
                children: [
                    { type: "strong", children: [{ type: "text", text: "خطا:" }] },
                    { type: "text", text: " پرداخت ناموفق" },
                    { type: "break" },
                    { type: "text", text: "جزئیات" },
                ],
            },
            { type: "paragraph", children: [{ type: "text", text: "بعد" }] },
        ]);
        expect(parseLightMarkdown(">\n>  \n")).toEqual([]);
        expect(parseLightMarkdown("a -> b")).toEqual([{ type: "paragraph", children: [{ type: "text", text: "a -> b" }] }]);
        expect(lightMarkdownToText("> نقل\n> قول")).toBe("نقل\nقول");
        expect(lightMarkdownLinks("> https://a.example/x")).toEqual(["https://a.example/x"]);
    });

    it("treats an unclosed fence as text", () => {
        expect(parseLightMarkdown("```\ncode")).toEqual([
            { type: "paragraph", children: [{ type: "text", text: "```" }, { type: "break" }, { type: "text", text: "code" }] },
        ]);
    });

    it("never recognises HTML", () => {
        expect(parseLightMarkdown("<b>x</b><script>alert(1)</script>")).toEqual([
            { type: "paragraph", children: [{ type: "text", text: "<b>x</b><script>alert(1)</script>" }] },
        ]);
    });

    it("drops control characters and normalises CRLF", () => {
        expect(parseLightMarkdown("a\u0000b\r\nc")).toEqual([
            { type: "paragraph", children: [{ type: "text", text: "ab" }, { type: "break" }, { type: "text", text: "c" }] },
        ]);
    });
});

describe("parseInline", () => {
    it("reads bold", () => {
        expect(parseInline("این **مهم** است")).toEqual([
            { type: "text", text: "این " },
            { type: "strong", children: [{ type: "text", text: "مهم" }] },
            { type: "text", text: " است" },
        ]);
    });

    it("leaves unbalanced or empty bold markers as text", () => {
        expect(parseInline("a ** b")).toEqual([{ type: "text", text: "a ** b" }]);
        expect(parseInline("****")).toEqual([{ type: "text", text: "****" }]);
        expect(parseInline("** spaced **")).toEqual([{ type: "text", text: "** spaced **" }]);
    });

    it("reads code spans literally", () => {
        expect(parseInline("run `**not bold** https://a.ir` now")).toEqual([
            { type: "text", text: "run " },
            { type: "code", text: "**not bold** https://a.ir" },
            { type: "text", text: " now" },
        ]);
    });

    it("autolinks http(s) URLs and trims sentence punctuation", () => {
        expect(parseInline("ببینید https://raayti.com/help.")).toEqual([
            { type: "text", text: "ببینید " },
            { type: "link", href: "https://raayti.com/help", text: "https://raayti.com/help" },
            { type: "text", text: "." },
        ]);
        expect(parseInline("(see https://a.ir/x_(y))")).toEqual([
            { type: "text", text: "(see " },
            { type: "link", href: "https://a.ir/x_(y)", text: "https://a.ir/x_(y)" },
            { type: "text", text: ")" },
        ]);
    });

    it("links inside bold", () => {
        expect(parseInline("**https://a.ir**")).toEqual([
            { type: "strong", children: [{ type: "link", href: "https://a.ir/", text: "https://a.ir" }] },
        ]);
    });

    it("never links other schemes or a URL glued to a word", () => {
        expect(parseInline("javascript:alert(1) data:text/html,x ftp://a.ir xhttps://a.ir")).toEqual([
            { type: "text", text: "javascript:alert(1) data:text/html,x ftp://a.ir xhttps://a.ir" },
        ]);
        expect(parseInline("https://")).toEqual([{ type: "text", text: "https://" }]);
    });
});

describe("direction", () => {
    it("takes the first strong letter, skipping code and links", () => {
        expect(textDirection("123 سلام abc")).toBe("rtl");
        expect(textDirection("— Hello دنیا")).toBe("ltr");
        expect(textDirection("123 !?")).toBeNull();
        expect(inlineDirection(parseInline("`npm run` https://a.ir را اجرا کنید"))).toBe("rtl");
        expect(inlineDirection(parseInline("**Error:** پرداخت"))).toBe("ltr");
        expect(blockDirection({ dir: "rtl", children: parseInline("hello") })).toBe("rtl");
    });
});

describe("safeHref", () => {
    it("accepts http(s) only and canonicalises", () => {
        expect(safeHref("https://a.ir/پ")).toBe("https://a.ir/%D9%BE");
        expect(safeHref("HTTP://A.IR")).toBe("http://a.ir/");
        expect(safeHref("javascript:alert(1)")).toBeNull();
        expect(safeHref("not a url")).toBeNull();
    });
});

describe("lightMarkdownToText / lightMarkdownLinks", () => {
    it("strips markers and keeps list structure", () => {
        expect(lightMarkdownToText("**سلام** `x`\n\n- a\n- b\n\n```\ncode\n```")).toBe("سلام x\n\n- a\n- b\n\ncode");
        expect(lightMarkdownToText("2. two\n3. three")).toBe("2. two\n3. three");
    });

    it("lists every link in order", () => {
        expect(lightMarkdownLinks("https://a.ir and **https://b.ir**\n- https://c.ir\n```\nhttps://d.ir\n```")).toEqual([
            "https://a.ir/",
            "https://b.ir/",
            "https://c.ir/",
        ]);
    });
});
