import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getAccountOrder } from "#/lib/account-data";
import { AccountReturnRequestView } from "#/templates/bazaar/views/account-returns";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("requestTitle"), robots: { index: false } };
}

/** `/account/orders/[id]/return` (bazaar): request a return for a delivered order. */
export default async function ReturnRequestPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) notFound();
    const order = await getAccountOrder(orderId);
    if (!order) notFound();
    return <AccountReturnRequestView order={order} />;
}
