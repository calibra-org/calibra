"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { CountTabs } from "#/components/CountTabs";
import { type AdminPostCounts, POST_TABS, type PostTab } from "#/lib/queries/posts";

/** All / Published / Scheduled / Drafts / Hidden / Pinned / Trash, each with its count from `GET posts/counts`. */
export function PostStatusTabs({
    value,
    onChange,
    counts,
    locale,
}: {
    value: PostTab;
    onChange: (next: PostTab) => void;
    counts: AdminPostCounts | undefined;
    locale: Locale;
}) {
    const t = useTranslations("Posts");
    return (
        <CountTabs
            value={value}
            onChange={onChange}
            locale={locale}
            aria-label={t("tabsLabel")}
            tabs={POST_TABS.map((key) => ({ key, label: t(`tabs.${key}`), count: counts?.[key] }))}
        />
    );
}
