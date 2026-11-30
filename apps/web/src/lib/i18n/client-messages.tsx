import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { BAZAAR_CLIENT_MESSAGES, type BazaarClientSegment } from "./client-namespaces";
import { MergeMessages } from "./merge-messages";
import { type MessageTree, pickMessages } from "./pick-messages";

/**
 * A bazaar route segment's client messages: picks the segment's namespaces
 * ({@link BAZAAR_CLIENT_MESSAGES}) from the request's catalog and merges them into what the parent
 * segments already shipped. Server component; used by the segment layouts.
 */
export async function ClientMessages({ segment, children }: { segment: BazaarClientSegment; children: ReactNode }) {
    const messages = (await getMessages()) as MessageTree;
    return <MergeMessages messages={pickMessages(messages, BAZAAR_CLIENT_MESSAGES[segment])}>{children}</MergeMessages>;
}
