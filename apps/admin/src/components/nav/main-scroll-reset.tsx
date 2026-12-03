"use client";

import { useLayoutEffect, useRef } from "react";

import { usePathname } from "#/lib/i18n/navigation";

/**
 * Scrolls the shell's `<main>` back to the top when the page changes. The admin scrolls inside
 * `<main>`, not the window, and Next only resets the window on navigation, so without this a
 * sidebar link opened the next page as far down as the last one was scrolled.
 *
 * Only a new pathname counts: a tab, filter, sort or search change keeps its query-string page
 * where it is. Back / forward (popstate) is left alone too, so going back doesn't jump.
 */
export function MainScrollReset() {
    const marker = useRef<HTMLSpanElement>(null);
    const pathname = usePathname();
    const previous = useRef(pathname);
    const popped = useRef(false);

    useLayoutEffect(() => {
        const onPop = () => {
            popped.current = true;
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
    }, []);

    useLayoutEffect(() => {
        if (previous.current === pathname) return;
        previous.current = pathname;
        if (popped.current) {
            popped.current = false;
            return;
        }
        marker.current?.closest("main")?.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }, [pathname]);

    return <span ref={marker} hidden />;
}
