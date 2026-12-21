"use client";

import { useLocale, useTranslations } from "next-intl";

import { Clock } from "#/icons";
import type { SupportMeta } from "#/lib/queries/support";
import { clockLabel, hoursRuns } from "#/lib/support/hours";
import { cn } from "#/lib/utils";

import { useMomentText } from "../reply-by";

/** One published set of hours, in one place (`docs/support.md` §1 rule 4). */
export function HoursCard({ hours, className }: { hours: SupportMeta["hours"]; className?: string }) {
    const t = useTranslations("Support.common.hours");
    const days = useTranslations("Support.common.days");
    const locale = useLocale();
    const moment = useMomentText();
    const runs = hoursRuns(hours.weekly);
    return (
        <section className={cn("flex flex-col gap-1.5 rounded-lg bg-inset p-3 text-meta", className)}>
            <p className="flex items-center gap-1.5 font-medium text-foreground">
                <Clock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                {t("title")}
                <span className="ms-auto inline-flex items-center gap-1 font-normal text-muted-foreground">
                    <span
                        aria-hidden="true"
                        className={cn("size-1.5 rounded-full", hours.open_now ? "bg-success-dot" : "bg-control")}
                    />
                    {hours.open_now ? t("openNow") : t("closedNow")}
                </span>
            </p>
            {runs.map((run) => (
                <p key={run.from} className="text-muted-foreground">
                    {t(run.from === run.to ? "oneDay" : "dayRange", {
                        from: days(run.from),
                        to: days(run.to),
                        windows: run.windows
                            .map((window) =>
                                t("window", { start: clockLabel(window.start, locale), end: clockLabel(window.end, locale) }),
                            )
                            .join(t("windowJoin")),
                    })}
                </p>
            ))}
            <p className="text-muted-foreground">{t("urgent")}</p>
            {!hours.open_now && hours.next_open_at ? (
                <p className="text-foreground">{t("backAt", { when: moment(hours.next_open_at) })}</p>
            ) : null}
            {hours.upcoming_holidays[0] ? (
                <p className="text-muted-foreground">{t("holiday", { title: hours.upcoming_holidays[0].title })}</p>
            ) : null}
        </section>
    );
}
