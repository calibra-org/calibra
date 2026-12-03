import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { ReturnForm } from "#/components/account/return-form";
import { buttonClass } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { getAccountOrder } from "#/lib/account-data";
import { snapshotLabels } from "#/lib/cart";
import { formatDate, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("requestTitle"), robots: { index: false } };
}

/**
 * Request a return for a delivered order. Only reachable while the API reports the order eligible
 * (shop's return window, delivery date, units left); otherwise it explains why and links back.
 */
async function ReturnRequestPageContent({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) notFound();
    const order = await getAccountOrder(orderId);
    if (!order) notFound();
    const [t, ta, activeLocale] = await Promise.all([getTranslations("returns"), getTranslations("orderActions"), getLocale()]);
    const eligibility = order.return_eligibility;
    const returnable = new Map(eligibility.lines.map((line) => [line.order_line_item_id, line.returnable_quantity]));
    const lines = (order.line_items ?? []).map((line) => ({
        id: line.id,
        name: line.name ?? "",
        imageUrl: line.image_url ?? null,
        attributes: snapshotLabels(line.attributes_snapshot).join(" · "),
        returnable: returnable.get(line.id) ?? 0,
    }));

    return (
        <section className="space-y-5 rounded-xl border border-border bg-surface p-4 sm:p-6">
            <div className="space-y-1">
                <h1 className="text-xl font-extrabold text-foreground">{t("requestTitle")}</h1>
                <p className="text-sm text-muted-foreground">
                    {t("forOrder", { number: localDigits(order.order_number, activeLocale) })}
                    {eligibility.deadline && eligibility.eligible
                        ? ` · ${ta("returnUntil", { date: formatDate(eligibility.deadline, activeLocale) })}`
                        : ""}
                </p>
            </div>
            {eligibility.eligible ? (
                <ReturnForm orderId={order.id} lines={lines} />
            ) : (
                <Notice
                    tone="info"
                    action={
                        <Link href={routes.account.order.generate({ id: order.id })} className={buttonClass("outline", "sm")}>
                            {t("backToOrder")}
                        </Link>
                    }
                >
                    {ta(`returnClosed.${eligibility.reason ?? "not_delivered"}`)}
                </Notice>
            )}
        </section>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function ReturnRequestPage(props: { params: Params }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.orderReturn.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <ReturnRequestPageContent {...props} />}
        </ShopperHole>
    );
}
