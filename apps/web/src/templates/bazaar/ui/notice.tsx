import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/templates/bazaar/lib/cn";

export type NoticeTone = "info" | "success" | "warning" | "danger";

const TONE: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
    info: { box: "border-info/25 bg-info-soft", icon: "text-info-ink", Icon: Info },
    success: { box: "border-success/25 bg-success-soft", icon: "text-success-ink", Icon: CircleCheck },
    warning: { box: "border-warning/40 bg-warning-soft", icon: "text-warning-ink", Icon: TriangleAlert },
    danger: { box: "border-danger/25 bg-danger-soft", icon: "text-danger-ink", Icon: CircleAlert },
};

/**
 * An inline notice: a tinted box with the tone's icon, an optional bold title, the message and
 * optional actions (buttons) under it. `live` announces it when it appears (a refusal after a tap);
 * leave it off for notices rendered with the page (line issues) so screen readers aren't flooded.
 * `plain` drops the box for a one-line hint (icon + text).
 */
export function Notice({
    tone = "info",
    title,
    children,
    action,
    live = false,
    plain = false,
    className,
}: {
    tone?: NoticeTone;
    title?: ReactNode;
    children?: ReactNode;
    action?: ReactNode;
    live?: boolean;
    plain?: boolean;
    className?: string;
}) {
    const { box, icon, Icon } = TONE[tone];
    return (
        <div
            role={live ? (tone === "danger" ? "alert" : "status") : undefined}
            className={cn("flex gap-2.5 text-body-sm", plain ? "items-start" : cn("rounded-card border p-3", box), className)}
        >
            <Icon aria-hidden="true" className={cn("mt-0.5 size-4.5 shrink-0", icon)} />
            <div className="min-w-0 flex-1 space-y-1">
                {title ? <p className="font-bold text-foreground">{title}</p> : null}
                {children ? <div className="leading-6 text-foreground/85">{children}</div> : null}
                {action ? <div className="flex flex-wrap gap-2 pt-1.5">{action}</div> : null}
            </div>
        </div>
    );
}
