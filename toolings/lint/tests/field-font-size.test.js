import { describe, expect, it } from "vitest";

import rule, { smallFieldSizes } from "../rules/field-font-size.js";

import { ruleTester } from "./helpers.js";

const small = (token) => [{ messageId: "small", data: { token } }];

describe("smallFieldSizes", () => {
    it("finds sizes under 16px and ignores pointer-fine scoped ones", () => {
        expect(smallFieldSizes("h-11 text-body px-3")).toEqual(["text-body"]);
        expect(smallFieldSizes("md:text-sm text-[13px] text-[1rem] text-[0.875rem]")).toEqual([
            "md:text-sm",
            "text-[13px]",
            "text-[0.875rem]",
        ]);
        expect(smallFieldSizes("text-field pointer-fine:text-body text-title-sm text-foreground")).toEqual([]);
    });
});

ruleTester.run("field-font-size", rule, {
    valid: [
        '<input className="h-11 text-field" />',
        '<input className="text-field pointer-fine:text-body-sm" />',
        '<Input className="h-12 text-title-sm" />',
        /** Controls that show no text never zoom. */
        '<input type="checkbox" className="size-4 text-body" />',
        '<input type="radio" className="sr-only text-caption" />',
        /** A small size on something that is not a field. */
        '<button className="text-body-sm">Go</button>',
        '<Label className="text-body-sm" />',
        /** Colour utilities share the prefix but are not sizes. */
        '<textarea className="text-foreground text-field placeholder:text-muted-foreground" />',
        /** `AdornedInput`'s wrapper text (its adornments) is not the field's: only `inputClassName` styles the input. */
        '<AdornedInput className="text-body-sm" inputClassName="text-field" />',
    ],
    invalid: [
        { code: '<input className="h-full text-body" />', errors: small("text-body") },
        { code: '<textarea className="min-h-24 text-sm" />', errors: small("text-sm") },
        { code: '<select className="h-11 text-caption" />', errors: small("text-caption") },
        { code: '<input type="search" className={cn("px-2", "text-body")} />', errors: small("text-body") },
        { code: '<input className={active ? "text-body-sm" : "text-field"} />', errors: small("text-body-sm") },
        { code: "<input className={`h-11 ${x} text-[14px]`} />", errors: small("text-[14px]") },
        { code: '<Input className="md:text-body" />', errors: small("md:text-body") },
        { code: '<OTPField.Input className="text-body" />', errors: small("text-body") },
        { code: '<NativeSelect className="text-body-sm" />', errors: small("text-body-sm") },
        { code: '<AdornedInput inputClassName="text-body" />', errors: small("text-body") },
    ],
});
