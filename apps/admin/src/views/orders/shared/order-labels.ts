import type { Locale } from "@raayti/shared/i18n";

import { providerName } from "#/components/ui/provider-logo";
import { formatOrderNumber } from "#/lib/format";
import type { AdminOrder } from "#/lib/types";

/** The order's payment method as a name: the snapshot title, else the registry's name, else the code. */
export function paymentMethodName(order: Pick<AdminOrder, "paymentMethodCode" | "paymentMethodTitle">, locale: Locale): string {
    const code = order.paymentMethodCode;
    const snapshot = order.paymentMethodTitle[locale] || order.paymentMethodTitle.fa;
    if (snapshot && snapshot !== code) return snapshot;
    return providerName(code, locale) ?? snapshot ?? code ?? "";
}

/** The shipping method(s) the order uses, by title («تیپاکس»), or `""` when it has none. */
export function shippingMethodName(order: Pick<AdminOrder, "shippingLines">, locale: Locale): string {
    return order.shippingLines
        .map((line) => line.methodTitle[locale] || line.methodTitle.fa)
        .filter((title) => title.length > 0)
        .join("، ");
}

/** A translator for keys built at runtime (reason and message tables). */
export type LooseT = (key: string, values?: Record<string, string>) => string;

/** A refund's reason: «با مرجوعی #۱۰۰۱» for one booked by a return, else what the owner typed. */
export function refundReasonText(reason: string | null, t: LooseT, locale: Locale): string | undefined {
    if (reason === null || reason.trim() === "") return undefined;
    const fromReturn = /^Return #(\d+)$/.exec(reason.trim());
    return fromReturn === null ? reason : t("returnNumbered", { number: formatOrderNumber(Number(fromReturn[1]), locale) });
}
