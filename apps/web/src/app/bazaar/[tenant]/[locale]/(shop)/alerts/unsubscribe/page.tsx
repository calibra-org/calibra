import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { UnsubscribeView } from "#/templates/bazaar/views/auth";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("unsubscribeTitle"), robots: { index: false } };
}

/**
 * `/alerts/unsubscribe` (bazaar): the "stop" link in back-in-stock / price-drop messages. The page is
 * the cached card; the token (search params, runtime data) is read inside the view's live hole.
 */
export default function UnsubscribePage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
    const token = searchParams.then((query) =>
        typeof query.token === "string" && /^[0-9a-f]{40}$/.test(query.token) ? query.token : null,
    );
    return <UnsubscribeView token={token} />;
}
