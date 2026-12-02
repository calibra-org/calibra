import type { ComponentType, ReactNode, SVGProps } from "react";

import { cn } from "../lib/cn";

export interface EmptyStateProps {
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
    title?: ReactNode;
    description?: ReactNode;
    /**
     * At most one action, `secondary` `sm` (never primary: spec §5.1 (3)). Leave it out when the page
     * header already offers the same action — the one-line description points at the header instead.
     */
    action?: ReactNode;
    /** A drop zone (media, import): a dashed `border-input` frame at most 160px tall. Plain otherwise. */
    dropZone?: boolean;
    className?: string;
}

/**
 * Tier-3 empty-state primitive (spec §6.6). Use as the "settled with zero rows" body for list / grid /
 * picker surfaces. Quiet by design: a 20px muted icon with no disc, an optional title, one line of
 * copy, and at most one non-primary action, centred in whatever frame holds it (an empty table keeps
 * its card's full height and centres this block). No border unless it is a drop zone.
 *
 * `icon` should come from `#/icons` — passing the raw lucide import works but bypasses the
 * centralised icon module's RTL handling.
 */
export function EmptyState({ icon: Icon, title, description, action, dropZone = false, className }: EmptyStateProps) {
    return (
        <div
            data-slot="empty-state"
            className={cn(
                "flex flex-col items-center justify-center gap-2 px-4 py-10 text-center",
                dropZone && "min-h-40 rounded-lg border border-input border-dashed bg-inset py-6",
                className,
            )}
        >
            {Icon !== undefined && <Icon className="size-5 text-muted-foreground" aria-hidden="true" />}
            <div className="flex max-w-80 flex-col gap-0.5">
                {title !== undefined && <div className="font-medium text-body text-foreground">{title}</div>}
                {description !== undefined && <div className="text-muted-foreground text-ui">{description}</div>}
            </div>
            {action !== undefined && <div className="mt-1">{action}</div>}
        </div>
    );
}
EmptyState.displayName = "EmptyState";
