import type { ReactNode } from "react";

import { ClientMessages } from "#/lib/i18n/client-messages";

/**
 * Under Cache Components each dynamic segment needs one build-time value; the placeholder renders the
 * template's not-found page from empty fixtures. Real slugs render on their first request and are
 * then cached per URL (docs/performance.md §8.1, S1).
 */
export function generateStaticParams(): { slug: string }[] {
    return [{ slug: "__shell__" }];
}

/** A category's client copy (its listing, or its landing). */
export default function CategoryLayout({ children }: { children: ReactNode }) {
    return <ClientMessages segment="category">{children}</ClientMessages>;
}
