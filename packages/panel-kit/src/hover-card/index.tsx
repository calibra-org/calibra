"use client";

import { PreviewCard as BasePreviewCard } from "@base-ui/react/preview-card";
import { cn } from "@calibra/shared";
import type { ComponentProps } from "react";

import { FLOATING_LAYER_CLASS, FLOATING_MOTION_CLASS } from "../lib/floating";

export function HoverCard(props: ComponentProps<typeof BasePreviewCard.Root>) {
    return <BasePreviewCard.Root {...props} />;
}
HoverCard.displayName = "HoverCard";

export function HoverCardTrigger(props: ComponentProps<typeof BasePreviewCard.Trigger>) {
    return <BasePreviewCard.Trigger {...props} />;
}
HoverCardTrigger.displayName = "HoverCardTrigger";

export interface HoverCardContentProps extends ComponentProps<typeof BasePreviewCard.Popup> {
    sideOffset?: number;
    align?: "start" | "end" | "center";
}

/** Hover-only floating card for inline previews (e.g. truncated tag lists, image thumbnails). */
export function HoverCardContent({ className, sideOffset = 6, align = "center", ...props }: HoverCardContentProps) {
    return (
        <BasePreviewCard.Portal>
            <BasePreviewCard.Positioner sideOffset={sideOffset} align={align} className={FLOATING_LAYER_CLASS}>
                <BasePreviewCard.Popup
                    data-slot="hover-card-content"
                    className={cn(
                        "min-w-56 rounded-md border border-border bg-popover p-3 text-popover-foreground text-sm shadow-popover outline-none",
                        FLOATING_MOTION_CLASS,
                        className,
                    )}
                    {...props}
                />
            </BasePreviewCard.Positioner>
        </BasePreviewCard.Portal>
    );
}
HoverCardContent.displayName = "HoverCardContent";
