"use client";

import { useTranslations } from "next-intl";

/**
 * The stored-currency choices a shop can run in, labelled for operators (`ریال (IRR)` /
 * `تومان (IRT)`) rather than as bare codes. Shared by the new-shop form and the Edit shop sheet so
 * the two never drift apart.
 */
export function useCurrencyOptions(): { value: string; label: string }[] {
    const t = useTranslations("NewShop");
    return [
        { value: "IRR", label: t("currencyIrr") },
        { value: "IRT", label: t("currencyIrt") },
    ];
}
