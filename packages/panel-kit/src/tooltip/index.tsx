"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { cn } from "@calibra/shared";
import type { ComponentProps } from "react";

import { FLOATING_LAYER_CLASS, FLOATING_MOTION_CLASS } from "../lib/floating";

export function TooltipProvider(props: ComponentProps<typeof BaseTooltip.Provider>) {
    return <BaseTooltip.Provider delay={150} {...props} />;
}
TooltipProvider.displayName = "TooltipProvider";

export function Tooltip(props: ComponentProps<typeof BaseTooltip.Root>) {
    return <BaseTooltip.Root {...props} />;
}
Tooltip.displayName = "Tooltip";

export function TooltipTrigger(props: ComponentProps<typeof BaseTooltip.Trigger>) {
    return <BaseTooltip.Trigger {...props} />;
}
TooltipTrigger.displayName = "TooltipTrigger";

export function TooltipContent({
    className,
    sideOffset = 6,
    children,
    ...props
}: ComponentProps<typeof BaseTooltip.Popup> & { sideOffset?: number }) {
    return (
        <BaseTooltip.Portal>
            <BaseTooltip.Positioner sideOffset={sideOffset} className={FLOATING_LAYER_CLASS}>
                <BaseTooltip.Popup
                    data-slot="tooltip-content"
                    className={cn(
                        "rounded-md bg-foreground px-2 py-1 text-background text-xs shadow-popover dark:border dark:border-border dark:bg-popover dark:text-popover-foreground",
                        FLOATING_MOTION_CLASS,
                        className,
                    )}
                    {...props}
                >
                    {children}
                </BaseTooltip.Popup>
            </BaseTooltip.Positioner>
        </BaseTooltip.Portal>
    );
}
TooltipContent.displayName = "TooltipContent";
