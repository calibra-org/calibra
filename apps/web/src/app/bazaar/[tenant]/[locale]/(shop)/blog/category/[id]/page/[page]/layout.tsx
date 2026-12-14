import type { ReactNode } from "react";

/**
 * One build-time value for the page segment (the placeholder renders the not-found page). The proxy
 * refused pages past the category's end (the posts index carries each archive's page count).
 */
export function generateStaticParams(): { page: string }[] {
    return [{ page: "__shell__" }];
}

export default function BlogCategoryPageLayout({ children }: { children: ReactNode }) {
    return children;
}
