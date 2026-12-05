import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { IsolatedText } from "./isolated-text";

describe("IsolatedText", () => {
    it("isolates a Latin model name and marks it English", () => {
        expect(renderToStaticMarkup(<IsolatedText text="لپ‌تاپ Aspire Lite 15" />)).toBe(
            'لپ‌تاپ <bdi lang="en" dir="ltr">Aspire Lite 15</bdi>',
        );
        expect(renderToStaticMarkup(<IsolatedText text="گوشی سامسونگ A56" />)).toBe(
            'گوشی سامسونگ <bdi lang="en" dir="ltr">A56</bdi>',
        );
    });

    it("isolates every run, including one that starts with digits", () => {
        expect(renderToStaticMarkup(<IsolatedText text="کیف 3M و Hario" />)).toBe(
            'کیف <bdi lang="en" dir="ltr">3M</bdi> و <bdi lang="en" dir="ltr">Hario</bdi>',
        );
    });

    it("keeps a spaced model name in one run, its words left to right", () => {
        expect(renderToStaticMarkup(<IsolatedText text="تبلت سامسونگ Tab S9 FE" />)).toBe(
            'تبلت سامسونگ <bdi lang="en" dir="ltr">Tab S9 FE</bdi>',
        );
    });

    it("leaves Persian text, Persian digits included, without a wrapper", () => {
        expect(renderToStaticMarkup(<IsolatedText text="لپ‌تاپ ۱۵ اینچ" />)).toBe("لپ‌تاپ ۱۵ اینچ");
    });
});
