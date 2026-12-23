import type { ReactNode } from "react";

/**
 * Under Cache Components each dynamic segment needs one build-time value; the placeholder renders the
 * template's not-found page from empty fixtures. Real slugs render on their first request and are
 * then cached per URL (docs/performance.md §8.1, S1).
 */
export function generateStaticParams(): { slug: string }[] {
    return [{ slug: "__shell__" }];
}

/** A product: its page and its review form, each with its own client copy. */
export default function ProductLayout({ children }: { children: ReactNode }) {
    return children;
}
