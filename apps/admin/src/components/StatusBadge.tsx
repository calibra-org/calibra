import { cn } from "#/lib/utils";

export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

/**
 * The status pill (design-system spec §6.7): a hairline-outlined, unfilled pill with plain foreground
 * text and a 6px dot in the tone colour. The dot carries the colour, the word carries the meaning, so
 * a table of statuses stays calm. One status maps to one tone everywhere (the per-domain
 * `status-tone.ts` maps).
 */
const dot: Record<StatusTone, string> = {
    neutral: "bg-muted-foreground",
    info: "bg-info",
    success: "bg-success",
    warning: "bg-warning",
    danger: "bg-danger",
};

interface StatusBadgeProps {
    tone: StatusTone;
    children: React.ReactNode;
}

export function StatusBadge({ tone, children }: StatusBadgeProps) {
    return (
        <span
            className={cn(
                "inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-2 font-medium text-foreground text-meta",
            )}
        >
            <span className={cn("size-1.5 shrink-0 rounded-full", dot[tone])} aria-hidden="true" />
            <span>{children}</span>
        </span>
    );
}
