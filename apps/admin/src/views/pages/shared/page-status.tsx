"use client";

import { useTranslations } from "next-intl";

import { StatusBadge } from "#/components/StatusBadge";
import { statusTone } from "#/lib/pages/page-helpers";
import type { PageDisplayStatus } from "#/lib/queries/pages";

/**
 * A page's display status pill (Published / Hidden / Draft / Scheduled / Trash), plus a dot when the
 * Composer holds edits the store does not show yet. The dot carries its meaning as text for screen
 * readers and as a tooltip, so it never relies on colour alone.
 */
export function PageStatus({ status, unpublished }: { status: PageDisplayStatus; unpublished: boolean }) {
    const t = useTranslations("Pages");
    const showDot = unpublished && status !== "trashed" && status !== "draft";
    return (
        <span className="inline-flex items-center gap-2">
            <StatusBadge tone={statusTone(status)}>{t(`status.${status}`)}</StatusBadge>
            {showDot ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground text-meta" title={t("unpublishedChanges")}>
                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-changed" />
                    <span className="sr-only">{t("unpublishedChanges")}</span>
                </span>
            ) : null}
        </span>
    );
}
