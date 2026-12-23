"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { countdownFields } from "#/lib/client/countdown";
import { useCountdown } from "#/lib/client/use-countdown";
import { localDigits } from "#/lib/format";
import { cn } from "#/templates/bazaar/lib/cn";

/**
 * `hh : mm : ss` boxes (plus a day count when more than a day is left) in the locale's digits,
 * ticking on the page's single shared clock. It runs on the browser's clock only: in the server's
 * HTML (a cached page) it holds its line unseen, so no stale remaining time is ever baked in. Whether
 * there is a day count is not known there either, and drawn boxes would slide aside for it. Renders
 * nothing once expired and calls `onExpire` once.
 *
 * The ticking digits are `aria-hidden`; screen readers get one static label ("ends in 2 hours 5
 * minutes") that does not chatter every second.
 */
export function Countdown({
    endsAt,
    size = "md",
    tone = "default",
    onExpire,
    className,
}: {
    endsAt: string | number | null | undefined;
    size?: "sm" | "md";
    /** `onDeal`: light boxes on the accent deal band; `default`: accent-soft boxes on white. */
    tone?: "default" | "onDeal";
    onExpire?: () => void;
    className?: string;
}) {
    const t = useTranslations("bazaar.common");
    const locale = useLocale();
    const state = useCountdown(endsAt);
    const expired = useRef(false);

    useEffect(() => {
        if (state.state === "expired" && !expired.current) {
            expired.current = true;
            onExpire?.();
        }
    }, [state.state, onExpire]);

    if (state.state === "expired") return null;
    const fields = state.state === "running" ? countdownFields(state.time) : { days: 0, hh: "--", mm: "--", ss: "--" };
    const box = cn(
        "inline-grid place-items-center rounded-[0.3rem] font-bold tabular-nums",
        size === "sm" ? "h-5 min-w-5 px-0.5 text-caption" : "h-7 min-w-7 px-1 text-body-sm",
        tone === "onDeal" ? "bg-deal-foreground text-deal-ink" : "bg-accent-soft text-accent-ink",
    );
    const sep = cn("font-bold", tone === "onDeal" ? "text-deal-foreground" : "text-accent-ink");
    const label =
        state.state === "running"
            ? t("endsIn", { days: state.time.days, hours: state.time.hours, minutes: state.time.minutes })
            : t("endsSoon");

    return (
        <span
            className={cn("inline-flex items-center gap-1", state.state === "pending" && "invisible", className)}
            dir="ltr"
            role="timer"
            aria-live="off"
            aria-label={label}
        >
            {fields.days > 0 ? (
                <>
                    <span aria-hidden="true" className={box}>
                        {localDigits(fields.days, locale)}
                    </span>
                    <span aria-hidden="true" className={cn(sep, "text-caption")}>
                        {t("daysShort")}
                    </span>
                </>
            ) : null}
            <span aria-hidden="true" className={box}>
                {localDigits(fields.hh, locale)}
            </span>
            <span aria-hidden="true" className={sep}>
                :
            </span>
            <span aria-hidden="true" className={box}>
                {localDigits(fields.mm, locale)}
            </span>
            <span aria-hidden="true" className={sep}>
                :
            </span>
            <span aria-hidden="true" className={box}>
                {localDigits(fields.ss, locale)}
            </span>
        </span>
    );
}
