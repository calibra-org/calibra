"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useTranslations } from "next-intl";

import { CountTabs } from "#/components/CountTabs";
import { type AdminPageCounts, PAGE_TABS, type PageTab } from "#/lib/queries/pages";

/** All / Published / Hidden / Drafts / Trash, each with its count from `GET pages/counts`. */
export function PageStatusTabs({
    value,
    onChange,
    counts,
    locale,
}: {
    value: PageTab;
    onChange: (next: PageTab) => void;
    counts: AdminPageCounts | undefined;
    locale: Locale;
}) {
    const t = useTranslations("Pages");
    return (
        <CountTabs
            value={value}
            onChange={onChange}
            locale={locale}
            listClassName="gap-6"
            aria-label={t("tabsLabel")}
            tabs={PAGE_TABS.map((key) => ({ key, label: t(`tabs.${key}`), count: counts?.[key] }))}
        />
    );
}
