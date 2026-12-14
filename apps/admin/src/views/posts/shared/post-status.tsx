"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { StatusBadge } from "#/components/StatusBadge";
import { formatDateTime } from "#/lib/format";
import { statusTone } from "#/lib/posts/post-helpers";
import type { PostDisplayStatus } from "#/lib/queries/posts";

/**
 * A post's display status pill (Published / Hidden / Draft / Scheduled / Trash). A scheduled post
 * names its Jalali publish time as the pill's tooltip, and a dot follows when the draft holds edits
 * the store does not show yet. The dot carries its meaning as text for screen readers and as a
 * tooltip, so it never relies on colour alone.
 */
export function PostStatus({
    status,
    unpublished,
    scheduledAt = null,
}: {
    status: PostDisplayStatus;
    unpublished: boolean;
    /** The scheduled publish time (ISO), shown when the post is scheduled. */
    scheduledAt?: string | null;
}) {
    const t = useTranslations("Posts");
    const locale = useLocale() as Locale;
    const showDot = unpublished && (status === "published" || status === "hidden");
    const when =
        status === "scheduled" && scheduledAt !== null ? t("scheduledFor", { date: formatDateTime(scheduledAt, locale) }) : null;
    return (
        <span className="inline-flex items-center gap-2">
            <span title={when ?? undefined}>
                <StatusBadge tone={statusTone(status)}>{t(`status.${status}`)}</StatusBadge>
                {when !== null ? <span className="sr-only">{when}</span> : null}
            </span>
            {showDot ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground text-meta" title={t("unpublishedChanges")}>
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-changed" />
                    <span className="sr-only">{t("unpublishedChanges")}</span>
                </span>
            ) : null}
        </span>
    );
}
