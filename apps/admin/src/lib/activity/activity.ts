import type { Locale } from "@raayti/shared/i18n";
import type { ReactNode } from "react";

import { calendarDayDiff, formatDate, formatRelativeDay } from "#/lib/format";

/** Who did it: a shop owner (by name), the system, or the customer. */
export interface ActivityActor {
    kind: "user" | "system" | "customer";
    name?: string | null;
}

/** One row of a record's activity feed (`docs/detail-pages.md` §1.9). */
export interface ActivityItem {
    id: string | number;
    /** ISO timestamp. */
    at: string;
    actor: ActivityActor;
    /** The domain's own kind (`note`, `status`, `refund`, `message`, …); filters match on it. */
    kind: string;
    title: ReactNode;
    body?: ReactNode;
    /** Locale-free path the row links to (a linked order or return). */
    href?: string;
    tone?: "neutral" | "info" | "success" | "warning" | "danger";
    /** A note the owner may delete from the row menu. */
    deletable?: boolean;
}

/** Newest first; ties broken by `id` descending so equal timestamps never reshuffle between renders. */
export function sortActivity<T extends Pick<ActivityItem, "at" | "id">>(items: readonly T[]): T[] {
    return [...items].sort((a, b) => {
        const byTime = new Date(b.at).getTime() - new Date(a.at).getTime();
        if (byTime !== 0 && Number.isFinite(byTime)) return byTime;
        const ai = Number(a.id);
        const bi = Number(b.id);
        if (Number.isFinite(ai) && Number.isFinite(bi)) return bi - ai;
        return String(b.id).localeCompare(String(a.id));
    });
}

export interface ActivityDay<T> {
    /** A stable key for the day (local `YYYY-M-D`). */
    key: string;
    /** «امروز», «دیروز» or «۹ آذر». */
    label: string;
    items: T[];
}

function dayKey(iso: string): string {
    const d = new Date(iso);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** The day header for `iso`: «امروز» / «دیروز» within a day of `now`, else the day and month. */
export function activityDayLabel(iso: string, locale: Locale, now: Date = new Date()): string {
    if (Math.abs(calendarDayDiff(iso, now)) <= 1) {
        const relative = formatRelativeDay(iso, locale, now, 1);
        if (relative !== null) return relative;
    }
    const sameYear = new Date(iso).getFullYear() === now.getFullYear();
    return formatDate(
        iso,
        locale,
        sameYear ? { day: "numeric", month: "long" } : { day: "numeric", month: "long", year: "numeric" },
    );
}

/** Sort (see {@link sortActivity}) and group under day headers, newest day first. */
export function groupActivityByDay<T extends Pick<ActivityItem, "at" | "id">>(
    items: readonly T[],
    locale: Locale,
    now: Date = new Date(),
): ActivityDay<T>[] {
    const days: ActivityDay<T>[] = [];
    for (const item of sortActivity(items)) {
        const key = dayKey(item.at);
        const last = days.at(-1);
        if (last !== undefined && last.key === key) last.items.push(item);
        else days.push({ key, label: activityDayLabel(item.at, locale, now), items: [item] });
    }
    return days;
}

/**
 * A system reason code (`checkout.submit`, `payment_verified`) as a sentence. Each domain keeps its
 * table in `lib/activity/<domain>-reasons.ts` (code → message key); an unknown code is never shown raw:
 * it reads «رویداد سیستمی» and keeps the code for a `title`.
 */
export function resolveReason(
    code: string | null | undefined,
    table: Readonly<Record<string, string>>,
): { key: string; known: true } | { key: null; known: false; code: string } {
    if (code !== null && code !== undefined && Object.hasOwn(table, code)) return { key: table[code] as string, known: true };
    return { key: null, known: false, code: code ?? "" };
}
