import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

export const metadata: Metadata = { robots: { index: false } };

/** `/account/orders/[id]/return` (bazaar). Placeholder until its page builder lands the view. */
export default async function OrderReturnPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="orderReturn" />;
}
