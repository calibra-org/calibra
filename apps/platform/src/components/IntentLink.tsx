"use client";

import { type ComponentProps, useState } from "react";

import { Link } from "#/lib/i18n/navigation";

type IntentLinkProps = ComponentProps<typeof Link> & {
    /** Runs once, on the first sign of intent (pointer over, focus, touch): warm the destination's data. */
    onIntent?: () => void;
};

/**
 * A `Link` that prefetches on intent instead of on sight. Every console route is dynamic (the
 * layout reads cookies), so each prefetch is a request the server renders; prefetching every
 * sidebar link as it scrolls into view on every hard load sent twice as many prefetch requests,
 * for links that were mostly never clicked. Pointing at, focusing or touching a link turns Next's
 * default prefetch on (`prefetch={null}`), which still lands before the click: a pointer rests on
 * a link for 100 ms or more before it presses it.
 */
export function IntentLink({ onIntent, onPointerEnter, onFocus, onTouchStart, ...props }: IntentLinkProps) {
    const [intent, setIntent] = useState(false);
    const arm = () => {
        if (intent) return;
        setIntent(true);
        onIntent?.();
    };
    return (
        <Link
            {...props}
            prefetch={intent ? null : false}
            onPointerEnter={(event) => {
                arm();
                onPointerEnter?.(event);
            }}
            onFocus={(event) => {
                arm();
                onFocus?.(event);
            }}
            onTouchStart={(event) => {
                arm();
                onTouchStart?.(event);
            }}
        />
    );
}
