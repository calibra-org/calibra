"use client";

import { useLocale, useTranslations } from "next-intl";

import { durationParts, type ReplyMoment, replyMoment } from "#/lib/support/reply-time";

/** «یکشنبه ساعت ۱۱:۰۰» / «امروز ساعت ۱۱:۰۰»: a reply moment in words. */
export function useMomentText() {
    const t = useTranslations("Support.common.moment");
    const locale = useLocale();
    return (iso: string, now: Date = new Date()): string => momentText(t, replyMoment(iso, now, locale));
}

function momentText(t: ReturnType<typeof useTranslations<"Support.common.moment">>, moment: ReplyMoment): string {
    switch (moment.day.kind) {
        case "today":
            return t("today", { time: moment.time });
        case "tomorrow":
            return t("tomorrow", { time: moment.time });
        case "weekday":
            return t("weekday", { day: moment.day.name, time: moment.time });
        default:
            return t("date", { date: moment.day.label, time: moment.time });
    }
}

/** «۴ ساعت کاری» / «۱ ساعت»: a target duration, with «کاری» when it runs on business hours. */
export function useDurationText() {
    const t = useTranslations("Support.common.duration");
    return (minutes: number, clock: string | null): string => {
        const { unit, value } = durationParts(minutes);
        return t(clock === "business" ? `${unit}Business` : unit, { count: value });
    };
}
