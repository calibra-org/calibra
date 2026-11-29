"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import type { ActionFailure } from "#/actions/result";

/**
 * Run a server action so it can never throw into the UI. A server action call is itself a network
 * request (browser → storefront server); if it fails — offline, the server restarting, a deploy
 * swapping action ids — the promise rejects instead of returning an `ActionResult`. This wraps the
 * call and turns that rejection into a normal, retryable failure the caller already knows how to
 * show.
 */
export function useActionRunner() {
    const t = useTranslations("errors");
    return useCallback(
        async <T extends { ok: boolean }>(call: () => Promise<T>): Promise<T> => {
            try {
                return await call();
            } catch {
                const offline = typeof navigator !== "undefined" && navigator.onLine === false;
                const failure: ActionFailure = {
                    ok: false,
                    error: t(offline ? "network" : "server"),
                    code: "E_NETWORK",
                    field: null,
                    retryable: true,
                };
                /** Every storefront action returns an `ActionResult`, whose failure branch this is. */
                return failure as unknown as T;
            }
        },
        [t],
    );
}
