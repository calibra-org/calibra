/**
 * What tapping a tab does, iOS tab-bar style (pure; tested in `touch.test.ts`):
 *
 * - a tab whose section you are not in → `navigate` (the link's own behaviour);
 * - the active tab while deep inside its section (`/account/orders` under Account) → `navigate`
 *   to the tab's root, the way a re-tapped iOS tab pops its stack;
 * - the active tab at its root → `scroll-top` (the link's navigation is cancelled).
 */
export type TabTapAction = "navigate" | "scroll-top";

/** Whether `pathname` is `base` or below it. */
export function isUnder(pathname: string, base: string): boolean {
    if (base === "/") return pathname === "/";
    return pathname === base || pathname.startsWith(`${base}/`);
}

export function tabTapAction(state: { active: boolean; atRoot: boolean }): TabTapAction {
    return state.active && state.atRoot ? "scroll-top" : "navigate";
}

/**
 * `aria-current` for a tab: `page` on the tab's own root page, `true` anywhere else in its section
 * (the tab is the current location's section, not the page itself), nothing outside it.
 */
export function tabAriaCurrent(state: { active: boolean; atRoot: boolean }): "page" | "true" | undefined {
    if (!state.active) return undefined;
    return state.atRoot ? "page" : "true";
}

/** The window's scroll behaviour for a programmatic scroll: instant under reduced motion. */
export function scrollBehavior(reducedMotion: boolean): ScrollBehavior {
    return reducedMotion ? "auto" : "smooth";
}
