"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";

import { TaxonomyField, type TaxonomyId } from "#/components/business/taxonomy-field";
import { formatNumber } from "#/lib/format";
import { usePostCategorySource, usePostTagSource } from "#/lib/queries/post-taxonomy";

import { type PostMetaValues, primaryAmong } from "../form";
import { InspectorGroup, SubLabel } from "../inspector-section";

import { RelatedPostsField } from "./related-posts";

/**
 * «دسته‌بندی»: the categories, the star on a chip marking the primary one (the post's breadcrumb and
 * section; feature F6), the tags, then the hand-picked related posts (feature F10). Open by default;
 * closed, it says how many categories and tags it holds.
 */
export function OrganizeGroup({ postId, locked, errors }: { postId: number; locked: boolean; errors: Record<string, string> }) {
    const t = useTranslations("PostEditor");
    const locale = useLocale() as Locale;
    const form = useFormContext<PostMetaValues>();
    const categoryIds = useWatch({ control: form.control, name: "categoryIds" }) ?? [];
    const tagIds = useWatch({ control: form.control, name: "tagIds" }) ?? [];
    const primaryCategoryId = useWatch({ control: form.control, name: "primaryCategoryId" }) ?? null;
    const categorySource = usePostCategorySource();
    const tagSource = usePostTagSource(tagIds);
    const ids = { categories: useId(), categoriesLabel: useId(), tags: useId(), tagsLabel: useId() };
    const categoryError = errors.categoryIds ?? errors.primaryCategoryId;

    const summary =
        categoryIds.length === 0 && tagIds.length === 0
            ? t("organize.empty")
            : t("organize.summary", {
                  categories: formatNumber(categoryIds.length, locale),
                  tags: formatNumber(tagIds.length, locale),
              });

    return (
        <InspectorGroup
            id="organize"
            collapsible
            defaultOpen
            title={t("organize.title")}
            summary={summary}
            testId="post-organize"
        >
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
                <div className="flex min-w-0 flex-col gap-2" data-field="categoryIds">
                    <SubLabel id={ids.categoriesLabel}>{t("fields.categories")}</SubLabel>
                    <Controller
                        control={form.control}
                        name="categoryIds"
                        render={({ field }) => (
                            <TaxonomyField
                                id={ids.categories}
                                source={categorySource}
                                label={t("fields.categories")}
                                labelHidden
                                quiet
                                emptyHint={null}
                                disabled={locked}
                                value={field.value}
                                primaryId={primaryAmong(field.value, primaryCategoryId)}
                                onPrimaryChange={(next: TaxonomyId) =>
                                    form.setValue("primaryCategoryId", Number(next), { shouldDirty: true })
                                }
                                primaryTestIdPrefix="post-primary-star-"
                                onChange={(next: TaxonomyId[]) => {
                                    const nextIds = next.map(Number);
                                    field.onChange(nextIds);
                                    form.setValue(
                                        "primaryCategoryId",
                                        primaryAmong(nextIds, form.getValues("primaryCategoryId")),
                                        {
                                            shouldDirty: true,
                                        },
                                    );
                                }}
                            />
                        )}
                    />
                    {categoryError === undefined ? null : (
                        <p className="text-danger text-meta" role="alert">
                            {categoryError}
                        </p>
                    )}
                </div>
                <div className="flex min-w-0 flex-col gap-2" data-field="tagIds">
                    <SubLabel id={ids.tagsLabel}>{t("fields.tags")}</SubLabel>
                    <Controller
                        control={form.control}
                        name="tagIds"
                        render={({ field }) => (
                            <TaxonomyField
                                id={ids.tags}
                                source={tagSource}
                                label={t("fields.tags")}
                                labelHidden
                                quiet
                                emptyHint={null}
                                disabled={locked}
                                value={field.value}
                                onChange={(next: TaxonomyId[]) => field.onChange(next.map(Number))}
                            />
                        )}
                    />
                    {errors.tagIds === undefined ? null : (
                        <p className="text-danger text-meta" role="alert">
                            {errors.tagIds}
                        </p>
                    )}
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                    <Controller
                        control={form.control}
                        name="relatedPosts"
                        render={({ field }) => (
                            <RelatedPostsField
                                postId={postId}
                                value={field.value ?? []}
                                onChange={field.onChange}
                                disabled={locked}
                            />
                        )}
                    />
                    {errors.relatedPosts === undefined ? null : (
                        <p className="text-danger text-meta" role="alert">
                            {errors.relatedPosts}
                        </p>
                    )}
                </div>
            </fieldset>
        </InspectorGroup>
    );
}
