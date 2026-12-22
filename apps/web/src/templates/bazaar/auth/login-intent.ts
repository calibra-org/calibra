"use client";

import { useSyncExternalStore } from "react";

import { routes } from "#/lib/routes";
import { nextFromSearch } from "#/lib/safe-next";

/** What the shopper was doing when they were asked to sign in. */
export type LoginIntent = "checkout" | "lists" | "default";

/** The intent behind a post-login destination: finishing an order, keeping a favourite, or neither. Pure. */
export function loginIntent(next: string): LoginIntent {
    const path = next.split(/[?#]/)[0] ?? "";
    const under = (root: string) => path === root || path.startsWith(`${root}/`);
    if (under(routes.checkout.start.generate())) return "checkout";
    if (under(routes.account.lists.generate())) return "lists";
    return "default";
}

const subscribe = (notify: () => void) => {
    window.addEventListener("popstate", notify);
    return () => window.removeEventListener("popstate", notify);
};

/**
 * The page's own intent, read from `?next=` in the browser so the sign-in page stays in the cached
 * shell: the server and the hydrating render draw the default copy, in the same boxes.
 */
export function useLoginIntent(): LoginIntent {
    return useSyncExternalStore(
        subscribe,
        () => loginIntent(nextFromSearch(window.location.search)),
        () => "default",
    );
}
