"use client";

import type { PostDocument } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { Button } from "#/components/ui/button";
import { formatDate, formatDateTime, formatNumber } from "#/lib/format";
import { outlineHeadings, postStats } from "#/lib/posts/post-text";
import type { AdminPost } from "#/lib/queries/posts";
import { cn } from "#/lib/utils";

import { InspectorGroup, SubLabel } from "../inspector-section";
import { PostOutline } from "../post-outline";

/** The outline lists this many headings before «همه (n)». */
const OUTLINE_PREVIEW = 8;

/** Past this share of the shop's post cap, the quota reads amber. */
const QUOTA_WARN_RATIO = 0.9;

/**
 * «پیشرفته» (feature F3), closed by default: the draft's live numbers (words, reading time,
 * headings, links in and out of the shop, images and those still without alt text, which jumps to
 * the first one), the post's dates, its live version and the shop's post quota, then the outline.
 * Everything reads the body as of the last pause in typing, never per keystroke.
 */
export function AdvancedGroup({
    post,
    document,
    onJump,
}: {
    post: AdminPost;
    document: PostDocument;
    onJump: (block: number) => void;
}) {
    const t = useTranslations("PostEditor");
    const locale = useLocale() as Locale;
    const stats = useMemo(() => postStats(document, locale), [document, locale]);
    const headings = useMemo(() => outlineHeadings(document), [document]);
    const [allHeadings, setAllHeadings] = useState(false);
    const n = (value: number) => formatNumber(value, locale);
    const minutes = t("details.minutes", { count: n(stats.readingMinutes) });
    const quotaWarn = post.limits.used >= post.limits.max_posts * QUOTA_WARN_RATIO;
    const shownHeadings = allHeadings ? headings : headings.slice(0, OUTLINE_PREVIEW);

    return (
        <InspectorGroup
            id="advanced"
            collapsible
            title={t("advanced.title")}
            summary={t("advanced.summary", { words: n(stats.words), minutes })}
            testId="post-advanced"
        >
            <KeyValueList>
                <KeyValue label={t("details.words")} value={<span className="tabular-nums">{n(stats.words)}</span>} />
                <KeyValue label={t("details.readingTime")} value={minutes} />
                <KeyValue label={t("advanced.headings")} value={<span className="tabular-nums">{n(stats.headings)}</span>} />
                <KeyValue
                    label={t("advanced.links")}
                    value={t("advanced.linksValue", { internal: n(stats.internalLinks), external: n(stats.externalLinks) })}
                />
                <KeyValue label={t("advanced.images")} value={<span className="tabular-nums">{n(stats.images)}</span>} />
                <KeyValue
                    label={t("advanced.imagesWithoutAlt")}
                    value={
                        stats.firstImageWithoutAlt === null ? (
                            <span className="tabular-nums">{n(0)}</span>
                        ) : (
                            <button
                                type="button"
                                onClick={() => onJump(stats.firstImageWithoutAlt!)}
                                className="rounded-sm text-warning tabular-nums outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                                data-testid="post-advanced-missing-alt"
                            >
                                {n(stats.imagesWithoutAlt)}
                            </button>
                        )
                    }
                />
                <KeyValue
                    label={t("details.published")}
                    value={post.published_at === null ? t("details.never") : formatDate(post.published_at, locale)}
                    title={post.published_at === null ? undefined : formatDateTime(post.published_at, locale)}
                />
                <KeyValue
                    label={t("details.updated")}
                    value={formatDate(post.updated_at, locale)}
                    title={formatDateTime(post.updated_at, locale)}
                />
                {post.live === null ? null : <KeyValue label={t("details.version")} value={n(post.live.number)} />}
                <KeyValue
                    label={t("details.limit")}
                    value={
                        <span className={cn("tabular-nums", quotaWarn && "text-warning")}>
                            {t("details.limitValue", { used: n(post.limits.used), max: n(post.limits.max_posts) })}
                        </span>
                    }
                />
            </KeyValueList>
            <div className="flex flex-col gap-1.5 pt-1">
                <SubLabel>{t("outline.title")}</SubLabel>
                <PostOutline headings={shownHeadings} onJump={onJump} className="-mx-1.5" />
                {headings.length > OUTLINE_PREVIEW ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="self-start"
                        onClick={() => setAllHeadings((all) => !all)}
                    >
                        {allHeadings ? t("advanced.showLess") : t("advanced.showAll", { count: n(headings.length) })}
                    </Button>
                ) : null}
            </div>
        </InspectorGroup>
    );
}
