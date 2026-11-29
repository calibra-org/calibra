import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";

import { PlaceholderView } from "#/templates/bazaar/views/system";

export const metadata: Metadata = { robots: { index: false } };

/** `/product/[slug]/review` (bazaar). Placeholder until its page builder lands the view. */
export default async function ReviewPage({ params }: { params: Promise<{ locale: string; slug: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <PlaceholderView page="review" />;
}
