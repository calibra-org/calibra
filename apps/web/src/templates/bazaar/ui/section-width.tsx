import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

import { sectionWidthAttrs } from "../lib/section-width";

/**
 * The one width switch for Composer sections that may run edge to edge (the home hero, the image
 * banner). It renders a single box carrying `data-setting-width`: on a `shop-grid` page that box
 * sits in the container track (`contained`, today's look) or spans the viewport (`full`), and the
 * `bleed-*` helpers inside it (square corners, copy and controls aligned to the container's inner
 * edges, a height cap) follow the same attribute. Off a `shop-grid` page it simply stays contained.
 */
export function SectionWidth({
    settings,
    className,
    children,
}: {
    settings: Record<string, unknown>;
    className?: string;
    children: ReactNode;
}) {
    return (
        <div {...sectionWidthAttrs(settings)} className={cn("bleed", className)}>
            {children}
        </div>
    );
}
