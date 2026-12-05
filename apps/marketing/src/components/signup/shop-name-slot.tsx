"use client";

import { createContext, useContext, useEffect, useState } from "react";

/** The shop name the visitor just submitted, provided by the signup island around the building screen. */
export const ShopNameContext = createContext("");

/** How long the name takes to type itself into the brand cell. */
const TYPE_MS = 700;

/**
 * The building screen's brand cell (PLAN P9.2 «Building»): the hero's empty dashboard is rendered on
 * the server, and this slot inside it types the visitor's shop name in, one character at a time over
 * 700ms, behind a caret. Under reduced motion the name is simply there.
 */
export function ShopNameSlot({ fallback }: { fallback: string }) {
    const name = useContext(ShopNameContext) || fallback;
    const letters = Array.from(name);
    /**
     * The building screen only ever renders on the client (after «ساخت فروشگاه»), so the first
     * render can already know the motion preference: an empty cell to type into, or the whole name.
     */
    const [typing] = useState(
        () => typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    const [shown, setShown] = useState(typing ? 0 : letters.length);

    useEffect(() => {
        if (!typing) return;
        const step = Math.max(24, TYPE_MS / Math.max(1, letters.length));
        const timer = window.setInterval(() => {
            setShown((value) => {
                if (value + 1 >= letters.length) window.clearInterval(timer);
                return Math.min(letters.length, value + 1);
            });
        }, step);
        return () => window.clearInterval(timer);
    }, [typing, letters.length]);

    return (
        <>
            {letters.slice(0, shown).join("")}
            <span aria-hidden className="mk-signup-caret" data-done={shown >= letters.length ? "" : undefined} />
        </>
    );
}
