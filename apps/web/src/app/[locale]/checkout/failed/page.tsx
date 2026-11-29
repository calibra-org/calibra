import { Hourglass, XCircle } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { AutoRefresh } from "#/components/checkout/auto-refresh";
import { RetryPayment } from "#/components/checkout/retry-payment";
import { buttonClass } from "#/components/ui/button";
import { findOrderByNumber, getMe, getPaymentMethods } from "#/lib/data";
import { localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("result");
    return { title: t("failedTitle"), robots: { index: false } };
}

type Query = Promise<{ order_number?: string; order_key?: string; reason?: string }>;

/**
 * Where the gateway lands the shopper when payment did not complete. The API appends the order
 * number/key and a stable `reason` code, translated here. `verify_pending` is not a failure — the
 * bank is still settling and reconcile will finish it — so it renders a "confirming" state with a
 * re-check instead of a retry. Otherwise the shopper can pay the same order again.
 */
export default async function CheckoutFailedPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Query;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const [t, tr, ts, activeLocale, me, methods] = await Promise.all([
        getTranslations("result"),
        getTranslations("reasons"),
        getTranslations("status"),
        getLocale(),
        getMe(),
        getPaymentMethods(),
    ]);
    const reason = query.reason ?? "unknown";
    const pending = reason === "verify_pending";
    const number = localDigits(query.order_number ?? "", activeLocale);

    let status: string | null = null;
    let orderId: number | null = null;
    if (me && query.order_number) {
        try {
            const order = await findOrderByNumber(Number(query.order_number));
            status = order?.status ?? null;
            orderId = order?.id ?? null;
        } catch {
            status = null;
        }
    }
    const paidMeanwhile = status === "processing" || status === "completed";

    return (
        <div className="mx-auto max-w-xl py-2 text-center sm:py-8">
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-lift sm:p-10">
                <div
                    className={`mx-auto mb-6 grid size-18 place-items-center rounded-full ${pending ? "bg-warning-soft text-warning-ink ring-8 ring-warning-soft/50" : "bg-danger-soft text-danger-ink ring-8 ring-danger-soft/50"}`}
                >
                    {pending ? (
                        <Hourglass aria-hidden="true" className="size-9" />
                    ) : (
                        <XCircle aria-hidden="true" className="size-9" />
                    )}
                </div>
                <h1 className="text-2xl font-extrabold text-foreground">{pending ? t("pendingTitle") : t("failedTitle")}</h1>
                <p className="mt-3 leading-8 text-muted-foreground">
                    {pending ? t("pendingBody", { number }) : t("failedBody", { number })}
                </p>
                {!pending ? (
                    <p
                        data-testid="failure-reason"
                        className="mt-5 rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-foreground"
                    >
                        {t("reason", { reason: tr.has(reason) ? tr(reason) : tr("unknown") })}
                    </p>
                ) : null}
                {status ? (
                    <p className="mt-4 text-sm text-muted-foreground">
                        {t("orderStatus")}:{" "}
                        <span className="font-semibold text-foreground">{ts.has(status) ? ts(status) : status}</span>
                    </p>
                ) : null}
                {paidMeanwhile ? (
                    <output className="mt-4 block rounded-lg bg-success-soft px-4 py-3 text-sm font-semibold text-success-ink">
                        {t("paidMeanwhile")}
                    </output>
                ) : null}
                {pending && !paidMeanwhile ? <AutoRefresh seconds={10} times={12} /> : null}
                <div className="mt-8 space-y-4">
                    {!pending && !paidMeanwhile && query.order_key ? (
                        <RetryPayment orderKey={query.order_key} methods={methods} />
                    ) : null}
                    <div className="flex flex-wrap justify-center gap-3">
                        {pending ? (
                            <Link
                                href={`/checkout/failed?${new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === "string")).toString()}`}
                                className={buttonClass("outline")}
                            >
                                {t("checkAgain")}
                            </Link>
                        ) : null}
                        {orderId ? (
                            <Link href={`/account/orders/${orderId}`} className={buttonClass("outline")}>
                                {t("viewOrder")}
                            </Link>
                        ) : null}
                        <Link href="/products" className={buttonClass("ghost")}>
                            {t("backToShop")}
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}
