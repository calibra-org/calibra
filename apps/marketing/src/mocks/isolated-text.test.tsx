import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { products } from "./demo-shop";
import { IsolatedText } from "./isolated-text";

describe("IsolatedText", () => {
    it("isolates a Latin model name and marks it English", () => {
        expect(renderToStaticMarkup(<IsolatedText text={products.v60.name} />)).toBe(
            'فیلتر کاغذی <bdi lang="en" dir="ltr">V60</bdi>',
        );
    });

    it("isolates every run, including one that starts with digits", () => {
        expect(renderToStaticMarkup(<IsolatedText text="کیف 3M و Hario" />)).toBe(
            'کیف <bdi lang="en" dir="ltr">3M</bdi> و <bdi lang="en" dir="ltr">Hario</bdi>',
        );
    });

    it("leaves Persian text, Persian digits included, without a wrapper", () => {
        expect(renderToStaticMarkup(<IsolatedText text={products.coffee.name} />)).toBe(products.coffee.name);
    });
});
