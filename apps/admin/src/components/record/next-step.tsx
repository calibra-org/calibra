import type { ComponentType, ReactNode, SVGProps } from "react";

import { AlertTriangle, CheckCircle2, Info, XCircle } from "#/icons";
import { cn } from "#/lib/utils";

export type CalloutTone = "info" | "success" | "warning" | "danger" | "neutral";

/** Colours live in `globals.css` (`.callout`), which also re-tints a button that sits on the surface. */
const SURFACE: Record<CalloutTone, string> = {
    info: "callout callout-info",
    success: "callout callout-success",
    warning: "callout callout-warning",
    danger: "callout callout-danger",
    neutral: "border-border bg-inset",
};

const ACCENT: Record<CalloutTone, string> = {
    info: "text-info",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
    neutral: "text-muted-foreground",
};

const ICON: Record<CalloutTone, ComponentType<SVGProps<SVGSVGElement>>> = {
    info: Info,
    success: CheckCircle2,
    warning: AlertTriangle,
    danger: XCircle,
    neutral: Info,
};

/** The §6.7 callout surface classes for a tone, for the few callers that compose their own. */
export function calloutClass(tone: CalloutTone): string {
    return cn("rounded-lg border px-3 py-2.5", SURFACE[tone]);
}

export interface NextStepCalloutProps {
    tone: CalloutTone;
    /** The state's sentence («بسته را ارسال کنید؛ ۴٬۵۴۰٬۰۰۰ تومان هنگام تحویل دریافت شود»). */
    title: ReactNode;
    body?: ReactNode;
    /** At most one `secondary` `sm` button. Never the header primary again. */
    action?: ReactNode;
}

/**
 * What the record needs next (`docs/detail-pages.md` §3.3 (1)): a §6.7 callout in the state's tone at
 * the top of the main column. The title and icon carry the tone; the body stays `text-foreground`.
 */
export function NextStepCallout({ tone, title, body, action }: NextStepCalloutProps) {
    const Icon = ICON[tone];
    return (
        <div data-slot="next-step" className={cn(calloutClass(tone), "flex flex-wrap items-center gap-x-2.5 gap-y-2")}>
            <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0 self-start", ACCENT[tone])} />
            <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                <p className={cn("font-medium text-ui", ACCENT[tone])}>{title}</p>
                {body !== undefined && <div className="text-foreground text-ui">{body}</div>}
            </div>
            {/** Below `sm` the action drops under the sentence (aligned with it) instead of squeezing it. */}
            {action !== undefined && <div className="shrink-0 max-sm:basis-full max-sm:ps-6.5">{action}</div>}
        </div>
    );
}

export interface RecordBannerProps {
    tone: CalloutTone;
    children: ReactNode;
    /** One `secondary` `xs`/`sm` action («بازیابی»). */
    action?: ReactNode;
    icon?: ComponentType<SVGProps<SVGSVGElement>>;
}

/**
 * One line under the header (`docs/detail-pages.md` §1.8): trashed (with «بازیابی»), locked, an order's
 * risk flags. It never repeats the header badge.
 */
export function RecordBanner({ tone, children, action, icon }: RecordBannerProps) {
    const Icon = icon ?? ICON[tone];
    return (
        <div data-slot="record-banner" className={cn(calloutClass(tone), "flex min-h-10 items-center gap-2.5 py-1.5")}>
            <Icon aria-hidden="true" className={cn("size-4 shrink-0", ACCENT[tone])} />
            <p className="min-w-0 flex-1 text-foreground text-ui">{children}</p>
            {action !== undefined && <div className="shrink-0">{action}</div>}
        </div>
    );
}
