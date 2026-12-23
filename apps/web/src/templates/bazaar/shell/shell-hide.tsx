"use client";

import { useLayoutEffect, useRef } from "react";

/** Shell parts a page can hide while it is mounted. */
export type ShellPart = "mobile-header" | "bottom-nav" | "footer" | "mobile-footer";

/**
 * Hide shell parts for the current page — pure CSS, so it is correct in the server HTML (no flash):
 * the shell parts check `:has([data-shell-hide~="…"])` on `<body>`. The PDP hides the mobile header
 * (it renders its own toolbar) and the bottom nav (its sticky buy bar owns the bottom); the cart
 * hides the bottom nav for its checkout bar. `mobile-footer` drops the marketing footer below `lg`
 * only, for app-like phone screens (the account area, the cart, the category browser). A page's
 * skeleton renders the same marks as the page.
 *
 * The mark comes off when its page leaves the screen. Next keeps the pages a shopper came from in
 * the document (`<Activity mode="hidden">`), so without this a visited product page went on hiding
 * the header of every page after it. React runs a hidden page's layout effect cleanup before paint
 * and the effect again when the page returns, so the shell and the page always change together.
 *
 * ```tsx
 * <ShellHide parts={["bottom-nav"]} />
 * ```
 */
export function ShellHide({ parts }: { parts: ShellPart[] }) {
    const ref = useRef<HTMLSpanElement>(null);
    const value = parts.join(" ");
    useLayoutEffect(() => {
        const mark = ref.current;
        mark?.setAttribute("data-shell-hide", value);
        return () => mark?.removeAttribute("data-shell-hide");
    }, [value]);
    return <span ref={ref} hidden data-shell-hide={value} />;
}
