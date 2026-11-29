import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

/** `/product/[slug]` (bazaar). Placeholder until its page builder lands the view. */
export default async function ProductPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="product" />;
}
