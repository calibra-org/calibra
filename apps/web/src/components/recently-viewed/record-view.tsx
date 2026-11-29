"use client";

import { useEffect } from "react";

import { recordView } from "#/actions/recently-viewed";
import { pushRecent, readRecent, writeRecent } from "#/lib/recently-viewed";

/**
 * Records a product-page view once per visit: on the API for a signed-in shopper, in the browser for
 * a guest (merged into the account on sign-in). Renders nothing.
 */
export function RecordView({ productId, signedIn }: { productId: number; signedIn: boolean }) {
    useEffect(() => {
        if (signedIn) {
            void recordView(productId).catch(() => undefined);
            return;
        }
        writeRecent(pushRecent(readRecent(), productId, new Date()));
    }, [productId, signedIn]);
    return null;
}
