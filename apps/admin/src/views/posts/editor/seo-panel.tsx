"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Button } from "#/components/ui/button";
import { AlertTriangle, CheckCircle2, Info, Wand2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type SeoCheck, type SeoCheckInput, seoChecks, seoScore } from "#/lib/posts/seo-checks";
import type { Serp } from "#/lib/posts/serp";
import { cn } from "#/lib/utils";

/**
 * A search-result look-alike (blog spec §5.3): the breadcrumb `host › blog › slug`, the blue title
 * cut at 60 characters and the grey description cut at 160. It only illustrates: search engines cut
 * by width and pick what they show.
 */
export function SerpPreview({ serp, dir, lang }: { serp: Serp; dir: "rtl" | "ltr"; lang: string }) {
    const t = useTranslations("PostEditor.seo");
    return (
        <figure className="flex flex-col gap-1.5" data-testid="post-serp">
            <figcaption className="text-muted-foreground text-meta">{t("snippet")}</figcaption>
            <div className="flex flex-col gap-0.5 rounded-md bg-inset px-3 py-2.5" dir={dir} lang={lang}>
                <span className="block truncate text-muted-foreground text-meta" dir="ltr">
                    {serp.breadcrumb.map((part, index) => (
                        <span key={`${part}-${index}`}>
                            {index > 0 ? <span aria-hidden="true">{" › "}</span> : null}
                            <bdi>{part}</bdi>
                        </span>
                    ))}
                </span>
                <span className="text-body text-link leading-snug">{serp.title || t("snippetNoTitle")}</span>
                <span className="text-muted-foreground text-ui">{serp.description || t("snippetNoDescription")}</span>
            </div>
            {serp.titleCut || serp.descriptionCut ? <p className="text-muted-foreground text-meta">{t("snippetCut")}</p> : null}
        </figure>
    );
}

/**
 * The link card a messenger shows (Telegram's layout): site name, title, description and the
 * picture at 1.91:1 (the social image, else the featured image).
 */
export function SocialCardPreview({
    imageUrl,
    siteName,
    title,
    description,
    dir,
    lang,
}: {
    imageUrl: string | null;
    siteName: string;
    title: string;
    description: string;
    dir: "rtl" | "ltr";
    lang: string;
}) {
    const t = useTranslations("PostEditor.seo");
    return (
        <figure className="flex flex-col gap-1.5" data-testid="post-social-card">
            <figcaption className="text-muted-foreground text-meta">{t("socialPreview")}</figcaption>
            <div className="flex gap-2 rounded-md bg-inset p-2.5" dir={dir} lang={lang}>
                <span className="w-0.5 shrink-0 rounded-full bg-link" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate font-medium text-link text-meta">{siteName}</span>
                    <span className="line-clamp-2 font-medium text-ui">{title || t("snippetNoTitle")}</span>
                    {description ? <span className="line-clamp-3 text-muted-foreground text-meta">{description}</span> : null}
                    {imageUrl ? (
                        // oxlint-disable-next-line nextjs/no-img-element -- a media-library URL in a decorative preview; next/image adds nothing here
                        <img
                            src={imageUrl}
                            alt=""
                            className="mt-1 aspect-[1.91/1] w-full rounded-sm object-cover"
                            loading="lazy"
                            decoding="async"
                        />
                    ) : (
                        <span className="mt-1 text-faint text-meta">{t("socialNoImage")}</span>
                    )}
                </div>
            </div>
        </figure>
    );
}

const ICONS = { pass: CheckCircle2, warn: AlertTriangle, info: Info } as const;
const TONES = { pass: "text-success", warn: "text-warning", info: "text-muted-foreground" } as const;

/** The message for one check (its `reason` picks the variant; `count` fills the number). */
function useCheckMessage() {
    const t = useTranslations("PostEditor.seo.checks");
    const locale = useLocale() as Locale;
    return (check: SeoCheck): string => {
        const count = check.count ?? 0;
        const values = { count, shown: formatNumber(count, locale) };
        if (check.id === "metaDescription") return t(`metaDescription.${check.reason ?? "ok"}`, values);
        if (check.id === "keywordSet") return t("keywordSet");
        return t(`${check.id}.${check.status === "pass" ? "pass" : "fail"}`, values);
    };
}

/**
 * «بررسی سئو» (blog spec §5.3): each check as pass / warn / info with one plain line, never
 * blocking. The typography row offers «اصلاح», which runs the Persian fixer over the post.
 */
export function SeoChecklist({
    document,
    title,
    seoTitle,
    slug,
    seoDescription,
    focusKeyword,
    onFixTypography,
    canFix,
}: SeoCheckInput & {
    onFixTypography: () => void;
    canFix: boolean;
}) {
    const t = useTranslations("PostEditor.seo");
    const locale = useLocale() as Locale;
    const checks = useMemo(
        () => seoChecks({ document, title, seoTitle, slug, seoDescription, focusKeyword }),
        [document, title, seoTitle, slug, seoDescription, focusKeyword],
    );
    const score = seoScore(checks);
    const message = useCheckMessage();
    return (
        <div className="flex flex-col gap-2" data-testid="post-seo-checklist">
            <p className="text-muted-foreground text-meta">
                {t("score", { passed: formatNumber(score.passed, locale), total: formatNumber(score.total, locale) })}
            </p>
            <ul className="flex flex-col gap-1.5">
                {checks.map((check) => {
                    const Icon = ICONS[check.status];
                    return (
                        <li
                            key={check.id}
                            className="flex items-start gap-2 text-ui"
                            data-check={check.id}
                            data-status={check.status}
                        >
                            <Icon className={cn("mt-0.5 size-3.5 shrink-0", TONES[check.status])} aria-hidden="true" />
                            <span className="sr-only">{t(`status.${check.status}`)}</span>
                            <span className="min-w-0 flex-1">{message(check)}</span>
                            {check.id === "typography" && check.status === "warn" && canFix ? (
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={onFixTypography}
                                    data-testid="post-seo-fix-typography"
                                >
                                    <Wand2 aria-hidden="true" />
                                    {t("fix")}
                                </Button>
                            ) : null}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
