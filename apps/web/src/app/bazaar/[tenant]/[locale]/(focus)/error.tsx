"use client";

import { ErrorView } from "#/templates/bazaar/views/error-view";

/** Error boundary for the focused flows (checkout, sign-in). */
export default function FocusError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
    return <ErrorView error={error} reset={reset} />;
}
