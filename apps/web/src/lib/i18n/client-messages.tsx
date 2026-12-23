import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { BAZAAR_CLIENT_MESSAGES, type BazaarClientSegment } from "./client-namespaces";
import { MergeMessages } from "./merge-messages";
import { type MessageTree, pickMessages } from "./pick-messages";

/**
 * A bazaar route segment's client messages: picks the segment's namespaces
 * ({@link BAZAAR_CLIENT_MESSAGES}) from the request's catalog and merges them into what the parent
 * segments already shipped. Server component; used by the segment layouts.
 *
 * It waits only for the catalog, a static import, so it has no loading state of its own. A page's
 * skeleton is the fallback of a boundary inside its `page.tsx` (`<Suspense>` or `PageBoundary`), never
 * around these messages: Next scrolls a new page to its top from just outside `page.tsx`, so a boundary
 * in the layout would hold that back until the content is there and show the skeleton at the old offset.
 */
export async function ClientMessages({ segment, children }: { segment: BazaarClientSegment; children: ReactNode }) {
    const messages = (await getMessages()) as MessageTree;
    return <MergeMessages messages={pickMessages(messages, BAZAAR_CLIENT_MESSAGES[segment])}>{children}</MergeMessages>;
}
