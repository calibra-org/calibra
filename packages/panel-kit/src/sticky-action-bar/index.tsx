"use client";

import { cn } from "@calibra/shared";
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

import { useEnterAnimatedOpen } from "../lib/motion";

export interface StickyActionBarProps {
    /** When true, the bar slides up into view from below the viewport edge. */
    open: boolean;
    /** Bar contents — typically a leading label cluster and a trailing button cluster. */
    children: ReactNode;
    /** Optional accessible label for the floating region. Defaults to "Selection actions". */
    ariaLabel?: string;
    /** Optional className override for the inner pill — the outer positioning shell stays fixed. */
    className?: string;
    /**
     * Tailwind z-class for the floating shell. Defaults to the sticky layer (`z-(--z-sticky)`) — below
     * sheets, dialogs, popovers and toasts, so any overlay opening over the bar wins the layering fight.
     */
    z?: string;
}

const SCROLL_CONTAINER_SELECTOR = "main";
/**
 * Opt-in marker for a narrower content column inside the scroll container (e.g. a settings form beside
 * a tab rail). When present, floating bars centre on it instead of on the whole scroll container.
 */
const CONTENT_COLUMN_SELECTOR = "[data-action-bar-column]";
const RESERVED_SPACE = "5rem";
const COUNT_ATTRIBUTE = "data-sticky-action-bars";

/**
 * Reserve room for a floating bar at the end of the page's scroll container for as long as a bar is
 * mounted — not only while it is open. Toggling the padding with `open` changed the scroll height on
 * every show / hide, so content near the bottom jumped (or crawled, while the padding tweened). A
 * counter on the element lets several bars on one page share one reservation.
 */
export function useReservedScrollSpace() {
    useEffect(() => {
        const main = document.querySelector(SCROLL_CONTAINER_SELECTOR);
        if (!(main instanceof HTMLElement)) return;
        const count = Number(main.getAttribute(COUNT_ATTRIBUTE) ?? "0") + 1;
        main.setAttribute(COUNT_ATTRIBUTE, String(count));
        if (count === 1) main.style.paddingBottom = RESERVED_SPACE;
        return () => {
            const remaining = Number(main.getAttribute(COUNT_ATTRIBUTE) ?? "1") - 1;
            if (remaining > 0) {
                main.setAttribute(COUNT_ATTRIBUTE, String(remaining));
                return;
            }
            main.removeAttribute(COUNT_ATTRIBUTE);
            main.style.paddingBottom = "";
        };
    }, []);
}

/**
 * Horizontal insets that line a viewport-fixed shell up with the page's scroll container, so a bar
 * centres on the content column rather than on the viewport (which includes the app sidebar). A layout
 * can narrow the target by marking its column with `data-action-bar-column`. Tracks container resizes
 * (sidebar collapse, window resize); stays full-width when there is no container.
 */
export function useScrollContainerInsets(): CSSProperties | undefined {
    const [insets, setInsets] = useState<CSSProperties>();
    useEffect(() => {
        const main = document.querySelector(CONTENT_COLUMN_SELECTOR) ?? document.querySelector(SCROLL_CONTAINER_SELECTOR);
        if (!(main instanceof HTMLElement)) return;
        const measure = () => {
            const box = main.getBoundingClientRect();
            setInsets({ left: box.left, right: Math.max(0, document.documentElement.clientWidth - box.right) });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(main);
        window.addEventListener("resize", measure);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, []);
    return insets;
}

/**
 * Show / hide motion shared by the floating bottom bars (this one and the admin data-table bulk bar),
 * driven by `data-state="open|closed"`. Slides + fades on the individual `translate` property —
 * Tailwind v4's `translate-y-*` writes `translate`, not `transform`, so a `transition-[…transform]`
 * list would snap the slide and leave only the fade. Exit is quicker than enter; being a plain CSS
 * transition, a re-open mid-exit reverses from where it is. Reduced motion drops it.
 */
export const FLOATING_BAR_MOTION_CLASS = cn(
    "transition-[opacity,translate] duration-(--duration-regular) ease-out motion-reduce:transition-none",
    "data-[state=open]:translate-y-0 data-[state=open]:opacity-100",
    "data-[state=closed]:pointer-events-none data-[state=closed]:translate-y-4 data-[state=closed]:opacity-0 data-[state=closed]:duration-(--duration-quick)",
);

/**
 * Tier-3 floating action surface. Pins to the bottom-center of the page's content column (the scroll
 * container, so the app sidebar never pulls it off-centre), slides up + fades
 * in when `open` flips to true, and stays out of the page's normal flow so the underlying scroll
 * position never jumps when it appears.
 *
 * The bar stays mounted while closed so its exit animation plays, but turns `inert`, so its hidden
 * buttons leave the tab order. While mounted it reserves bottom padding on the page's scroll
 * container (the `<main>` element of the authenticated layout), so the last row of content stays
 * reachable above the pill without the page shifting on show / hide.
 *
 * For the standard "X selected / Cancel / Delete" pattern use {@link BulkSelectionBar} which
 * wraps this with the shared count badge + button cluster.
 */
export function StickyActionBar({
    open,
    children,
    ariaLabel = "Selection actions",
    className,
    z = "z-(--z-sticky)",
}: StickyActionBarProps) {
    useReservedScrollSpace();
    /** A bar that mounts already open starts closed for one frame so it still slides in. */
    const visible = useEnterAnimatedOpen(open) === true;
    const insets = useScrollContainerInsets();

    return (
        <div
            data-slot="sticky-action-bar"
            aria-hidden={!open}
            inert={!open}
            style={insets}
            className={cn("pointer-events-none fixed inset-x-0 bottom-0 flex justify-center px-4 pb-6", z)}
        >
            <section
                aria-label={ariaLabel}
                data-state={visible ? "open" : "closed"}
                className={cn("max-w-full data-[state=open]:pointer-events-auto", FLOATING_BAR_MOTION_CLASS)}
            >
                <div
                    className={cn(
                        "flex items-center gap-3 rounded-full border border-border bg-popover/95 px-3 py-1.5 text-sm shadow-xl backdrop-blur-sm",
                        className,
                    )}
                >
                    {children}
                </div>
            </section>
        </div>
    );
}
StickyActionBar.displayName = "StickyActionBar";
