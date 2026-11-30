"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

/**
 * A short explanation on Base UI Tooltip, shown on hover and keyboard focus of `trigger` (rendered
 * through Base UI's `render`, so it keeps its own markup — give it an accessible name). For content
 * a touch shopper must be able to open, use `Popover` instead; a tooltip only adds detail to
 * something already readable on screen.
 */
export function Tooltip({
    trigger,
    children,
    side = "top",
    className,
}: {
    trigger: ReactElement;
    children: ReactNode;
    side?: "top" | "bottom" | "inline-start" | "inline-end";
    className?: string;
}) {
    return (
        <BaseTooltip.Provider delay={150}>
            <BaseTooltip.Root>
                <BaseTooltip.Trigger render={trigger} />
                <BaseTooltip.Portal>
                    <BaseTooltip.Positioner side={side} sideOffset={6} className="z-overlay">
                        <BaseTooltip.Popup
                            className={cn(
                                "max-w-64 rounded-control bg-foreground px-2.5 py-1.5 text-body-sm text-surface shadow-popover outline-none motion-popover",
                                className,
                            )}
                        >
                            {children}
                        </BaseTooltip.Popup>
                    </BaseTooltip.Positioner>
                </BaseTooltip.Portal>
            </BaseTooltip.Root>
        </BaseTooltip.Provider>
    );
}
