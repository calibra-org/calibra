"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { FOCUS_RING } from "./styles";

/**
 * "+N more" for a capped list, on Base UI's Collapsible: the hidden rest is in the server HTML
 * (`hidden="until-found"`, so find-in-page and crawlers reach it and it opens itself on a match),
 * the trigger carries `aria-expanded` / `aria-controls`, and it reads "show less" once open.
 * `children` is the rest of the list, rendered where the panel sits.
 */
export function CollapsibleMore({
    children,
    moreLabel,
    lessLabel,
    className,
    panelClassName,
}: {
    children: ReactNode;
    moreLabel: string;
    lessLabel: string;
    className?: string;
    panelClassName?: string;
}) {
    return (
        <Collapsible.Root className={cn("flex flex-col", className)}>
            <Collapsible.Panel hiddenUntilFound className={panelClassName}>
                {children}
            </Collapsible.Panel>
            <Collapsible.Trigger
                className={cn(
                    "group inline-flex items-center gap-1 self-start rounded-control py-1 text-body-sm font-bold text-accent-ink",
                    FOCUS_RING,
                )}
            >
                <span className="group-data-panel-open:hidden">{moreLabel}</span>
                <span className="hidden group-data-panel-open:inline">{lessLabel}</span>
                <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-panel-open:rotate-180" />
            </Collapsible.Trigger>
        </Collapsible.Root>
    );
}
