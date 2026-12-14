"use client";

import { POST_SLUG_INPUT_MAX, POST_TAXONOMY_FIELD_MAX } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useId, useMemo, useState } from "react";
import { Controller, type FieldPath, useForm, useWatch } from "react-hook-form";

import { buildTaxonomyIndex, pathLabel, type TaxonomySource } from "#/components/business/taxonomy-field";
import { TaxonomyPicker } from "#/components/business/taxonomy-field/taxonomy-picker";
import {
    displayLocalized,
    localizedName,
    readLocalized,
    useEditingLocale,
    useLocalizedControlProps,
} from "#/components/localized";
import { MediaFieldPreview } from "#/components/media-picker";
import { Field } from "#/components/record/field";
import { SettingRow } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { MenuTriggerChevron } from "#/components/ui/menu-item";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { FolderTree } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatNumber } from "#/lib/format";
import { postFieldErrors } from "#/lib/posts/post-helpers";
import {
    parentCandidates,
    type PostCategoryValues,
    postCategoryCreateBody,
    postCategoryUpdateBody,
    postCategoryValues,
} from "#/lib/posts/taxonomy-form";
import {
    type AdminPostCategory,
    useCreatePostCategory,
    usePostCategoriesTree,
    useUpdatePostCategory,
} from "#/lib/queries/post-taxonomy";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import { cn } from "#/lib/utils";

import { postCategorySheet } from "./category-sheet-definition";

const FORM_ID = "post-category-form";

/**
 * Content of `?sheets=posts.category~<id|new>` (blog spec §5.4): a post category's name, address
 * (with the old addresses that still redirect), description, cover, search title and description
 * and noindex, in the editing language. A new category also picks its parent (where «زیردسته»
 * pointed, or the top level); an existing one moves only in the tree. One primary «ذخیره»; closing
 * with unsaved changes asks first.
 */
export function PostCategorySheet({ defaultParentId = null }: { defaultParentId?: number | null }): ReactNode {
    const params = postCategorySheet.useParams();
    const tree = usePostCategoriesTree();
    if (params === null) return <SheetNotFound />;
    if (tree.data === undefined) return tree.isError ? <SheetNotFound /> : <SheetLoading />;
    if (params.id === null) {
        return (
            <CategoryForm category={null} rows={tree.data.data} maxLevels={tree.data.meta.max_depth} parentId={defaultParentId} />
        );
    }
    const category = tree.data.data.find((row) => row.id === params.id);
    if (category === undefined) return <SheetNotFound />;
    return (
        <CategoryForm
            key={category.id}
            category={category}
            rows={tree.data.data}
            maxLevels={tree.data.meta.max_depth}
            parentId={category.parent_id}
        />
    );
}

/** The API's field names mapped onto the form's, in the editing language. */
function formFieldOf(apiField: string, locale: string): string | null {
    const map: Record<string, string> = {
        [`name.${locale}`]: `name.${locale}`,
        "name.fa": `name.${locale}`,
        slug: "slug",
        parent_id: "parentId",
        [`description.${locale}`]: `description.${locale}`,
        [`seo.${locale}.title`]: `seoTitle.${locale}`,
        [`seo.${locale}.description`]: `seoDescription.${locale}`,
        cover_media_id: "cover",
    };
    return map[apiField] ?? null;
}

