"use client";

import { useState } from "react";

/**
 * Ends the editor session from the shop ("Exit edit mode"): `DELETE /api/editor/session` through
 * the editor BFF (same-origin, `x-composer: 1`), which revokes the session at the API and clears the
 * httpOnly cookie, then reloads the page as a shopper. Releases nothing else: a lock left by a
 * closed editor tab lapses on its own within a minute.
 */
export function ExitEditingButton({ label, busyLabel, failedLabel }: { label: string; busyLabel: string; failedLabel: string }) {
    const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
    const exit = async () => {
        setState("busy");
        try {
            const res = await fetch("/api/editor/session", {
                method: "DELETE",
                headers: { "x-composer": "1" },
                credentials: "same-origin",
                cache: "no-store",
            });
            if (res.ok || res.status === 401) {
                window.location.reload();
                return;
            }
        } catch {
            /** Network failure: keep the bar and say so. */
        }
        setState("failed");
    };
    return (
        <button
            type="button"
            onClick={() => void exit()}
            disabled={state === "busy"}
            aria-live="polite"
            data-testid="composer-exit-editing"
            className="pressable inline-flex h-8 items-center rounded-control border border-accent/40 bg-surface px-3 text-body-sm font-medium text-accent-ink disabled:opacity-60"
        >
            {state === "busy" ? busyLabel : state === "failed" ? failedLabel : label}
        </button>
    );
}
