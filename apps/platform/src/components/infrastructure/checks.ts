import type { useTranslations } from "next-intl";

import { formatNumber } from "#/lib/format";
import type { InfraCheck } from "#/lib/types";

import { formatDuration, formatMs, formatPercent } from "./format";

type Translate = ReturnType<typeof useTranslations<"Infra">>;

/** A check's name, with the disk / queue it is about (`Disk root`, `Queue imports`). */
export function checkName(check: { key?: string; check?: string; label: string | null }, t: Translate): string {
    const key = check.key ?? check.check ?? "";
    if (key === "disk" && check.label) return t("check.diskOf", { label: check.label });
    if (key === "queue_depth" && check.label) return t("check.queueDepthOf", { label: check.label });
    return t.has(`check.${key}`) ? t(`check.${key}` as "check.cpu") : key;
}

/** A check's figure in the unit that check measures (a ratio, ms, a duration, a count). */
export function checkValue(key: string, value: number | null, locale: string): string | null {
    if (value === null) return null;
    switch (key) {
        case "cpu":
        case "memory":
        case "disk":
        case "db_connections":
        case "redis_memory":
            return formatPercent(value, locale);
        case "error_rate":
            return formatPercent(value, locale, 1);
        case "queue_oldest":
        case "worker":
            return value > 0 ? formatDuration(value, locale) : null;
        case "latency":
            return formatMs(value, locale);
        case "backup_age":
            return formatDuration(value * 3600, locale);
        default:
            return formatNumber(value, locale);
    }
}

/** One header pill's text: the check name plus its figure. */
export function checkText(check: InfraCheck, t: Translate, locale: string): string {
    const name = checkName(check, t);
    const figure = checkValue(check.key, check.value, locale);
    return figure === null ? name : `${name} ${figure}`;
}
