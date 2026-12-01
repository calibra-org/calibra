import type { ReactNode } from "react";

/**
 * One build-time value for the return id (see `account/orders/[id]/layout.tsx`): the placeholder
 * renders the account frame and the page's skeleton; the id is read inside the page's `ShopperHole`.
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

/** One return request. */
export default function ReturnLayout({ children }: { children: ReactNode }) {
    return children;
}
