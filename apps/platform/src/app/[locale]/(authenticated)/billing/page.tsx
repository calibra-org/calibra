import { setRequestLocale } from "next-intl/server";

import { BillingView } from "#/views/billing";

export default async function BillingPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <BillingView />;
}
