import type { NodeOptions } from "@sentry/node";

import { scrubLinkTokens } from "#lib/secret_paths";

/**
 * The Sentry/GlitchTip options of the API server. Its own module so a test can drive the same options
 * through a fake transport. Everything that leaves carries request URLs, and a sales invoice's link is
 * a payable credential, so both kinds of payload are scrubbed: events in `beforeSend`, and tracing in
 * `beforeSendSpan`. The SDK streams spans by default and then ignores `beforeSendTransaction`.
 */
export function errorTrackingOptions(dsn: string): NodeOptions {
    return {
        dsn,
        environment: process.env.NODE_ENV ?? "development",
        release: process.env.GIT_SHA,
        /**
         * GlitchTip honours Sentry's `tracesSampleRate` semantics. 0.1 in dev is plenty
         * for catching pattern breakage without flooding the per-spin instance.
         */
        tracesSampleRate: 0.1,
        beforeSend: (event) => scrubLinkTokens(event),
        beforeSendSpan: (span) => scrubLinkTokens(span),
    };
}
