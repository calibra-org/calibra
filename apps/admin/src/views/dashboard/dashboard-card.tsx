"use client";

import { useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";

import { type EmptyIllustrationName, type EmptyIntent, EmptyState } from "#/components/empty-state";
import { Button } from "#/components/ui/button";
import { CardRoot } from "#/components/ui/card";
import { cn } from "#/lib/utils";

/**
 * A dashboard card (prototype `.card`): white paper on the canvas, a hairline edge and no shadow,
 * with a header of title, an optional subtitle and an action at the inline end. `ruled` draws the
 * subtle rule under the header (a card that opens on a table); the body is the caller's.
 */
export function DashboardCard({
    title,
    subtitle,
    action,
    ruled = false,
    className,
    children,
    ...props
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    action?: ReactNode;
    ruled?: boolean;
    className?: string;
    children: ReactNode;
} & Omit<ComponentProps<"div">, "title">) {
    return (
        <CardRoot className={cn("gap-0 overflow-hidden p-0", className)} {...props}>
            <header
                className={cn(
                    "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4",
                    ruled ? "border-border-subtle border-b pb-3.5" : "pb-1",
                )}
            >
                <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="font-semibold text-body text-foreground-heading">{title}</h2>
                    {subtitle !== undefined && <div className="text-faint text-meta">{subtitle}</div>}
                </div>
                {action !== undefined && <div className="flex shrink-0 items-center gap-2">{action}</div>}
            </header>
            {children}
        </CardRoot>
    );
}

/** A widget that failed to load: the reason and a retry, in the widget's own frame. */
export function WidgetError({ onRetry, className }: { onRetry: () => void; className?: string }) {
    const tCommon = useTranslations("Common");
    return (
        <div className={cn("flex flex-col items-center justify-center gap-2 text-muted-foreground text-ui", className)}>
            <span>{tCommon("errorLoading")}</span>
            <Button variant="outline" size="sm" onClick={onRetry}>
                {tCommon("retry")}
            </Button>
        </div>
    );
}

/**
 * An empty widget, centred in its frame (spec §6.6). With an `illustration` it is the shared
 * card-size empty state (`no-results` when a date range hides everything); a frame too short for
 * a drawing keeps the one quiet line.
 */
export function WidgetEmpty({
    icon,
    illustration,
    intent,
    children,
    className,
}: {
    icon?: ReactNode;
    illustration?: EmptyIllustrationName;
    intent?: EmptyIntent;
    children: ReactNode;
    className?: string;
}) {
    if (illustration !== undefined) {
        return (
            <EmptyState illustration={illustration} intent={intent} description={children} className={cn("py-0", className)} />
        );
    }
    return (
        <div
            className={cn(
                "flex flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground text-ui",
                className,
            )}
        >
            {icon}
            <p className="max-w-80">{children}</p>
        </div>
    );
}
