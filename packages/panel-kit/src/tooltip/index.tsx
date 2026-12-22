"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { type ComponentProps, type MouseEvent, useRef, useState } from "react";

import { cn } from "../lib/cn";
import { FLOATING_LAYER_CLASS, FLOATING_MOTION_CLASS } from "../lib/floating";

export function TooltipProvider(props: ComponentProps<typeof BaseTooltip.Provider>) {
    return <BaseTooltip.Provider delay={150} {...props} />;
}
TooltipProvider.displayName = "TooltipProvider";

export function Tooltip(props: ComponentProps<typeof BaseTooltip.Root>) {
    return <BaseTooltip.Root {...props} />;
}
Tooltip.displayName = "Tooltip";

type TooltipOpenChange = NonNullable<ComponentProps<typeof BaseTooltip.Root>["onOpenChange"]>;

/**
 * Open state for a tooltip that a tap opens too: spread `open` / `onOpenChange` on {@link Tooltip} and
 * call `openFrom` in the trigger's `onClick`. A finger never hovers, so the mouse events a phone makes
 * up after a tap do not close what the tap opened; a press elsewhere or Escape does.
 */
export function useTapTooltip() {
    const [open, setOpen] = useState(false);
    const tapped = useRef(false);
    const onOpenChange: TooltipOpenChange = (next, details) => {
        if (!next && tapped.current && details.reason === "trigger-hover") return;
        if (!next) tapped.current = false;
        setOpen(next);
    };
    const openFrom = (event: MouseEvent) => {
        tapped.current = (event.nativeEvent as PointerEvent).pointerType === "touch";
        setOpen(true);
    };
    return { open, onOpenChange, openFrom };
}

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
                        "rounded-md bg-foreground px-2 py-1 text-background text-meta shadow-popover dark:border dark:border-border dark:bg-popover dark:text-popover-foreground",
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
