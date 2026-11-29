import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

/**
 * One checkout section: a titled block that is a bordered tile on desktop and a full-bleed band
 * (separated by the 8px muted band) on phones. `aside` sits at the title row's end (a "change"
 * link, a spinner). `id` is the scroll target validation brings into view.
 */
export function CheckoutSection({
    id,
    title,
    icon: Icon,
    aside,
    children,
    className,
}: {
    id?: string;
    title: ReactNode;
    icon?: LucideIcon;
    aside?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    const headingId = id ? `${id}-title` : undefined;
    return (
        <section
            id={id}
            aria-labelledby={headingId}
            className={cn(
                "-mx-4 scroll-mt-24 border-b-8 border-band px-4 pb-5 lg:mx-0 lg:rounded-tile lg:border lg:border-divider lg:p-5",
                className,
            )}
        >
            <div className="mb-4 flex min-h-8 items-center gap-2">
                {Icon ? <Icon aria-hidden="true" className="size-5 shrink-0 text-accent-ink" /> : null}
                <h2 id={headingId} className="min-w-0 flex-1 text-title-sm font-bold text-foreground">
                    {title}
                </h2>
                {aside}
            </div>
            {children}
        </section>
    );
}
