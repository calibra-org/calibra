import { FillPage } from "@raayti/panel-kit";
import type { ReactNode } from "react";

import type { LucideIcon } from "#/icons";
import { cn } from "#/lib/utils";

/**
 * Page scaffolding for the console. One spacing scale everywhere:
 *  - `Page` stacks the header and its sections 20px apart;
 *  - `Panel` is the elevated surface (16px padding, a 44px header row when titled);
 *  - `SectionHeader` titles a group that isn't itself a panel (a table under its heading);
 *  - `InlineEmpty` is the one-line empty state inside a panel (a full `EmptyState` is for pages).
 */
export function Page({ children, className, fill = false }: { children: ReactNode; className?: string; fill?: boolean }) {
    /**
     * `fill` makes it a list page (`FillPage`): on a tall-enough screen the shell stops scrolling and
     * the list frame takes the height left under the header and filters, scrolling inside its panel.
     */
    if (fill) return <FillPage className={cn("gap-5", className)}>{children}</FillPage>;
    return <div className={cn("flex flex-col gap-5", className)}>{children}</div>;
}

export interface PanelProps {
    title?: ReactNode;
    description?: ReactNode;
    /** Header-end slot: a link, a small button, a count. */
    action?: ReactNode;
    /** `flush` drops body padding so a table / list can run edge to edge. */
    flush?: boolean;
    className?: string;
    bodyClassName?: string;
    children: ReactNode;
}

export function Panel({ title, description, action, flush = false, className, bodyClassName, children }: PanelProps) {
    const hasHeader = title !== undefined || action !== undefined;
    return (
        <section className={cn("mission-panel flex flex-col", className)}>
            {hasHeader ? (
                <header
                    className={cn(
                        "flex min-h-11 items-center justify-between gap-3 px-4 pt-3",
                        flush ? "border-border-subtle border-b pb-3" : "pb-1",
                    )}
                >
                    <div className="flex min-w-0 flex-col gap-0.5">
                        {title !== undefined ? <h2 className="font-semibold text-sm leading-tight">{title}</h2> : null}
                        {description !== undefined ? <p className="text-muted-foreground text-xs">{description}</p> : null}
                    </div>
                    {action !== undefined ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
                </header>
            ) : null}
            <div className={cn(flush ? "" : "p-4", hasHeader && !flush && "pt-2", bodyClassName)}>{children}</div>
        </section>
    );
}

export function SectionHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
    return (
        <div className="flex min-h-8 items-end justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
                <h2 className="font-semibold text-sm leading-tight">{title}</h2>
                {description !== undefined ? <p className="text-muted-foreground text-xs">{description}</p> : null}
            </div>
            {action !== undefined ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
    );
}

export function InlineEmpty({
    icon: Icon,
    tone = "neutral",
    children,
    action,
    className,
}: {
    icon?: LucideIcon;
    tone?: "neutral" | "success";
    children: ReactNode;
    action?: ReactNode;
    /** E.g. `flex-1` to fill a stretched panel; the content stays vertically centred. */
    className?: string;
}) {
    return (
        <div
            className={cn(
                "flex items-center gap-2.5 rounded-md border border-border-subtle border-dashed px-3 py-2.5 text-muted-foreground text-sm",
                className,
            )}
        >
            {Icon ? (
                <Icon
                    className={cn("size-4 shrink-0", tone === "success" ? "text-success" : "text-muted-foreground")}
                    aria-hidden="true"
                />
            ) : null}
            <span className="min-w-0 flex-1">{children}</span>
            {action}
        </div>
    );
}

/** Toolbar row above a list: search + filters on the start, view controls on the end. */
export function FilterBar({ children, end }: { children: ReactNode; end?: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            {children}
            {end !== undefined ? <div className="ms-auto flex items-center gap-2">{end}</div> : null}
        </div>
    );
}

/** Label / value pair for detail summaries (subscription, invoice meta). */
export function Field({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
    return (
        <div className={cn("flex min-w-0 flex-col gap-1", className)}>
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="min-w-0 text-sm">{children}</dd>
        </div>
    );
}

/**
 * Form / settings section: title + description in a start column, the controls panel beside it
 * (stacked below `lg`). Stack sections in a `divide-y` list for hairline separators.
 */
export function FormSection({
    title,
    description,
    children,
}: {
    title: ReactNode;
    description?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="grid gap-4 py-6 first:pt-1 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10">
            <div className="flex flex-col gap-1">
                <h2 className="font-semibold text-sm">{title}</h2>
                {description !== undefined ? (
                    <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
                ) : null}
            </div>
            <div className="mission-panel p-5">{children}</div>
        </section>
    );
}
