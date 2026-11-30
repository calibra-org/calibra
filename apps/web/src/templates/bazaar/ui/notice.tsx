import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

export type NoticeTone = "info" | "success" | "warning" | "danger" | "neutral";

const TONE: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
    info: { box: "border-info/25 bg-info-soft", icon: "text-info-ink", Icon: Info },
    success: { box: "border-success/25 bg-success-soft", icon: "text-success-ink", Icon: CircleCheck },
    warning: { box: "border-warning/40 bg-warning-soft", icon: "text-warning-ink", Icon: TriangleAlert },
    danger: { box: "border-danger/25 bg-danger-soft", icon: "text-danger-ink", Icon: CircleAlert },
    neutral: { box: "border-divider bg-muted", icon: "text-muted-foreground", Icon: Info },
};

/**
 * An inline notice (form errors, refusals, line issues, "awaiting payment", "return window closes
 * on…"): a tinted box with the tone's icon, an optional bold title, the message and optional actions
 * (buttons) under it. `danger` is announced (`role="alert"`), the others politely (`role="status"`);
 * pass `live={false}` for notices rendered with the page (line issues) so screen readers aren't
 * flooded. `plain` drops the box for a one-line hint (icon + text); `icon` replaces the tone's icon.
 */
export function Notice({
    tone = "info",
    title,
    children,
    action,
    live = true,
    plain = false,
    icon,
    className,
}: {
    tone?: NoticeTone;
    title?: ReactNode;
    children?: ReactNode;
    action?: ReactNode;
    live?: boolean;
    plain?: boolean;
    icon?: LucideIcon;
    className?: string;
}) {
    const style = TONE[tone];
    const Icon = icon ?? style.Icon;
    return (
        <div
            role={live ? (tone === "danger" ? "alert" : "status") : undefined}
            className={cn(
                "flex gap-2.5 text-body-sm text-foreground",
                plain ? "items-start" : cn("rounded-card border p-3", style.box),
                className,
            )}
        >
            <Icon aria-hidden="true" className={cn("mt-0.5 size-4.5 shrink-0", style.icon)} />
            <div className="min-w-0 flex-1 space-y-1">
                {title ? <p className="font-bold text-foreground">{title}</p> : null}
                {children ? <div className="leading-6 text-foreground/85">{children}</div> : null}
                {action ? <div className="flex flex-wrap gap-2 pt-1.5">{action}</div> : null}
            </div>
        </div>
    );
}
