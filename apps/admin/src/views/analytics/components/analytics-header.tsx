"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { PageHeader } from "#/components/PageHeader";
import { formatRelativeTime } from "#/lib/format";

/**
 * The header every analytics report renders: the shared `PageHeader` with the report's cache
 * freshness ("updated X ago", from its `generated_at`) as a quiet meta line in the subtitle — the
 * one refresh control lives in the toolbar. The line is always rendered (a blank placeholder until
 * the report lands), so the title row never shifts when the timestamp arrives.
 */
export function AnalyticsHeader({
    title,
    subtitle,
    generatedAt,
}: {
    title: ReactNode;
    /** An optional description ahead of the freshness note. */
    subtitle?: ReactNode;
    generatedAt?: string | null;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const updated = generatedAt ? t("updated", { when: formatRelativeTime(generatedAt, locale) }) : null;
    return (
        <PageHeader
            title={title}
            subtitle={
                <span className="flex flex-wrap items-center gap-x-2">
                    {subtitle}
                    {subtitle !== undefined && updated !== null ? <span aria-hidden="true">·</span> : null}
                    <span className="text-meta tabular-nums">{updated ?? " "}</span>
                </span>
            }
        />
    );
}
