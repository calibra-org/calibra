"use client";

import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "./styles";

/**
 * A single disclosure on Base UI Collapsible: a full-width trigger row (icon, label, rotating
 * chevron) and a panel that animates its height like {@link Accordion} panels. The panel carries
 * its own bottom padding and a small side gutter, so its content never touches the container edge
 * and focus rings aren't clipped by the height animation. Controlled when `open` is passed.
 */
export function Collapsible({
    icon,
    label,
    open,
    onOpenChange,
    defaultOpen,
    children,
    className,
}: {
    icon?: ReactNode;
    label: ReactNode;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    defaultOpen?: boolean;
    children: ReactNode;
    className?: string;
}) {
    return (
        <BaseCollapsible.Root
            open={open}
            defaultOpen={defaultOpen}
            onOpenChange={(next) => onOpenChange?.(next)}
            className={className}
        >
            <BaseCollapsible.Trigger
                className={cn(
                    "group flex min-h-12 w-full items-center gap-2 rounded-control text-body font-medium text-foreground",
                    FOCUS_RING,
                )}
            >
                {icon}
                <span className="flex-1 text-start">{label}</span>
                <ChevronDown
                    aria-hidden="true"
                    className="size-4 text-muted-foreground transition-transform duration-200 group-data-panel-open:rotate-180"
                />
            </BaseCollapsible.Trigger>
            <BaseCollapsible.Panel className="-mx-2 h-(--collapsible-panel-height) overflow-hidden px-2 transition-[height,opacity] duration-250 ease-(--ease-out-expo) data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0">
                <div className="pt-1 pb-4">{children}</div>
            </BaseCollapsible.Panel>
        </BaseCollapsible.Root>
    );
}
