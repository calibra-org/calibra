"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Disclosure } from "#/components/record/disclosure";
import { Button } from "#/components/ui/button";
import { AlertTriangle, CheckCircle2, Info, Wand2 } from "#/icons";
import { formatNumber } from "#/lib/format";
import { type SeoCheck, type SeoCheckId, type SeoCheckInput, seoChecks, seoScore } from "#/lib/posts/seo-checks";
import type { Serp } from "#/lib/posts/serp";
import { cn } from "#/lib/utils";

/**
 * A search-result look-alike (blog spec §5.3): the breadcrumb `host › blog › slug`, the blue title
 * cut at 60 characters and the grey description cut at 160. It only illustrates: search engines cut
 * by width and pick what they show.
 */
export function SerpPreview({
    serp,
    dir,
    lang,
    hideCaption = false,
    onTitleClick,
    onDescriptionClick,
}: {
    serp: Serp;
    dir: "rtl" | "ltr";
    lang: string;
    /** The host's title already says what this is: keep the caption for screen readers only. */
    hideCaption?: boolean;
    /** A click on the title (or the description) goes to the field that sets it. */
    onTitleClick?: () => void;
    onDescriptionClick?: () => void;
}) {
    const t = useTranslations("PostEditor.seo");
    const title = serp.title || t("snippetNoTitle");
    const description = serp.description || t("snippetNoDescription");
    const jump = "rounded-sm text-start outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring";
    return (
        <figure className="flex flex-col gap-1.5" data-testid="post-serp">
            <figcaption className={cn("text-muted-foreground text-meta", hideCaption && "sr-only")}>{t("snippet")}</figcaption>
            <div className="flex flex-col gap-0.5 rounded-md bg-inset px-3 py-2.5" dir={dir} lang={lang}>
                <span className="block truncate text-muted-foreground text-meta" dir="ltr">
                    {serp.breadcrumb.map((part, index) => (
                        <span key={`${part}-${index}`}>
                            {index > 0 ? <span aria-hidden="true">{" › "}</span> : null}
                            <bdi>{part}</bdi>
                        </span>
                    ))}
                </span>
                {onTitleClick === undefined ? (
                    <span className="text-body text-link leading-snug">{title}</span>
                ) : (
                    <button type="button" onClick={onTitleClick} className={cn("text-body text-link leading-snug", jump)}>
                        {title}
                    </button>
                )}
                {onDescriptionClick === undefined ? (
                    <span className="text-muted-foreground text-ui">{description}</span>
                ) : (
                    <button type="button" onClick={onDescriptionClick} className={cn("text-muted-foreground text-ui", jump)}>
                        {description}
                    </button>
                )}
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
    hideCaption = false,
}: {
    imageUrl: string | null;
    siteName: string;
    title: string;
    description: string;
    dir: "rtl" | "ltr";
    lang: string;
    /** The host's title already says what this is: keep the caption for screen readers only. */
    hideCaption?: boolean;
}) {
    const t = useTranslations("PostEditor.seo");
    return (
        <figure className="flex flex-col gap-1.5" data-testid="post-social-card">
            <figcaption className={cn("text-muted-foreground text-meta", hideCaption && "sr-only")}>
                {t("socialPreview")}
            </figcaption>
            <div className="flex gap-2 rounded-md bg-inset p-2.5" dir={dir} lang={lang}>
                <span className="w-0.5 shrink-0 rounded-full bg-border-strong" aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate font-medium text-meta text-muted-foreground">{siteName}</span>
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

/** The checks a click can fix: a field (keyword, search title and description, the address) or a block of the body. */
export const SEO_CHECK_TARGETS: ReadonlySet<SeoCheckId> = new Set<SeoCheckId>([
    "keywordSet",
    "keywordInTitle",
    "keywordInSlug",
    "keywordInIntro",
    "metaDescription",
    "imageAlt",
    "headingSkipped",
    "headingH2First",
]);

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
    checks: given,
    split = false,
    onCheck,
}: SeoCheckInput & {
    onFixTypography: () => void;
    canFix: boolean;
    /** The checks already run by the host (it shows the score); run here when left out. */
    checks?: readonly SeoCheck[];
    /**
     * List what needs attention, and fold the passing checks under «{n} مورد درست». The host shows
     * the score itself, so the line above the list is left out.
     */
    split?: boolean;
    /** Goes to what fixes a failing check in {@link SEO_CHECK_TARGETS} (its field, or its block); other rows stay text. */
    onCheck?: (id: SeoCheckId) => void;
}) {
    const t = useTranslations("PostEditor.seo");
    const locale = useLocale() as Locale;
    const own = useMemo(
        () => (given === undefined ? seoChecks({ document, title, seoTitle, slug, seoDescription, focusKeyword }) : null),
        [given, document, title, seoTitle, slug, seoDescription, focusKeyword],
    );
    const checks = given ?? own ?? [];
    const score = seoScore(checks);
    const message = useCheckMessage();
    const row = (check: SeoCheck) => {
        const Icon = ICONS[check.status];
        return (
            <li key={check.id} className="flex items-start gap-2 text-ui" data-check={check.id} data-status={check.status}>
                <Icon className={cn("mt-0.5 size-3.5 shrink-0", TONES[check.status])} aria-hidden="true" />
                <span className="sr-only">{t(`status.${check.status}`)}</span>
                {check.status !== "pass" && onCheck !== undefined && SEO_CHECK_TARGETS.has(check.id) ? (
                    <button
                        type="button"
                        onClick={() => onCheck(check.id)}
                        data-testid={`post-seo-check-${check.id}`}
                        className="min-w-0 flex-1 rounded-sm text-start outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                        {message(check)}
                    </button>
                ) : (
                    <span className="min-w-0 flex-1">{message(check)}</span>
                )}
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
    };
    if (split) {
        const open = checks.filter((check) => check.status !== "pass");
        const passed = checks.filter((check) => check.status === "pass");
        return (
            <div className="flex flex-col gap-2" data-testid="post-seo-checklist">
                {open.length > 0 ? <ul className="flex flex-col gap-1.5">{open.map(row)}</ul> : null}
                {passed.length > 0 ? (
                    <Disclosure label={t("passedCount", { count: passed.length, shown: formatNumber(passed.length, locale) })}>
                        <ul className="flex flex-col gap-1.5">{passed.map(row)}</ul>
                    </Disclosure>
                ) : null}
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-2" data-testid="post-seo-checklist">
            <p className="text-muted-foreground text-meta">
                {t("score", { passed: formatNumber(score.passed, locale), total: formatNumber(score.total, locale) })}
            </p>
            <ul className="flex flex-col gap-1.5">{checks.map(row)}</ul>
        </div>
    );
}
