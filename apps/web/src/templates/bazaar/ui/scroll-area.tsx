"use client";

import { ScrollArea as BaseScrollArea } from "@base-ui/react/scroll-area";
import type { ReactNode, Ref } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import {
    SCROLL_THUMB_CLASS,
    scrollbarClasses,
    scrollViewportClasses,
    type ScrollAreaOrientation,
    type ScrollbarSize,
} from "./styles";

/**
 * A scroll region with the template's own scrollbar, on Base UI ScrollArea: a thin, token-coloured
 * thumb that overlays the content (no layout width, no native arrow buttons), appears while the
 * pointer is over the region or it scrolls, and fades away after. Native scrolling underneath, so
 * wheel, touch, keyboard and RTL behave as the platform does.
 *
 * Give the root a bounded size (`className`: a height, or `min-h-0 flex-1` in a flex column).
 * `fade` dissolves the content toward an edge while more lies that way. `focusable={false}` drops
 * the viewport's own tab stop when everything inside is focusable anyway (a menu of links). One
 * axis per area (`orientation`); the other axis is clipped.
 */
export function ScrollArea({
    children,
    className,
    viewportClassName,
    contentClassName,
    orientation = "vertical",
    size = "sm",
    fade = false,
    focusable = true,
    viewportRef,
    label,
}: {
    children: ReactNode;
    className?: string;
    viewportClassName?: string;
    contentClassName?: string;
    orientation?: ScrollAreaOrientation;
    size?: ScrollbarSize;
    fade?: boolean;
    focusable?: boolean;
    viewportRef?: Ref<HTMLDivElement>;
    /** Accessible name for the scrollable region (when it is a keyboard stop). */
    label?: string;
}) {
    return (
        <BaseScrollArea.Root className={cn("relative min-h-0 overflow-hidden", className)}>
            <BaseScrollArea.Viewport
                ref={viewportRef}
                aria-label={label}
                {...(focusable ? {} : { tabIndex: -1 })}
                className={scrollViewportClasses({ orientation, fade, className: viewportClassName })}
            >
                <BaseScrollArea.Content className={cn(orientation === "horizontal" ? "h-full" : "min-w-0!", contentClassName)}>
                    {children}
                </BaseScrollArea.Content>
            </BaseScrollArea.Viewport>
            <BaseScrollArea.Scrollbar orientation={orientation} className={scrollbarClasses({ orientation, size })}>
                <BaseScrollArea.Thumb className={SCROLL_THUMB_CLASS} />
            </BaseScrollArea.Scrollbar>
        </BaseScrollArea.Root>
    );
}
