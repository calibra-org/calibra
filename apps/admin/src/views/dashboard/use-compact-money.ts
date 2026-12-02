"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";

import { localizeMoneyConfig } from "#/lib/currency/config";
import { useMoney } from "#/lib/currency/provider";

import { scaleMoney } from "./dashboard-lib";

/**
 * Headline money: `{ amount: "۱۸٫۴", unit: "میلیون تومان" }`, the amount scaled to thousands,
 * millions or billions of the store's display currency, and the unit as one phrase so a tile can
 * set it smaller than the figure. `format` joins the two for tooltips and captions.
 */
export function useCompactMoney() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.scale");
    const { config } = useMoney();
    const symbol = localizeMoneyConfig(config, locale).symbol;

    const parts = useCallback(
        (minor: number) => {
            const { amount, scale } = scaleMoney(minor, config.baseRatio, locale);
            return { amount, unit: scale === null ? symbol : t(scale, { symbol }) };
        },
        [config.baseRatio, locale, symbol, t],
    );
    const format = useCallback(
        (minor: number) => {
            const { amount, unit } = parts(minor);
            return unit.length > 0 ? `${amount} ${unit}` : amount;
        },
        [parts],
    );
    return { parts, format };
}
