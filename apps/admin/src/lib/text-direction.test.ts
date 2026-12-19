import { describe, expect, it } from "vitest";

import { textDirection } from "./text-direction";

describe("textDirection", () => {
    it.each([
        ["نوشته-بی-عنوان-11", "rtl"],
        ["11-نوشته", "rtl"],
        ["hello-world", "ltr"],
        ["WH-1000XM5 هدفون", "ltr"],
        ["2024-11", "ltr"],
        ["", "ltr"],
    ])("reads %s as %s", (text, dir) => {
        expect(textDirection(text)).toBe(dir);
    });
});
