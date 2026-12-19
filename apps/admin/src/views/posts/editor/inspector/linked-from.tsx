"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { Skeleton } from "#/components/ui/skeleton";
import { formatNumber } from "#/lib/format";
import { groupReferences } from "#/lib/pages/page-helpers";
import { usePostReferences } from "#/lib/queries/posts";
import { PageReferenceList } from "#/views/pages/shared/page-references";

import { InspectorGroup } from "../inspector-section";

/**
 * «لینک‌های ورودی» (feature F5): every place that links to this post (other posts, content pages,
 * the shop design), one row per place, each opening where the link can be edited. Closed by default;
 * its header says how many places (or «هیچ‌جا») while closed.
 */
export function LinkedFrom({ postId }: { postId: number }) {
    const t = useTranslations("PostEditor.linkedFrom");
    const locale = useLocale() as Locale;
    /** One small request, so the closed header can say «۳ صفحه» / «هیچ‌جا» before the group opens. */
    const references = usePostReferences(postId, true);
    const places = references.data === undefined ? null : groupReferences(references.data).length;

    let summary: string | undefined;
    if (places !== null)
        summary = places === 0 ? t("none") : t("summary", { count: places, shown: formatNumber(places, locale) });

    return (
        <InspectorGroup id="linked-from" collapsible title={t("title")} summary={summary} testId="post-linked-from">
            {references.isPending ? (
                <div className="flex flex-col gap-2" aria-busy="true">
                    <Skeleton className="h-8" />
                    <Skeleton className="h-8" />
                </div>
            ) : references.isError ? (
                <p className="text-danger text-meta">{t("loadError")}</p>
            ) : references.data === undefined || references.data.length === 0 ? (
                <p className="text-meta text-muted-foreground" data-testid="post-linked-from-empty">
                    {t("empty")}
                </p>
            ) : (
                <PageReferenceList references={references.data} />
            )}
        </InspectorGroup>
    );
}
