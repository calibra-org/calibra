"use client";

import { ScrollArea as BaseScrollArea } from "@base-ui/react/scroll-area";
import type { ComponentProps } from "react";

import { cn } from "../lib/cn";

const VERTICAL_CONTENT_STYLE = { minWidth: 0 } as const;

export interface ScrollAreaProps extends ComponentProps<typeof BaseScrollArea.Root> {
    /** Render a horizontal scrollbar in addition to the vertical one. Off by default. */
    horizontal?: boolean;
    /**
     * Tailwind class applied to the inner `<Viewport>`. Use this for `max-h-*` constraints, not
     * the root, so the scrollbar tracks the same height as the scrollable content.
     */
    viewportClassName?: string;
}

/**
 * Tame scrollable container built on Base UI's ScrollArea. The native browser scrollbar is
 * replaced with a slim 8px track that fades in on hover / while scrolling and fades out
 * otherwise. Vertical only by default; pass `horizontal` to opt into the X bar.
 *
 * @example
 *   <ScrollArea viewportClassName="max-h-[60dvh]">
 *     ...long content
 *   </ScrollArea>
 */
export function ScrollArea({ className, viewportClassName, horizontal = false, children, ...props }: ScrollAreaProps) {
    return (
        <BaseScrollArea.Root data-slot="scroll-area" className={cn("relative", className)} {...props}>
            <BaseScrollArea.Viewport
                data-slot="scroll-area-viewport"
                className={cn(
                    /**
                     * `max-h-[inherit]`: a `max-h-*` on the root (an indefinite height) would leave the
                     * viewport's `h-full` resolving to `auto`, so the content spilled past the root
                     * instead of scrolling. Inheriting the cap keeps a root-level `max-h-*` working.
                     */
                    "size-full max-h-[inherit] rounded-[inherit] outline-none transition-[color,box-shadow]",
                    "focus-visible:ring-2 focus-visible:ring-ring",
                    viewportClassName,
                )}
            >
                {/**
                 * `Content` reports the content's own size changes, so a group that collapses inside a
                 * box of fixed height drops the overflow (and the scrollbar) at once; the viewport alone
                 * only notices its own size. Vertical-only areas keep `min-width: 0` instead of Base UI's
                 * `fit-content`, so long rows still truncate instead of scrolling sideways.
                 */}
                <BaseScrollArea.Content style={horizontal ? undefined : VERTICAL_CONTENT_STYLE}>
                    {children}
                </BaseScrollArea.Content>
            </BaseScrollArea.Viewport>
            <ScrollAreaScrollbar orientation="vertical" />
            {horizontal && <ScrollAreaScrollbar orientation="horizontal" />}
            <BaseScrollArea.Corner className="bg-transparent" />
        </BaseScrollArea.Root>
    );
}
ScrollArea.displayName = "ScrollArea";

interface ScrollbarProps extends ComponentProps<typeof BaseScrollArea.Scrollbar> {
    orientation?: "vertical" | "horizontal";
}

/**
 * Slim auto-hiding scrollbar. Stays invisible at rest, fades in on hover anywhere inside the
 * viewport, and fully opaque while scrolling. The thumb is the strong-border step (`bg-border-strong`,
 * `bg-input` on hover), so it reads in both themes without leaning on a brand colour.
 */
export function ScrollAreaScrollbar({ className, orientation = "vertical", ...props }: ScrollbarProps) {
    return (
        <BaseScrollArea.Scrollbar
            data-slot="scroll-area-scrollbar"
            orientation={orientation}
            className={cn(
                "flex touch-none select-none p-[2px] opacity-0 transition-[opacity] delay-300 duration-150 ease-out",
                "data-[hovering]:opacity-100 data-[scrolling]:opacity-100",
                "data-[hovering]:delay-0 data-[scrolling]:delay-0",
                "data-[hovering]:duration-75 data-[scrolling]:duration-75",
                orientation === "vertical" && "h-full w-2",
                orientation === "horizontal" && "h-2 w-full flex-col",
                className,
            )}
            {...props}
        >
            <BaseScrollArea.Thumb
                data-slot="scroll-area-thumb"
                className={cn("relative flex-1 rounded-full bg-border-strong transition-colors", "hover:bg-input")}
            />
        </BaseScrollArea.Scrollbar>
    );
}
ScrollAreaScrollbar.displayName = "ScrollAreaScrollbar";
