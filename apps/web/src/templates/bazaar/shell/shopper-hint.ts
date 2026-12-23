import { RECENT_STORAGE_KEY } from "#/lib/recently-viewed";

/**
 * What this browser remembers about its last page view, so a cached page (the same for everyone) can
 * reserve the right space for the shopper's own parts before their data streams in. Hints only: a
 * wrong one costs one small redraw, never a wrong action, and nothing personal is stored.
 *
 * - {@link SIGNED_IN_KEY} → `<html data-shopper>`: the desktop header draws the account menu's button
 *   instead of the wider "sign in" one.
 * - {@link RECENT_RAIL_KEY} → `<html data-viewed>`: the recently viewed rail holds its place.
 */
export const SIGNED_IN_KEY = "raayti.signed_in";
export const RECENT_RAIL_KEY = "raayti.recent_rail";

const MARK = { [SIGNED_IN_KEY]: "data-shopper", [RECENT_RAIL_KEY]: "data-viewed" } as const;

/** Remember one hint: on `<html>` for the pages opened from this one, and for the next page load (best effort). */
export function rememberHint(key: keyof typeof MARK, on: boolean): void {
    document.documentElement.toggleAttribute(MARK[key], on);
    try {
        if ((window.localStorage.getItem(key) === "1") === on) return;
        if (on) window.localStorage.setItem(key, "1");
        else window.localStorage.removeItem(key);
    } catch {
        /** Without storage every page load starts from the guest's layout. */
    }
}

/**
 * The inline head script that marks `<html>` from the hints before first paint. A guest's own list
 * counts too (two products: the product page leaves out the one on screen). Fixed text, no input.
 */
export function shopperHintScript(): string {
    const [signedIn, rail, recent] = [SIGNED_IN_KEY, RECENT_RAIL_KEY, RECENT_STORAGE_KEY].map((key) => JSON.stringify(key));
    return `try{var s=localStorage,d=document.documentElement;if(s.getItem(${signedIn})==="1")d.setAttribute("data-shopper","");var v=JSON.parse(s.getItem(${recent})||"[]");if(s.getItem(${rail})==="1"||Array.isArray(v)&&v.length>1)d.setAttribute("data-viewed","")}catch(e){}`;
}
