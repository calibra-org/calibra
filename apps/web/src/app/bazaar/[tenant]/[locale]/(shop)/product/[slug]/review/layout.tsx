import type { ReactNode } from "react";

/**
 * Personal and per request (it reads the shopper's cookies): never part of the cached shell, so this
 * segment may block while it renders. The chrome around it still comes from the cached layouts.
 */
export const instant = false;

/** The phone's full-page review form (prefilled from the shopper's profile). */
export default function ProductReviewLayout({ children }: { children: ReactNode }) {
    return children;
}
