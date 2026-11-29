import { cn } from "@calibra/shared";
import { Star } from "lucide-react";
import type { ReactNode } from "react";

export type BadgeTone = "accent" | "success" | "warning" | "danger" | "neutral";

const TONES: Record<BadgeTone, string> = {
    accent: "bg-accent text-accent-foreground",
    success: "bg-success-soft text-success",
    warning: "bg-warning-soft text-foreground",
    danger: "bg-danger-soft text-danger",
    neutral: "bg-muted text-muted-foreground",
};

export function Badge({ tone = "neutral", className, children }: { tone?: BadgeTone; className?: string; children: ReactNode }) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                TONES[tone],
                className,
            )}
        >
            {children}
        </span>
    );
}

/** Read-only star rating (0–5, halves rounded down). The number is announced, the stars are decorative. */
export function Stars({ rating, size = 16, label }: { rating: number; size?: number; label?: string }) {
    const full = Math.round(rating);
    return (
        <span className="inline-flex items-center gap-0.5" role="img" aria-label={label ?? `${rating}/5`}>
            {[1, 2, 3, 4, 5].map((n) => (
                <Star
                    key={n}
                    width={size}
                    height={size}
                    aria-hidden="true"
                    className={n <= full ? "fill-star text-star" : "text-border"}
                />
            ))}
        </span>
    );
}

/** Friendly empty state with an icon, a title, a line of help, and an optional action. */
export function EmptyState({
    icon,
    title,
    body,
    action,
}: {
    icon?: ReactNode;
    title: string;
    body?: string;
    action?: ReactNode;
}) {
    return (
        <div className="flex flex-col items-center gap-3 rounded-(--radius-card) border border-dashed border-border bg-surface px-6 py-16 text-center">
            {icon ? <div className="grid size-16 place-items-center rounded-full bg-accent-soft text-accent">{icon}</div> : null}
            <h2 className="text-lg font-bold text-foreground">{title}</h2>
            {body ? <p className="max-w-md text-sm leading-7 text-muted-foreground">{body}</p> : null}
            {action ? <div className="mt-2">{action}</div> : null}
        </div>
    );
}

/** A callout for success / error / info feedback. */
export function Notice({ tone = "neutral", children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
    const tones: Record<BadgeTone, string> = {
        accent: "border-accent/30 bg-accent-soft text-foreground",
        success: "border-success/30 bg-success-soft text-foreground",
        warning: "border-warning/40 bg-warning-soft text-foreground",
        danger: "border-danger/30 bg-danger-soft text-foreground",
        neutral: "border-border bg-muted text-foreground",
    };
    return (
        <div
            role={tone === "danger" ? "alert" : "status"}
            className={cn("rounded-2xl border px-4 py-3 text-sm leading-7", tones[tone], className)}
        >
            {children}
        </div>
    );
}

/** A content card surface. */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <div className={cn("rounded-(--radius-card) border border-border bg-surface shadow-(--shadow-card)", className)}>
            {children}
        </div>
    );
}

/** Page title block with an optional supporting line. */
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
                <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{title}</h1>
                {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
            </div>
            {actions}
        </div>
    );
}

/** Pulsing placeholder block for loading states. */
export function Skeleton({ className }: { className?: string }) {
    return <div aria-hidden="true" className={cn("animate-pulse rounded-2xl bg-muted", className)} />;
}
