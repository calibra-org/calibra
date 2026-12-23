"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { useCart } from "#/lib/client/use-cart";
import { useHydrated } from "#/lib/client/use-hydrated";

import { CART_LINES_HINT, type CountHint, countHintScript, countTokens, rememberCount, rememberedCount } from "./count-hint";

/**
 * Sizes the skeleton it sits in (its parent, which needs `suppressHydrationWarning`) from a remembered
 * count, before anything is painted: an inline script on a page load, a layout effect on a client
 * navigation. `known` is the count itself when the browser already has it (0 clears the attribute);
 * with nothing known the parent keeps its default. `hide` hides a shell part while the count is over
 * 0, as the finished page does. Draws nothing.
 */
export function CountHintMark({ hint, known, hide }: { hint: CountHint; known?: number; hide?: "bottom-nav" }) {
    const mark = useRef<HTMLSpanElement>(null);
    const rendered = useHydrated();
    useLayoutEffect(() => {
        const element = mark.current;
        const root = element?.parentElement;
        if (!rendered || !element || !root) return;
        const count = known ?? rememberedCount(hint);
        if (count === undefined) return;
        if (count > 0) root.setAttribute(hint.attribute, countTokens(hint, count));
        else root.removeAttribute(hint.attribute);
        element.toggleAttribute("data-shell-hide", false);
        if (hide && count > 0) element.setAttribute("data-shell-hide", hide);
        return () => element.removeAttribute("data-shell-hide");
    }, [rendered, known, hint, hide]);
    return (
        <>
            <span ref={mark} hidden suppressHydrationWarning />
            {rendered ? null : (
                /* oxlint-disable-next-line react/no-danger -- a fixed script (no input): sizes the skeleton before first paint (`count-hint.ts`) */
                <script dangerouslySetInnerHTML={{ __html: countHintScript(hint, hide) }} />
            )}
        </>
    );
}

/** Remember how many rows this page ended up with, for its next skeleton. Draws nothing. */
export function RememberCount({ hint, count }: { hint: CountHint; count: number }) {
    useEffect(() => rememberCount(hint, count), [hint, count]);
    return null;
}

/** The cart skeleton's mark: the lines of the cart in the query cache, else the remembered number. */
export function CartLinesMark() {
    return <CountHintMark hint={CART_LINES_HINT} known={useCart().cart?.items.length} hide="bottom-nav" />;
}
