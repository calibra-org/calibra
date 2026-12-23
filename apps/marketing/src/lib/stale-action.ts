/** The sessionStorage key holding when this tab last reloaded for a stale action. */
export const STALE_ACTION_RELOAD_KEY = "mk-stale-action-reload";

/** A second stale action within this window shows the error page instead of reloading again. */
export const STALE_ACTION_RELOAD_WINDOW_MS = 60_000;

/**
 * Whether `error` is Next's "Server Action not found": a page from an older image posted a
 * sign-up step to an action id the running container does not have (a tab left open across a deploy, or a
 * document the browser kept). Matched by name, not with `unstable_isUnrecognizedActionError`, so
 * the error chunks, which load on every page, import nothing from `next/navigation`.
 */
export function isStaleActionError(error: unknown): boolean {
    return error instanceof Error && error.name === "UnrecognizedActionError";
}

/**
 * Reloads the page once when `error` is a stale action, so the visitor gets the current document
 * (a reload revalidates it past the edge cache) and can send the form again, instead of an error
 * page with a retry that would post the same unknown id. Returns whether it reloaded. Loop-safe: a
 * second stale action within a minute, or no sessionStorage, leaves the error page in place.
 */
export function reloadOnceIfStaleAction(
    error: unknown,
    storage: () => Pick<Storage, "getItem" | "setItem"> | undefined = () => globalThis.sessionStorage,
    reload: () => void = () => globalThis.location.reload(),
    // oxlint-disable-next-line raayti/no-render-clock -- only called from the error boundaries' useEffect, never during a render
    now: number = Date.now(),
): boolean {
    if (!isStaleActionError(error)) return false;
    try {
        /** Read inside the try: the getter itself throws where site storage is blocked. */
        const store = storage();
        if (!store) return false;
        const last = Number(store.getItem(STALE_ACTION_RELOAD_KEY));
        if (last && now - last < STALE_ACTION_RELOAD_WINDOW_MS) return false;
        store.setItem(STALE_ACTION_RELOAD_KEY, String(now));
    } catch {
        return false;
    }
    reload();
    return true;
}
