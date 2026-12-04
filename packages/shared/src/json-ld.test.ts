import { describe, expect, it } from "vitest";

import { jsonLdText } from "./json-ld";

describe("jsonLdText", () => {
    it("escapes every < so the data cannot close its <script>", () => {
        const text = jsonLdText({ name: "</script><script>alert(1)</script>" });
        expect(text).not.toContain("<");
        expect(text).toContain("\\u003c/script>");
    });

    it("still parses to the same value", () => {
        const data = { "@type": "FAQPage", name: "a < b", items: ["<x>", 1, null] };
        expect(JSON.parse(jsonLdText(data))).toEqual(data);
    });

    it("leaves Persian text as it is", () => {
        expect(jsonLdText({ name: "رایتی" })).toBe('{"name":"رایتی"}');
    });
});
