import { formatNumber, formatOrderNumber } from "@raayti/shared/format";

import { formatToman } from "#/lib/format";

import { adminString } from "./admin-strings";
import { RIAL_PER_TOMAN, type ShopTime } from "./demo-shop";

/**
 * The admin dashboard's own formatting, for the mocks: the same rounding, sign and scale rules as
 * `apps/admin/src/lib/format.ts` (`roundDelta`, `formatSignedDelta`) and
 * `apps/admin/src/views/dashboard/dashboard-lib.ts` (`scaleMoney`), re-implemented because those
 * modules read the admin's live money config. Persian only: the landing has one locale.
 */

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** A Persian-digit count with the `٬` group separator. */
export const num = (value: number) => formatNumber(value, "fa");

/** `#۱۰۴۸`: an order number is an identifier, so no grouping. */
export const orderNo = (value: number) => `#${formatOrderNumber(value, "fa")}`;

/** Toman with its unit (`۱٬۸۴۰٬۰۰۰ تومان`) from a stored Rial amount. */
export const money = (rial: number) => formatToman(rial);

/** ASCII digits in a string (`10:42`) → Persian digits (`۱۰:۴۲`). */
export function persianDigits(value: string): string {
    return value.replace(/[0-9]/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

/** «امروز، ۱۰:۴۲» / «دیروز، ۲۱:۱۸», the recent-orders card's time column. */
export function shopTimeLabel(placed: ShopTime): string {
    const key = placed.day === "today" ? "Dashboard.recentOrders.today" : "Dashboard.recentOrders.yesterday";
    return adminString(key, { time: persianDigits(placed.time) });
}

/** The admin's `roundDelta` for a percent: one decimal, `-0` folded to `0`. */
export function roundDelta(percent: number): number {
    const rounded = Math.round(percent * 10) / 10;
    return rounded === 0 ? 0 : rounded;
}

const signedPercent = new Intl.NumberFormat("fa-IR", {
    style: "percent",
    signDisplay: "exceptZero",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
});

/** The admin's `formatSignedDelta` (percent): `‎+۱۸٫۸٪`, CLDR's own bidi mark keeping the sign leading. */
export function signedDelta(percent: number): string {
    return signedPercent.format(roundDelta(percent) / 100);
}

const oneDecimal = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });

/**
 * Headline money as the admin's `useCompactMoney().parts` renders it in Toman: the amount in
 * millions with one decimal (`۴۵٫۸`) and the unit phrase «میلیون تومان», which the KPI tile sets
 * smaller after the figure. The demo's headline figures are all in the millions.
 */
export function compactMillions(rial: number): { amount: string; unit: string } {
    return {
        amount: oneDecimal.format(rial / RIAL_PER_TOMAN / 1_000_000),
        unit: adminString("Dashboard.scale.million", { symbol: "تومان" }),
    };
}

const compactTick = new Intl.NumberFormat("fa-IR", { notation: "compact", maximumFractionDigits: 1 });

/** The trend chart's value axis (the admin's `formatAxisTick` with `money`): `۴۰ میلیون`. */
export const axisTick = (rial: number) => compactTick.format(rial / RIAL_PER_TOMAN);
