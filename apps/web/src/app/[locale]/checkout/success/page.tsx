import { CheckCircle2, Clock } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { Price } from "#/components/money";
import { buttonClass } from "#/components/ui/button";
import { findOrderByNumber, getMe, getPaymentMethods, type Order } from "#/lib/data";
import { localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("result");
    return { title: t("successTitle"), robots: { index: false } };
}

type Query = Promise<{ order_number?: string; order_key?: string; method?: string }>;

/**
 * Where the payment gateway (or an offline method) lands the shopper after a successful order. The
 * API appends `order_number` + `order_key`. A signed-in shopper also sees the order's status and
 * total and a link into their account; a guest sees the number to quote to the shop.
 */
export default async function CheckoutSuccessPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Query;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const [t, ts, to, tk, activeLocale, me, methods] = await Promise.all([
        getTranslations("result"),
        getTranslations("status"),
        getTranslations("order"),
        getTranslations("checkout"),
        getLocale(),
        getMe(),
        getPaymentMethods(),
    ]);
    const number = Number(query.order_number);
    let order: Order | null = null;
    if (me && Number.isFinite(number) && number > 0) {
        try {
            order = await findOrderByNumber(number);
        } catch {
            order = null;
        }
    }
    const methodCode = query.method ?? null;
    const offline = methodCode === "cod" || methodCode === "bank_transfer";
    const bank = methodCode === "bank_transfer" ? methods.find((m) => m.code === "bank_transfer")?.instructions : null;
    const shownNumber = localDigits(query.order_number ?? "", activeLocale);
    const body =
        methodCode === "cod"
            ? t("codBody", { number: shownNumber })
            : methodCode === "bank_transfer"
              ? t("bankBody", { number: shownNumber })
              : t("successBody", { number: shownNumber });
    const Icon = methodCode === "bank_transfer" ? Clock : CheckCircle2;

    return (
        <div className="mx-auto max-w-xl py-2 text-center sm:py-8">
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-lift sm:p-10">
                <div className="mx-auto mb-6 grid size-18 place-items-center rounded-full bg-success-soft text-success-ink ring-8 ring-success-soft/50">
                    <Icon aria-hidden="true" className="size-9" />
                </div>
                <h1 className="text-2xl font-extrabold text-foreground">{offline ? t("offlineTitle") : t("successTitle")}</h1>
                <p className="mt-3 leading-8 text-muted-foreground">{body}</p>
                {query.order_number ? (
                    <div className="mx-auto mt-6 inline-flex flex-col rounded-xl border border-border bg-muted px-6 py-3">
                        <span className="text-xs text-muted-foreground">{t("orderNumber")}</span>
                        <span
                            data-testid="order-number"
                            className="text-2xl font-black tracking-wider text-foreground tabular-nums"
                        >
                            {shownNumber}
                        </span>
                    </div>
                ) : null}
                {order ? (
                    <dl className="mx-auto mt-6 grid max-w-xs gap-2 text-sm">
                        <div className="flex justify-between">
                            <dt className="text-muted-foreground">{to("status")}</dt>
                            <dd className="font-semibold text-foreground">
                                {ts.has(order.status) ? ts(order.status) : order.status}
                            </dd>
                        </div>
                        <div className="flex justify-between">
                            <dt className="text-muted-foreground">{to("total")}</dt>
                            <dd className="font-semibold text-foreground">
                                <Price value={order.grand_total} />
                            </dd>
                        </div>
                    </dl>
                ) : null}
                {bank && (bank.iban || bank.account_name) ? (
                    <dl className="mx-auto mt-6 grid gap-1.5 rounded-xl border border-border bg-muted p-4 text-start text-sm">
                        {bank.iban ? (
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">{tk("iban")}</dt>
                                <dd dir="ltr" className="font-mono text-foreground">
                                    {bank.iban}
                                </dd>
                            </div>
                        ) : null}
                        {bank.account_name ? (
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">{tk("accountName")}</dt>
                                <dd className="text-foreground">{bank.account_name}</dd>
                            </div>
                        ) : null}
                    </dl>
                ) : null}
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                    {order ? (
                        <Link href={`/account/orders/${order.id}`} className={buttonClass()}>
                            {t("viewOrder")}
                        </Link>
                    ) : me ? (
                        <Link href="/account/orders" className={buttonClass()}>
                            {t("myOrders")}
                        </Link>
                    ) : null}
                    <Link href="/products" className={buttonClass("outline")}>
                        {t("backToShop")}
                    </Link>
                </div>
            </div>
        </div>
    );
}