function CategoryForm({
    category,
    rows,
    maxLevels,
    parentId,
}: {
    category: AdminPostCategory | null;
    rows: readonly AdminPostCategory[];
    maxLevels: number;
    parentId: number | null;
}) {
    const t = useTranslations("PostCategories.sheet");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { editingLocale, mainLocale } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const close = useCloseSheet();
    const create = useCreatePostCategory();
    const update = useUpdatePostCategory();
    const saved = useMemo(() => postCategoryValues(category, parentId), [category, parentId]);
    const form = useForm<PostCategoryValues>({ defaultValues: saved });
    const values = useWatch({ control: form.control }) as PostCategoryValues;
    const [errors, setErrors] = useState<Record<string, string>>({});
    /** Set once a save lands: the form stays dirty, and a re-armed guard would hold the closing layer open. */
    const [done, setDone] = useState(false);
    const ids = {
        name: useId(),
        slug: useId(),
        description: useId(),
        seoTitle: useId(),
        seoDescription: useId(),
        noindex: useId(),
    };
    const isNew = category === null;
    const pending = create.isPending || update.isPending;
    const name = (field: "name" | "description" | "seoTitle" | "seoDescription") =>
        localizedName(field, editingLocale) as FieldPath<PostCategoryValues>;
    const counter = (field: "seoTitle" | "seoDescription" | "description", max: number) =>
        t("counter", {
            count: formatNumber(readLocalized(values[field], editingLocale).length, locale),
            max: formatNumber(max, locale),
        });
    const errorOf = (field: string) => errors[field];

    const submit = form.handleSubmit(async (next) => {
        setErrors({});
        if (readLocalized(next.name, editingLocale).trim() === "") {
            setErrors({ [`name.${editingLocale}`]: t("nameRequired") });
            return;
        }
        try {
            if (isNew) {
                await create.mutateAsync(postCategoryCreateBody(next, editingLocale));
                toast.add({ title: t("created"), timeout: 3000, data: { tone: "success" } });
            } else {
                const body = postCategoryUpdateBody(saved, next, editingLocale);
                if (Object.keys(body).length > 0) await update.mutateAsync({ id: category.id, body });
                toast.add({ title: t("saved"), timeout: 3000, data: { tone: "success" } });
            }
            setDone(true);
            close({ discard: true });
        } catch (error) {
            const fields: Record<string, string> = {};
            for (const [field, message] of Object.entries(postFieldErrors(error))) {
                const key = formFieldOf(field, editingLocale);
                if (key !== null) fields[key] = message;
            }
            setErrors(fields);
            if (Object.keys(fields).length === 0) {
                toast.add({ title: apiErrorMessage(error) ?? tc("saveFailed"), timeout: 5000, data: { tone: "error" } });
            }
        }
    });

    const title = isNew ? t("newTitle") : displayLocalized(category.name, mainLocale, mainLocale) || t("untitled");

    return (
        <SheetGuard when={form.formState.isDirty && !pending && !done}>
            <SheetFrame
                title={title}
                description={isNew ? t("newDescription") : <bdi dir="ltr">{category.url_path}</bdi>}
                footer={
                    <>
                        <Button type="button" variant="ghost" onClick={() => close({ discard: true })} disabled={pending}>
                            {tc("cancel")}
                        </Button>
                        <Button type="submit" form={FORM_ID} variant="primary" isLoading={pending}>
                            {isNew ? t("create") : t("save")}
                        </Button>
                    </>
                }
            >
                <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4" noValidate>
                    <Field
                        label={t("name")}
                        htmlFor={ids.name}
                        name={name("name")}
                        required
                        error={errorOf(`name.${editingLocale}`)}
                    >
                        <Input
                            id={ids.name}
                            {...textProps}
                            maxLength={POST_TAXONOMY_FIELD_MAX.categoryName}
                            aria-invalid={errorOf(`name.${editingLocale}`) !== undefined || undefined}
                            {...form.register(name("name"))}
                        />
                    </Field>

                    {isNew ? (
                        <Field label={t("parent")} htmlFor="post-category-parent" hint={t("parentHint")}>
                            <Controller
                                control={form.control}
                                name="parentId"
                                render={({ field }) => (
                                    <ParentField
                                        rows={rows}
                                        maxLevels={maxLevels}
                                        value={field.value}
                                        onChange={field.onChange}
                                    />
                                )}
                            />
                        </Field>
                    ) : null}

                    <Field
                        label={t("slug")}
                        htmlFor={ids.slug}
                        name="slug"
                        hint={isNew ? t("slugAutoHint") : t("slugHint")}
                        error={errorOf("slug")}
                    >
                        <Input
                            id={ids.slug}
                            dir="ltr"
                            maxLength={POST_SLUG_INPUT_MAX}
                            aria-invalid={errorOf("slug") !== undefined || undefined}
                            {...form.register("slug")}
                        />
                    </Field>
                    {category !== null && category.old_slugs.length > 0 ? (
                        <div className="flex flex-col gap-1">
                            <span className="text-muted-foreground text-meta">{t("oldSlugs")}</span>
                            <ul className="flex flex-wrap gap-1.5">
                                {category.old_slugs.map((slug) => (
                                    <li key={slug}>
                                        <bdi dir="ltr" className="rounded bg-inset px-1.5 py-0.5 text-meta">
                                            {slug}
                                        </bdi>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : null}

                    <Field
                        label={t("description")}
                        htmlFor={ids.description}
                        name={name("description")}
                        hint={counter("description", POST_TAXONOMY_FIELD_MAX.categoryDescription)}
                        error={errorOf(`description.${editingLocale}`)}
                    >
                        <Textarea
                            id={ids.description}
                            {...textProps}
                            rows={3}
                            maxLength={POST_TAXONOMY_FIELD_MAX.categoryDescription}
                            {...form.register(name("description"))}
                        />
                    </Field>

                    <div className="flex flex-col gap-1.5" data-field="cover">
                        <Controller
                            control={form.control}
                            name="cover"
                            render={({ field }) => (
                                <MediaFieldPreview
                                    label={t("cover")}
                                    value={field.value}
                                    onChange={field.onChange}
                                    aspectRatio="16 / 9"
                                    fit="cover"
                                />
                            )}
                        />
                        {errorOf("cover") !== undefined ? <p className="text-danger text-meta">{errorOf("cover")}</p> : null}
                    </div>

                    <section className="flex flex-col gap-3 border-border border-t pt-4" aria-labelledby={`${FORM_ID}-seo`}>
                        <h3 id={`${FORM_ID}-seo`} className="font-semibold text-body">
                            {t("seo")}
                        </h3>
                        <Field
                            label={t("seoTitle")}
                            htmlFor={ids.seoTitle}
                            name={name("seoTitle")}
                            hint={counter("seoTitle", POST_TAXONOMY_FIELD_MAX.seoTitle)}
                            error={errorOf(`seoTitle.${editingLocale}`)}
                        >
                            <Input
                                id={ids.seoTitle}
                                {...textProps}
                                maxLength={POST_TAXONOMY_FIELD_MAX.seoTitle}
                                {...form.register(name("seoTitle"))}
                            />
                        </Field>
                        <Field
                            label={t("seoDescription")}
                            htmlFor={ids.seoDescription}
                            name={name("seoDescription")}
                            hint={counter("seoDescription", POST_TAXONOMY_FIELD_MAX.seoDescription)}
                            error={errorOf(`seoDescription.${editingLocale}`)}
                        >
                            <Textarea
                                id={ids.seoDescription}
                                {...textProps}
                                rows={3}
                                maxLength={POST_TAXONOMY_FIELD_MAX.seoDescription}
                                {...form.register(name("seoDescription"))}
                            />
                        </Field>
                        <Controller
                            control={form.control}
                            name="noindex"
                            render={({ field }) => (
                                <SettingRow
                                    htmlFor={ids.noindex}
                                    label={t("noindex")}
                                    hint={t("noindexHint")}
                                    control={
                                        <Switch
                                            id={ids.noindex}
                                            checked={field.value}
                                            onCheckedChange={(next) => field.onChange(next)}
                                        />
                                    }
                                />
                            )}
                        />
                    </section>
                </form>
            </SheetFrame>
        </SheetGuard>
    );
}

/**
 * The new category's parent: the shared `TaxonomyPicker` over the categories that can still take
 * children (a 3-level tree: levels 1 and 2), «سطح اول» first.
 */
function ParentField({
    rows,
    maxLevels,
    value,
    onChange,
}: {
    rows: readonly AdminPostCategory[];
    maxLevels: number;
    value: number | null;
    onChange: (next: number | null) => void;
}) {
    const t = useTranslations("PostCategories.sheet");
    const { mainLocale } = useEditingLocale();
    const source = useMemo<TaxonomySource>(
        () => ({
            kind: "post_category",
            nodes: parentCandidates(rows, maxLevels).map((row) => ({
                id: row.id,
                name: displayLocalized(row.name, mainLocale, mainLocale) || t("untitled"),
                parentId: row.parent_id,
                count: row.post_count,
            })),
            isPending: false,
        }),
        [rows, maxLevels, mainLocale, t],
    );
    const path = value === null ? "" : pathLabel(buildTaxonomyIndex(source.nodes), value);
    return (
        <TaxonomyPicker
            source={source}
            mode="single"
            selected={value === null ? [] : [value]}
            onPick={(next) => onChange(next === null ? null : Number(next))}
            nullOption={t("topLevel")}
            renderTrigger={(props) => (
                <button
                    type="button"
                    id="post-category-parent"
                    {...props}
                    className={cn(
                        "inline-flex h-8 w-full items-center justify-between gap-2 rounded-md border border-input bg-field px-2.5 text-ui outline-none transition-[color,box-shadow,border-color]",
                        "hover:border-input-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring",
                    )}
                >
                    <span className="flex min-w-0 items-center gap-2">
                        <FolderTree className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className={cn("truncate text-start", value === null && "text-muted-foreground")}>
                            {value === null || path === "" ? t("topLevel") : path}
                        </span>
                    </span>
                    <MenuTriggerChevron />
                </button>
            )}
        />
    );
}
