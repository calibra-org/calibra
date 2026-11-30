import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getReturn } from "#/lib/account-data";
import { AccountReturnView } from "#/templates/bazaar/views/account-returns";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/returns/[id]` (bazaar): one return request. */
export default async function ReturnPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const returnId = Number(id);
    if (!Number.isInteger(returnId) || returnId <= 0) notFound();
    const row = await getReturn(returnId);
    if (!row) notFound();
    return <AccountReturnView row={row} />;
}
