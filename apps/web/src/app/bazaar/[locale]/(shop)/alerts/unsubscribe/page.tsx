import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { UnsubscribeView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("unsubscribeTitle"), robots: { index: false } };
}

/** `/alerts/unsubscribe` (bazaar): the "stop" link in back-in-stock / price-drop messages. */
export default async function UnsubscribePage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ token?: string | string[] }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const token = typeof query.token === "string" && /^[0-9a-f]{40}$/.test(query.token) ? query.token : null;
    return <UnsubscribeView token={token} />;
}
