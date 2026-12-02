"use client";

import { type ComponentProps, useState } from "react";

import { Link } from "#/lib/i18n/navigation";

type IntentLinkProps = ComponentProps<typeof Link> & {
    /** Runs once, on the first sign of intent (pointer over, focus, touch): warm the destination's data. */
    onIntent?: () => void;
};

/**
 * A `Link` that prefetches on intent instead of on sight. Every admin route has a `loading.tsx`,
 * so a prefetch renders the destination's layouts on the server; the sidebar alone holds about 25
 * links, and prefetching them all as they scroll into view on every hard load competed with the
 * page's own data for the server and, on a slow link, for the network. Pointing at, focusing or
 * touching a link turns Next's default prefetch on (`prefetch={null}`), which still lands well
 * before the click: a pointer rests on a link for 100 ms or more before it presses it.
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
