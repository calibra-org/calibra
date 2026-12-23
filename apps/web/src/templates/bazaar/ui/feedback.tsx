import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

/**
 * A loading placeholder that matches the final layout's geometry: `line` (text rows), `block`
 * (images, cards), `circle` (avatars, category tiles). Decorative — the busy region announces itself.
 */
export function Skeleton({ shape = "block", className }: { shape?: "line" | "block" | "circle"; className?: string }) {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "block animate-shimmer bg-muted",
                shape === "line" && "h-3 rounded-pill",
                shape === "block" && "rounded-card",
                shape === "circle" && "rounded-full",
                className,
            )}
        />
    );
}

/**
 * Placeholder for text that is still loading: every line is a REAL line box of the text it stands
 * for, with the shimmer bar drawn inside it, so the final words land on the same pixels. Give it the
 * real element's type classes (`text-*`, `leading-*`, font face) and its usual number of lines.
 * `widths` are width classes, one per line, and can carry the alignment too (`"ms-auto w-1/2"`,
 * `"mx-auto w-12"`, `"w-20 lg:w-32"`); a line without one is full width, the last of several
 * two thirds. Percent widths need a parent with a width: in a shrink-to-fit row use fixed ones.
 *
 * ```tsx
 * <SkeletonText className="font-heading text-title-sm lg:text-title" widths={["w-36"]} />
 * <SkeletonText className="text-body-sm leading-6" lines={2} />
 * ```
 */
export function SkeletonText({
    lines = 1,
    widths,
    className,
    barClassName,
}: {
    lines?: number;
    widths?: readonly string[];
    className?: string;
    /** The bar's own look (`bg-border` when the text sits on a muted ground). */
    barClassName?: string;
}) {
    return (
        <span aria-hidden="true" className={cn("block", className)}>
            {Array.from({ length: lines }, (_, line) => (
                <span
                    key={line}
                    className={cn(
                        "relative block max-w-full select-none",
                        widths?.[line] ?? (lines > 1 && line === lines - 1 ? "w-2/3" : "w-full"),
                    )}
                >
                    {"\u00a0"}
                    <Skeleton
                        shape="line"
                        className={cn("absolute inset-x-0 top-1/2 h-[0.75em] -translate-y-1/2", barClassName)}
                    />
                </span>
            ))}
        </span>
    );
}

/**
 * A label that is not known yet: `children` (the likeliest wording) holds the space, invisible, and
 * a shimmering bar shows in its place, so nothing moves when the real words arrive. The control
 * around it needs its own `aria-label` meanwhile.
 */
export function LabelSkeleton({ children }: { children: ReactNode }) {
    return (
        <span aria-hidden="true" className="relative inline-grid items-center">
            <span className="invisible">{children}</span>
            <Skeleton shape="line" className="absolute inset-x-0 h-[0.75em] bg-border" />
        </span>
    );
}

/**
 * An empty state: a lucide icon in a soft circle, a title, an optional body and action. Icon-based
 * on purpose (no illustrations). Never a dead end — pass an `action` that moves the shopper on.
 */
export function EmptyState({
    icon: Icon,
    title,
    body,
    action,
    compact = false,
    titleAs: Title = "h2",
    className,
}: {
    icon: LucideIcon;
    title: ReactNode;
    /** The title's heading level: `h1` when the empty state IS the page (the 404). */
    titleAs?: "h1" | "h2" | "h3";
    body?: ReactNode;
    action?: ReactNode;
    compact?: boolean;
    className?: string;
}) {
    return (
        <div className={cn("flex flex-col items-center text-center", compact ? "gap-2 py-8" : "gap-3 py-14", className)}>
            <span
                className={cn(
                    "grid place-items-center rounded-full bg-accent-soft text-accent-ink",
                    compact ? "size-14" : "size-20",
                )}
            >
                <Icon aria-hidden="true" strokeWidth={1.6} className={compact ? "size-7" : "size-10"} />
            </span>
            <Title className="mt-1 text-title-sm font-bold text-foreground">{title}</Title>
            {body ? <p className="max-w-sm text-body text-muted-foreground">{body}</p> : null}
            {action ? <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div> : null}
        </div>
    );
}

/**
 * An error state for a failed region or page: danger-tinted icon, message, and a retry (or other
 * recovery) action. Pages use it from their `error.tsx`; client regions after a failed query.
 */
export function ErrorState({
    icon: Icon,
    title,
    body,
    action,
    className,
}: {
    icon: LucideIcon;
    title: ReactNode;
    body?: ReactNode;
    action?: ReactNode;
    className?: string;
}) {
    return (
        <div role="alert" className={cn("flex flex-col items-center gap-3 py-14 text-center", className)}>
            <span className="grid size-20 place-items-center rounded-full bg-danger-soft text-danger-ink">
                <Icon aria-hidden="true" strokeWidth={1.6} className="size-10" />
            </span>
            <h2 className="mt-1 text-title-sm font-bold text-foreground">{title}</h2>
            {body ? <p className="max-w-sm text-body text-muted-foreground">{body}</p> : null}
            {action ? <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div> : null}
        </div>
    );
}
