import { parseLightMarkdown } from "@raayti/shared/light-markdown";
import { describe, expect, it } from "vitest";

import { lightDocFromJson, lightDocFromSource, lightDocToJson, serializeLightDoc, serializeLine } from "./light-doc";

/** Stored text → editor JSON → stored text. */
function roundTrip(source: string): string {
    return serializeLightDoc(lightDocFromJson(lightDocToJson(lightDocFromSource(source))));
}

describe("light-doc round trip", () => {
    it.each([
        "سلام\nخط دوم",
        "**مهم:** درگاه `zarinpal` قطع است",
        "- یک\n- دو\n    ادامهٔ دو",
        "3. سوم\n4. چهارم",
        "```bash\nnpm i\n  echo ok\n```",
        "> نقل قول\n> خط دوم",
        "ببینید https://example.com/a_(b) لطفاً",
        "بند اول\n\nبند دوم",
        "- a\n    - b\n        1. c\n        2. d\n    - e\n- f",
        "1. یک\n    ادامه\n    \u200b- not an item\n    - nested",
        "\u200eسلام\n\n> \u200fquote\n\n- \u200eآیتم",
    ])("keeps %j as it is", (source) => {
        expect(roundTrip(source)).toBe(source);
    });

    it("writes the same tree the parser reads back", () => {
        const source = "**پررنگ** و `کد`\n\n- **الف** https://a.example\n- ب\n\n> نقل\n\n```\nx\n```";
        expect(parseLightMarkdown(roundTrip(source))).toEqual(parseLightMarkdown(source));
    });

    it("turns an empty document into one empty paragraph and back into nothing", () => {
        expect(lightDocToJson([])).toEqual([{ type: "paragraph" }]);
        expect(serializeLightDoc(lightDocFromJson([{ type: "paragraph" }]))).toBe("");
    });
});

describe("lists and direction", () => {
    it("flattens lists deeper than three levels into the third", () => {
        const deep = "- 1\n  - 2\n    - 3\n      - 4";
        expect(roundTrip(deep)).toBe("- 1\n    - 2\n        - 3\n        - 4");
    });

    it("carries the chosen direction through the editor's paragraph attribute", () => {
        const json = lightDocToJson(lightDocFromSource("- \u200fhello"));
        expect(json[0]!.content![0]!.content![0]!.attrs).toEqual({ dir: "rtl" });
    });
});

describe("serializeLine", () => {
    it("keeps whitespace outside the bold stars and never bolds a code span", () => {
        expect(
            serializeLine([
                { text: "use ", bold: true },
                { text: "npm", code: true, bold: true },
                { text: " now", bold: true },
            ]),
        ).toBe("**use** `npm` **now**");
    });

    it("writes a link as its URL, or as words then the URL in brackets", () => {
        expect(serializeLine([{ text: "https://a.example/", href: "https://a.example/" }])).toBe("https://a.example/");
        expect(serializeLine([{ text: "راهنما", href: "https://a.example/docs" }])).toBe("راهنما (https://a.example/docs)");
    });

    it("leaves a code span holding a backtick as plain text", () => {
        expect(serializeLine([{ text: "a`b", code: true }])).toBe("a`b");
    });
});

describe("lightDocFromJson", () => {
    it("reads the editor's nodes, marks and hard breaks", () => {
        const json = [
            {
                type: "paragraph",
                content: [
                    { type: "text", text: "پررنگ", marks: [{ type: "bold" }] },
                    { type: "hardBreak" },
                    { type: "text", text: "پیوند", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
                ],
            },
            { type: "codeBlock", attrs: { language: "TypeScript tsx" }, content: [{ type: "text", text: "```\nx" }] },
        ];
        expect(serializeLightDoc(lightDocFromJson(json))).toBe("**پررنگ**\nپیوند\n\n```typescript\n\u200b```\nx\n```");
    });
});
