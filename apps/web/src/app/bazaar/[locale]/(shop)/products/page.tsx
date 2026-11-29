import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

/** `/products` (bazaar). Placeholder until its page builder lands the view. */
export default async function ProductsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="products" />;
}
