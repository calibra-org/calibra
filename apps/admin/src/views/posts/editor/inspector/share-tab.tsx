"use client";

import { POST_FIELD_MAX, type PostDocument, postExcerpt } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo } from "react";
import { Controller, type FieldPath, useFormContext, useWatch } from "react-hook-form";

import { localizedName, readLocalized, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { MediaFieldPreview } from "#/components/media-picker";
import { Field } from "#/components/record/field";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Input } from "#/components/ui/input";
import { Progress } from "#/components/ui/progress";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { postCommentsHref } from "#/lib/posts/comments";
import { type SeoCheck, type SeoCheckId, seoChecks, seoScore } from "#/lib/posts/seo-checks";
import { buildSerp, serpFullDescription } from "#/lib/posts/serp";
import type { AdminPost } from "#/lib/queries/posts";
import { SEO_DESCRIPTION_SOFT_MAX, SEO_DESCRIPTION_SOFT_MIN, shopHost } from "#/lib/seo";
import { useShopInfo } from "#/lib/shop/shop-info-context";

import type { PostMetaValues } from "../form";
import { FieldCounter, InspectorGroup, SummaryRow, useCounterVisibility } from "../inspector-section";
import { SeoChecklist, SerpPreview, SocialCardPreview } from "../seo-panel";

import type { InspectorAccess } from "./access";

/**
 * The SEO checklist over the meta form as typed and the body (the editing language), for the
 * «جست‌وجو و اشتراک» tab and the readiness line's «n پیشنهاد سئو».
 */
export function usePostSeoChecks(post: AdminPost, document: PostDocument, title: string): SeoCheck[] {
    const form = useFormContext<PostMetaValues>();
    const { editingLocale } = useEditingLocale();
    const [seoTitle, seoDescription, focusKeyword, slug] = useWatch({
        control: form.control,
        name: [
            localizedName("seoTitle", editingLocale) as FieldPath<PostMetaValues>,
            localizedName("seoDescription", editingLocale) as FieldPath<PostMetaValues>,
            localizedName("focusKeyword", editingLocale) as FieldPath<PostMetaValues>,
            "slug",
        ],
    }) as [string | undefined, string | undefined, string | undefined, string | undefined];
    return useMemo(
        () =>
            seoChecks({
                document,
                title,
                seoTitle: seoTitle ?? "",
                slug: slug ?? post.slug,
                seoDescription: seoDescription ?? "",
                focusKeyword: focusKeyword ?? "",
            }),
        [document, title, seoTitle, slug, post.slug, seoDescription, focusKeyword],
    );
}

/** Focuses a form control by id (a click on the search preview's title or description). */
function focusById(id: string) {
    document.getElementById(id)?.focus();
}

/**
 * The «جست‌وجو و اشتراک» tab: how the post shows in search (the preview first, then the search
 * title, the description with its length bar, the focus keyword), the link card for messengers with
 * its image on one line, indexing (closed), and the SEO checklist with its score in the header.
 */
