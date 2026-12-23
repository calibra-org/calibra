import type { SectionInstance } from "@raayti/composer";
import type { ReactNode } from "react";

import { cn } from "../../lib/cn";
import { Separator } from "../../ui/layout";

import { leadsZone } from "./nav";

/** The boxes of the product page's blocks, shared by the blocks and the page's loading state. */

/** How tall (rem) the clamped description is per `collapsed_height` (`medium` is the classic page's). */
export const DESCRIPTION_HEIGHTS: Record<string, number> = { short: 7, medium: 11, tall: 18 };

/** A details block's heading. */
export const DETAILS_HEADING = "mb-3 text-title-sm font-bold text-foreground lg:text-title";

/**
 * A details block and what separates it from the one above: the band on phones, a rule on desktop,
 * nothing for the first one shown. `shows` says whether a block of the zone renders anything. With an
 * `id` it is a section the sticky tabs scroll to.
 */
export function DetailsFrame({
    section,
    zone,
    shows,
    id,
    labelledBy,
    children,
}: {
    section: SectionInstance;
    zone: readonly SectionInstance[];
    shows: (section: SectionInstance) => boolean;
    id?: string;
    labelledBy?: string;
    children: ReactNode;
}) {
    const leads = leadsZone(section, zone, shows);
    const className = cn("py-4 lg:py-6", !leads.desktop && "lg:border-t lg:border-divider");
    return (
        <>
            {leads.mobile ? null : <Separator variant="band" className="my-0" />}
            {id ? (
                <section id={id} aria-labelledby={labelledBy} className={cn("scroll-mt-32", className)}>
                    {children}
                </section>
            ) : (
                <div className={className}>{children}</div>
            )}
        </>
    );
}

/** A rail with its band (only when it has something to show, exactly like the classic page). */
export function RailBlock({ children }: { children: ReactNode }) {
    return (
        <>
            <Separator variant="band" className="my-0" />
            {children}
        </>
    );
}
