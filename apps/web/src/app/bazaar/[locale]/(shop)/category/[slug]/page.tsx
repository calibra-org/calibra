import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

/** `/category/[slug]` (bazaar). Placeholder until its page builder lands the view. */
export default async function CategoryPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="category" />;
}
