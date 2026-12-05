import { toPersianDigits } from "@raayti/shared/digits";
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

/** A Persian-digit count with the `٬` group separator. */
export const num = (value: number) => formatNumber(value, "fa");

/** `#۱۰۴۸`: an order number is an identifier, so no grouping. */
export const orderNo = (value: number) => `#${formatOrderNumber(value, "fa")}`;

/** Toman with its unit (`۱٬۸۴۰٬۰۰۰ تومان`) from a stored Rial amount. */
export const money = (rial: number) => formatToman(rial);

/** «امروز، ۱۰:۴۲» / «دیروز، ۲۱:۱۸», the recent-orders card's time column. */
export function shopTimeLabel(placed: ShopTime): string {
    const key = placed.day === "today" ? "Dashboard.recentOrders.today" : "Dashboard.recentOrders.yesterday";
    return adminString(key, { time: toPersianDigits(placed.time) });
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

type MoneyScale = "billion" | "million";

/** The admin's `scaleMoney` step for an amount in Toman: billions from a billion up, else millions. */
function scaleOf(toman: number): { scale: MoneyScale; size: number } {
    return Math.abs(toman) >= 1e9 ? { scale: "billion", size: 1e9 } : { scale: "million", size: 1e6 };
}

/**
 * Headline money as the admin's `useCompactMoney().parts` renders it in Toman (`scaleMoney`): the
 * amount in billions or millions, one decimal under 100 (`۲٫۹`, `۴۵٫۸`), and the unit phrase
 * («میلیارد تومان», «میلیون تومان») the KPI tile sets smaller after the figure.
 */
export function compactMoney(rial: number): { amount: string; unit: string } {
    const toman = rial / RIAL_PER_TOMAN;
    const { scale, size } = scaleOf(toman);
    const value = toman / size;
    const format = Math.abs(value) >= 100 ? noDecimal : oneDecimal;
    return { amount: format.format(value), unit: adminString(`Dashboard.scale.${scale}`, { symbol: "تومان" }) };
}

const noDecimal = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 });
const fixedDecimal = new Intl.NumberFormat("fa-IR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * The figures a headline amount passes through on its way from `beforeRial` to `afterRial`, `steps`
 * evenly spaced and ending on `afterRial` (craft §3.4 S3: «درآمد امروز» counts up in six text steps),
 * in the scale of `afterRial`. Always one decimal (`۲٫۰`, not `۲`), so every step is as wide as the
 * figure it replaces.
 */
export function compactMoneySteps(beforeRial: number, afterRial: number, steps: number): string[] {
    const { size } = scaleOf(afterRial / RIAL_PER_TOMAN);
    return Array.from({ length: steps }, (_, index) =>
        fixedDecimal.format((beforeRial + ((afterRial - beforeRial) * (index + 1)) / steps) / RIAL_PER_TOMAN / size),
    );
}
