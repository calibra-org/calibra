import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

export type NoticeTone = "info" | "success" | "warning" | "danger" | "neutral";

const TONE: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
    info: { box: "border-info/25 bg-info-soft text-foreground", icon: "text-info-ink", Icon: Info },
    success: { box: "border-success/25 bg-success-soft text-foreground", icon: "text-success-ink", Icon: CircleCheck },
    warning: { box: "border-warning/30 bg-warning-soft text-foreground", icon: "text-warning-ink", Icon: TriangleAlert },
    danger: { box: "border-danger/25 bg-danger-soft text-foreground", icon: "text-danger-ink", Icon: CircleAlert },
    neutral: { box: "border-divider bg-muted text-foreground", icon: "text-muted-foreground", Icon: Info },
};

/**
 * An inline message box (form errors, "awaiting payment", "return window closes on…"): tone icon,
 * optional title, body, and an optional action at the end. `danger` is announced (`role="alert"`),
 * the others politely (`role="status"`) unless `live={false}`.
 */
export function Notice({
    tone = "info",
    title,
    action,
    live = true,
    icon,
    className,
    children,
}: {
    tone?: NoticeTone;
    title?: ReactNode;
    action?: ReactNode;
    live?: boolean;
    /** Replaces the tone's default icon. */
    icon?: LucideIcon;
    className?: string;
    children?: ReactNode;
}) {
    const style = TONE[tone];
    const Icon = icon ?? style.Icon;
    const role = live ? (tone === "danger" ? "alert" : "status") : undefined;
    return (
        <div role={role} className={cn("flex items-start gap-3 rounded-tile border p-3 text-body", style.box, className)}>
            <Icon aria-hidden="true" className={cn("mt-1 size-4.5 shrink-0", style.icon)} />
            <div className="min-w-0 flex-1">
                {title ? <p className="font-bold">{title}</p> : null}
                {children ? <div className={cn("leading-7", title ? "text-muted-foreground" : undefined)}>{children}</div> : null}
            </div>
            {action ? <div className="shrink-0 self-center">{action}</div> : null}
        </div>
    );
}
