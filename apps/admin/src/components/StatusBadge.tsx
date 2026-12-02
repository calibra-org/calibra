import { cn } from "#/lib/utils";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

/**
 * The status pill (design-system spec §6.7): a borderless pill tinted by its tone — the pale fill
 * with the dark same-hue text — and a 6px dot in the tone's mid solid, which carries the hue. All
 * four tones sit in one lightness band, so no single status shouts. One status maps to one tone
 * everywhere (the per-domain `status-tone.ts` maps).
 */
const pill: Record<StatusTone, string> = {
    neutral: "bg-secondary text-muted-foreground",
    info: "bg-info-subtle text-info",
    success: "bg-success-subtle text-success",
    warning: "bg-warning-subtle text-warning",
    danger: "bg-danger-subtle text-danger",
};

const dot: Record<StatusTone, string> = {
    neutral: "bg-control",
    info: "bg-info-dot",
    success: "bg-success-dot",
    warning: "bg-warning-dot",
    danger: "bg-danger-dot",
};

interface StatusBadgeProps {
    tone: StatusTone;
    children: React.ReactNode;
    /**
     * `false` renders the dotless attention pill (CELLS.md kind 5): payment, stock and review states
     * beside a table's one dot-pill status column.
     */
    dot?: boolean;
    title?: string;
}

export function StatusBadge({ tone, children, dot: withDot = true, title }: StatusBadgeProps) {
    return (
        <span
            title={title}
            className={cn(
                "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 font-medium text-meta",
                pill[tone],
            )}
        >
            {withDot ? <span className={cn("size-1.5 shrink-0 rounded-full", dot[tone])} aria-hidden="true" /> : null}
            <span>{children}</span>
        </span>
    );
}
