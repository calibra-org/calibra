import { cn } from "@calibra/shared";
import { CircleAlert, CircleCheck, Info, Star, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export type Tone = "accent" | "success" | "warning" | "danger" | "info" | "neutral";
/** @deprecated alias kept for older call sites. */
export type BadgeTone = Tone;

const BADGE_TONES: Record<Tone, string> = {
    accent: "bg-accent-soft text-accent-ink",
    success: "bg-success-soft text-success-ink",
    warning: "bg-warning-soft text-warning-ink",
    danger: "bg-danger-soft text-danger-ink",
    info: "bg-info-soft text-info-ink",
    neutral: "bg-muted text-muted-foreground",
};

export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs leading-5 font-semibold whitespace-nowrap",
                BADGE_TONES[tone],
                className,
            )}
        >
            {children}
        </span>
    );
}

/** Read-only star rating (0–5, rounded). The number is announced, the stars are decorative. */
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
                    className={n <= full ? "fill-star text-star" : "fill-muted text-border-strong"}
                />
            ))}
        </span>
    );
}

/** Empty / zero state: an icon, a title, a line of help, and actions. */
export function EmptyState({
    icon,
    title,
    body,
    action,
    children,
    className,
}: {
    icon?: ReactNode;
    title: string;
    body?: ReactNode;
    action?: ReactNode;
    children?: ReactNode;
    className?: string;
}) {
    return (
        <div
            className={cn(
                "flex flex-col items-center gap-3 rounded-xl border border-border bg-surface px-6 py-14 text-center sm:py-20",
                className,
            )}
        >
            {icon ? (
                <div className="mb-1 grid size-16 place-items-center rounded-full bg-muted text-muted-foreground [&>svg]:size-7">
                    {icon}
                </div>
            ) : null}
            <h2 className="text-lg font-bold text-foreground sm:text-xl">{title}</h2>
            {body ? <p className="max-w-md text-sm leading-7 text-muted-foreground">{body}</p> : null}
            {action ? <div className="mt-3 flex flex-wrap justify-center gap-2">{action}</div> : null}
            {children}
        </div>
    );
}

const NOTICE_TONES: Record<Tone, { box: string; icon: string; Icon: typeof Info }> = {
    accent: { box: "border-accent/25 bg-accent-soft", icon: "text-accent-ink", Icon: Info },
    info: { box: "border-info/25 bg-info-soft", icon: "text-info-ink", Icon: Info },
    success: { box: "border-success/30 bg-success-soft", icon: "text-success-ink", Icon: CircleCheck },
    warning: { box: "border-warning/45 bg-warning-soft", icon: "text-warning-ink", Icon: TriangleAlert },
    danger: { box: "border-danger/25 bg-danger-soft", icon: "text-danger-ink", Icon: CircleAlert },
    neutral: { box: "border-border bg-muted", icon: "text-muted-foreground", Icon: Info },
};

/**
 * A callout: icon, optional title, body, optional actions. `danger` is announced assertively, the
 * rest politely. Pass `live={false}` for notices that are part of the initial page (not feedback).
 */
export function Notice({
    tone = "neutral",
    title,
    children,
    action,
    className,
    live = true,
}: {
    tone?: Tone;
    title?: ReactNode;
    children?: ReactNode;
    action?: ReactNode;
    className?: string;
    live?: boolean;
}) {
    const { box, icon, Icon } = NOTICE_TONES[tone];
    const role = live ? (tone === "danger" ? "alert" : "status") : undefined;
    return (
        <div
            role={role}
            className={cn("flex gap-3 rounded-lg border px-4 py-3 text-sm leading-6 text-foreground", box, className)}
        >
            <Icon aria-hidden="true" className={cn("mt-0.5 size-4.5 shrink-0", icon)} />
            <div className="min-w-0 flex-1 space-y-1">
                {title ? <p className="font-semibold">{title}</p> : null}
                {children ? <div className={title ? "text-foreground/85" : undefined}>{children}</div> : null}
                {action ? <div className="flex flex-wrap gap-2 pt-1.5">{action}</div> : null}
            </div>
        </div>
    );
}

/** A content card surface. */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
    return <div className={cn("rounded-xl border border-border bg-surface shadow-card", className)}>{children}</div>;
}

/** Page title block with an optional supporting line and actions. */
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-8">
            <div className="space-y-1.5">
                <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{title}</h1>
                {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
            </div>
            {actions}
        </div>
    );
}

/** Placeholder block for loading states; shaped like the content it stands in for. */
export function Skeleton({ className }: { className?: string }) {
    return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-muted", className)} />;
}
