import type { ReactNode } from "react";

/**
 * One build-time value for the list id (see `account/orders/[id]/layout.tsx`): the placeholder
 * renders the account frame and the page's skeleton; the id is read inside the page's `ShopperHole`.
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

/** One of the shopper's lists. */
export default function ListLayout({ children }: { children: ReactNode }) {
    return children;
}