export function ShareTab({
    post,
    access,
    errors,
    document,
    title,
    checks,
    onCheck,
    onFixTypography,
}: {
    post: AdminPost;
    access: InspectorAccess;
    errors: Record<string, string>;
    document: PostDocument;
    /** The post title in the editing language, as typed. */
    title: string;
    /** The SEO checks ({@link usePostSeoChecks}, run once by the inspector for this tab and the readiness line). */
    checks: readonly SeoCheck[];
    onCheck: (id: SeoCheckId) => void;
    onFixTypography: () => void;
}) {
    const t = useTranslations("PostEditor");
    const locale = useLocale() as Locale;
    const form = useFormContext<PostMetaValues>();
    const { editingLocale, mainLocale, direction } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const values = useWatch({ control: form.control }) as PostMetaValues;
    const shop = useShopInfo();
    const auto = useMemo(() => postExcerpt(document), [document]);
    const seoTitle = readLocalized(values.seoTitle, editingLocale);
    const seoDescription = readLocalized(values.seoDescription, editingLocale);
    const excerpt = readLocalized(values.excerpt, editingLocale);
    const focusKeyword = readLocalized(values.focusKeyword, editingLocale);
    const slug = values.slug ?? post.slug;
    const locked = access.metaLocked || access.trashed;
    const ids = { seoTitle: useId(), seoDescription: useId(), focus: useId(), noindex: useId(), comments: useId() };
    const name = (field: "seoTitle" | "seoDescription" | "focusKeyword") =>
        localizedName(field, editingLocale) as FieldPath<PostMetaValues>;
    const titleCounter = useCounterVisibility(seoTitle.length, POST_FIELD_MAX.seoTitle);
    const descriptionCounter = useCounterVisibility(seoDescription.length, POST_FIELD_MAX.seoDescription);

    const serp = buildSerp({
        seoTitle,
        title,
        shopName: shop?.name ?? null,
        seoDescription,
        excerpt,
        autoExcerpt: auto,
        host: shopHost(shop?.storefrontUrl ?? null),
        slug,
        localePrefix: editingLocale === mainLocale ? "" : `/${editingLocale}`,
    });
    const score = seoScore(checks);
    const inRange = seoDescription.length >= SEO_DESCRIPTION_SOFT_MIN && seoDescription.length <= SEO_DESCRIPTION_SOFT_MAX;

    return (
        <>
            <InspectorGroup id="search" title={t("share.search")} hint={t("seo.searchHint")}>
                <SerpPreview
                    serp={serp}
                    dir={direction}
                    lang={editingLocale}
                    hideCaption
                    onTitleClick={locked ? undefined : () => focusById(ids.seoTitle)}
                    onDescriptionClick={locked ? undefined : () => focusById(ids.seoDescription)}
                />
                <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3" data-field="seo-search">
                    <div className="contents" {...titleCounter.handlers}>
                        <Field
                            label={t("seo.title")}
                            htmlFor={ids.seoTitle}
                            name={name("seoTitle")}
                            error={errors[`seoTitle.${editingLocale}`]}
                            labelEnd={
                                <FieldCounter
                                    length={seoTitle.length}
                                    max={POST_FIELD_MAX.seoTitle}
                                    visible={titleCounter.visible}
                                />
                            }
                        >
                            <Input
                                id={ids.seoTitle}
                                {...textProps}
                                maxLength={POST_FIELD_MAX.seoTitle}
                                placeholder={title.trim() || undefined}
                                {...form.register(name("seoTitle"))}
                            />
                        </Field>
                    </div>
                    <div className="contents" {...descriptionCounter.handlers}>
                        <Field
                            label={t("share.description")}
                            htmlFor={ids.seoDescription}
                            name={name("seoDescription")}
                            error={errors[`seoDescription.${editingLocale}`]}
                            labelEnd={
                                <FieldCounter
                                    length={seoDescription.length}
                                    max={POST_FIELD_MAX.seoDescription}
                                    soft={SEO_DESCRIPTION_SOFT_MAX}
                                    visible={descriptionCounter.visible}
                                />
                            }
                        >
                            <Textarea
                                id={ids.seoDescription}
                                {...textProps}
                                rows={3}
                                maxLength={POST_FIELD_MAX.seoDescription}
                                placeholder={excerpt.trim() || auto || undefined}
                                className="max-h-48 resize-none [field-sizing:content]"
                                {...form.register(name("seoDescription"))}
                            />
                            <Progress
                                value={(seoDescription.length / SEO_DESCRIPTION_SOFT_MAX) * 100}
                                tone={inRange ? "success" : "warning"}
                                className="h-0.5 bg-border"
                                aria-label={t("share.descriptionLength")}
                                data-testid="post-seo-description-meter"
                            />
                        </Field>
                    </div>
                </fieldset>
                <fieldset disabled={access.trashed} className="min-w-0">
                    <Field
                        label={t("seo.keyword")}
                        htmlFor={ids.focus}
                        name={name("focusKeyword")}
                        error={errors[`focusKeyword.${editingLocale}`]}
                        labelAddon={<HelperTooltip>{t("seo.keywordHint")}</HelperTooltip>}
                    >
                        <Input
                            id={ids.focus}
                            {...textProps}
                            maxLength={POST_FIELD_MAX.focusKeyword}
                            {...form.register(name("focusKeyword"))}
                            data-testid="post-focus-keyword"
                        />
                    </Field>
                </fieldset>
            </InspectorGroup>

            <InspectorGroup id="social" title={t("share.social")} hint={t("seo.socialHint")}>
                <SocialCardPreview
                    imageUrl={values.ogImage?.url || values.cover?.url || null}
                    siteName={shop?.name ?? shopHost(shop?.storefrontUrl ?? null)}
                    title={seoTitle.trim() || title.trim()}
                    description={serpFullDescription({ seoDescription, excerpt, autoExcerpt: auto }).text}
                    dir={direction}
                    lang={editingLocale}
                    hideCaption
                />
                <fieldset disabled={locked} className="min-w-0" data-field="ogImage">
                    <Controller
                        control={form.control}
                        name="ogImage"
                        render={({ field }) => (
                            <MediaFieldPreview
                                variant="row"
                                label={t("share.social")}
                                value={field.value}
                                onChange={field.onChange}
                                previewSize="large"
                                disabled={locked}
                                emptyHint={values.cover ? t("share.ogFromCover") : t("share.ogNone")}
                                emptyLabel={t("share.ogChoose")}
                                filledLabel={t("share.ogCustom")}
                            />
                        )}
                    />
                </fieldset>
            </InspectorGroup>

            <InspectorGroup
                id="indexing"
                collapsible
                title={t("share.indexing")}
                summary={values.noindex ? t("share.notIndexed") : t("share.indexed")}
                summaryTone={values.noindex ? "warning" : "muted"}
                testId="post-indexing"
            >
                <fieldset disabled={locked} className="min-w-0">
                    <Controller
                        control={form.control}
                        name="noindex"
                        render={({ field }) => (
                            <SummaryRow
                                label={<label htmlFor={ids.noindex}>{t("share.engines")}</label>}
                                hint={t("seo.noindexHint")}
                                labelWidth="wide"
                                value={
                                    <span className={field.value ? "text-warning" : undefined}>
                                        {field.value ? t("share.notIndexed") : t("share.indexed")}
                                    </span>
                                }
                                action={
                                    <Switch
                                        id={ids.noindex}
                                        checked={!field.value}
                                        disabled={locked}
                                        onCheckedChange={(next) => field.onChange(!next)}
                                        data-testid="post-indexed-switch"
                                    />
                                }
                            />
                        )}
                    />
                </fieldset>
            </InspectorGroup>

            <InspectorGroup
                id="comments"
                collapsible
                title={t("comments.title")}
                summary={values.commentsEnabled ? t("comments.open") : t("comments.closed")}
                summaryTone="muted"
                testId="post-comments"
            >
                <fieldset disabled={locked} className="flex min-w-0 flex-col gap-2">
                    <Controller
                        control={form.control}
                        name="commentsEnabled"
                        render={({ field }) => (
                            <SummaryRow
                                label={<label htmlFor={ids.comments}>{t("comments.allow")}</label>}
                                hint={t("comments.hint")}
                                labelWidth="wide"
                                value={field.value ? t("comments.open") : t("comments.closed")}
                                action={
                                    <Switch
                                        id={ids.comments}
                                        checked={field.value}
                                        disabled={locked}
                                        onCheckedChange={(next) => field.onChange(next)}
                                        data-testid="post-comments-switch"
                                    />
                                }
                            />
                        )}
                    />
                    {post.comments_count > 0 ? (
                        <Link
                            prefetch={false}
                            href={postCommentsHref(post.id) as never}
                            className="self-start rounded-sm text-meta text-link outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                        >
                            {t("comments.manage", { count: formatNumber(post.comments_count, locale) })}
                        </Link>
                    ) : null}
                </fieldset>
            </InspectorGroup>

            <InspectorGroup
                id="checklist"
                title={t("seo.checklist")}
                hint={t("seo.checklistHint")}
                action={
                    <span
                        className="inline-flex h-5 items-center rounded-sm bg-inset px-1.5 text-micro text-muted-foreground tabular-nums"
                        title={t("seo.score", {
                            passed: formatNumber(score.passed, locale),
                            total: formatNumber(score.total, locale),
                        })}
                        data-testid="post-seo-score"
                    >
                        <bdi dir="ltr">
                            {formatNumber(score.passed, locale)}/{formatNumber(score.total, locale)}
                        </bdi>
                    </span>
                }
            >
                <SeoChecklist
                    document={document}
                    title={title}
                    seoTitle={seoTitle}
                    slug={slug}
                    seoDescription={seoDescription}
                    focusKeyword={focusKeyword}
                    onFixTypography={onFixTypography}
                    canFix={!access.trashed}
                    checks={checks}
                    onCheck={locked ? undefined : onCheck}
                    split
                />
            </InspectorGroup>
        </>
    );
}
