import type { ReactNode } from "react";

/**
 * Under Cache Components each dynamic segment needs one build-time value; the placeholder renders
 * the template's not-found page. The proxy refused pages past the blog's end (the posts index carries
 * the page count), so a real request only ever names a page that exists.
 */
export function generateStaticParams(): { page: string }[] {
    return [{ page: "__shell__" }];
}

export default function BlogPageLayout({ children }: { children: ReactNode }) {
    return children;
}
