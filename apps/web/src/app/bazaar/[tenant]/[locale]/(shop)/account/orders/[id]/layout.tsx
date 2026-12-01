import type { ReactNode } from "react";

/**
 * Under Cache Components each dynamic segment needs one build-time value (docs/performance.md §8.1,
 * S1); without it the order id is URL data the shell's own client parts (the router's quiet refresh,
 * the audience beacon) cannot read outside `<Suspense>`. The placeholder renders the account frame
 * and the page's skeleton only: everything that reads the id is inside the page's `ShopperHole`.
 */
export function generateStaticParams(): { id: string }[] {
    return [{ id: "__shell__" }];
}

/** An order and its invoice and return pages. */
export default function OrderLayout({ children }: { children: ReactNode }) {
    return children;
}
