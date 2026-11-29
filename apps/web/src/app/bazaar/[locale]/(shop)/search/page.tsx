import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

/** `/search` (bazaar). Placeholder until its page builder lands the view. */
export default async function SearchPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="search" />;
}
