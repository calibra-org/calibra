"use client";

import { ErrorView } from "#/templates/bazaar/views/error-view";

/** Error boundary for the browsing pages (inside the shop chrome). */
export default function ShopError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    return <ErrorView error={error} reset={reset} />;
}
