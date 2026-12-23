"use client";

import { useLocale } from "next-intl";
import type { ComponentProps } from "react";

import { amountInputText, caretAfterDigits, countDigits } from "../lib/filter-model";

import { AdornedInput } from "./field";

/**
 * A money amount in major units, grouped in the locale's digits as the shopper types, with the caret
 * kept beside the same digit. Give the currency as `end`; `value` is the text as shown.
 */
export function AmountInput({
    onValueChange,
    ...rest
}: { value: string; onValueChange: (text: string) => void } & Omit<
    ComponentProps<typeof AdornedInput>,
    "value" | "onChange" | "inputMode" | "autoComplete" | "inputClassName"
>) {
    const locale = useLocale();
    const type = (input: HTMLInputElement) => {
        const caret = input.selectionStart ?? input.value.length;
        const digitsBefore = countDigits(input.value.slice(0, caret));
        const next = amountInputText(input.value, locale);
        onValueChange(next);
        requestAnimationFrame(() => {
            if (document.activeElement !== input) return;
            const position = caretAfterDigits(next, digitsBefore);
            input.setSelectionRange(position, position);
        });
    };
    return (
        <AdornedInput
            {...rest}
            inputMode="numeric"
            autoComplete="off"
            onChange={(event) => type(event.currentTarget)}
            inputClassName="font-medium tabular-nums placeholder:font-normal"
        />
    );
}
