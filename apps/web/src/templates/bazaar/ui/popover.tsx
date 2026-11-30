"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import type { ReactElement, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

/**
 * An anchored popover on Base UI Popover (added-to-cart, account menu, info bubbles). `trigger` is
 * rendered through Base UI's `render`, so it keeps its own markup. `openOnHover` opens on pointer
 * hover too (with a short delay) while staying keyboard- and touch-operable.
 */
export function Popover({
    open,
    onOpenChange,
    trigger,
    children,
    side = "bottom",
    align = "end",
    sideOffset = 8,
    openOnHover = false,
    title,
    className,
}: {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    trigger: ReactElement;
    children: ReactNode;
    side?: "top" | "bottom" | "inline-start" | "inline-end";
    align?: "start" | "center" | "end";
    sideOffset?: number;
    openOnHover?: boolean;
    /** Accessible title (visually hidden). */
    title?: string;
    className?: string;
}) {
    return (
        <BasePopover.Root open={open} onOpenChange={(next) => onOpenChange?.(next)}>
            <BasePopover.Trigger render={trigger} openOnHover={openOnHover} delay={120} />
            <BasePopover.Portal>
                <BasePopover.Positioner side={side} align={align} sideOffset={sideOffset} className="z-overlay">
                    <BasePopover.Popup
                        className={cn(
                            "origin-(--transform-origin) rounded-tile border border-divider bg-surface text-foreground shadow-popover outline-none",
                            "transition-[opacity,scale] duration-150 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0",
                            className,
                        )}
                    >
                        {title ? <BasePopover.Title className="sr-only">{title}</BasePopover.Title> : null}
                        {children}
                    </BasePopover.Popup>
                </BasePopover.Positioner>
            </BasePopover.Portal>
        </BasePopover.Root>
    );
}
