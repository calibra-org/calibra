"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

/**
 * A short hint on hover / keyboard focus, on Base UI Tooltip ("sign in to vote", "this is your
 * review"). `trigger` is rendered through Base UI's `render`, so it keeps its own markup — give it a
 * focusable element. A tooltip is a supplement, never the only place a message lives: touch screens
 * don't hover, so anything the shopper must know also needs visible text or an `aria-*` label.
 * `content: null` renders the trigger alone.
 */
export function Tooltip({
    content,
    children,
    side = "top",
    className,
}: {
    content: ReactNode | null;
    children: ReactElement;
    side?: "top" | "bottom" | "inline-start" | "inline-end";
    className?: string;
}) {
    if (content === null) return children;
    return (
        <BaseTooltip.Root>
            <BaseTooltip.Trigger render={children} delay={250} />
            <BaseTooltip.Portal>
                <BaseTooltip.Positioner side={side} sideOffset={6} className="z-overlay">
                    <BaseTooltip.Popup
                        className={cn(
                            "max-w-64 rounded-control bg-toast px-2.5 py-1.5 text-caption text-toast-foreground shadow-popover motion-popover",
                            className,
                        )}
                    >
                        {content}
                    </BaseTooltip.Popup>
                </BaseTooltip.Positioner>
            </BaseTooltip.Portal>
        </BaseTooltip.Root>
    );
}
