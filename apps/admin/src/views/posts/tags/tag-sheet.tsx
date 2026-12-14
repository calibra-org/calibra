"use client";

import { POST_SLUG_INPUT_MAX, POST_TAXONOMY_FIELD_MAX } from "@raayti/composer/post";
import { OverlayTarget } from "@raayti/panel-kit";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useId, useMemo, useState } from "react";
import { type FieldPath, useForm } from "react-hook-form";

import { displayLocalized, localizedName, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { Field } from "#/components/record/field";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { toast } from "#/components/ui/toast";
import { GitMerge } from "#/icons";
import { apiErrorMessage } from "#/lib/api-errors";
import { formatNumber } from "#/lib/format";
import { postFieldErrors } from "#/lib/posts/post-helpers";
import { type PostTagValues, postTagUpdateBody, postTagValues, takenTagId } from "#/lib/posts/taxonomy-form";
import { type AdminPostTag, usePostTag, useUpdatePostTag } from "#/lib/queries/post-taxonomy";
import { SheetFrame, SheetLoading, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";

import { MergeTagDialog } from "./merge-tag-dialog";
import { postTagSheet } from "./tag-sheet-definition";

const FORM_ID = "post-tag-form";

/**
 * Content of `?sheets=posts.tag~<id>` (blog spec §5.5): a post tag's name (editing language) and
 * address. A name another tag already has (spelling variants folded) cannot be saved; the sheet
 * offers to merge this tag into that one instead, and «ادغام با…» merges into any other tag.
 */
export function PostTagSheet(): ReactNode {
    const params = postTagSheet.useParams();
    const query = usePostTag(params?.id ?? null);
    if (params === null) return <SheetNotFound />;
    if (query.data === undefined) return query.isError ? <SheetNotFound /> : <SheetLoading />;
    if (query.data === null) return <SheetNotFound />;
    return <TagForm key={query.data.id} tag={query.data} />;
}

function TagForm({ tag }: { tag: AdminPostTag }) {
    const t = useTranslations("PostTags.sheet");
    const tc = useTranslations("Common");
    const locale = useLocale() as Locale;
    const { editingLocale, mainLocale } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const close = useCloseSheet();
    const update = useUpdatePostTag();
    const saved = useMemo(() => postTagValues(tag), [tag]);
    const form = useForm<PostTagValues>({ defaultValues: saved });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [takenId, setTakenId] = useState<number | null>(null);
    /** Set once a save lands: the form stays dirty, and a re-armed guard would hold the closing layer open. */
    const [done, setDone] = useState(false);
    const [merging, setMerging] = useState<{ target: number | null } | null>(null);
    const ids = { name: useId(), slug: useId() };
    const nameField = localizedName("name", editingLocale) as FieldPath<PostTagValues>;

    const submit = form.handleSubmit(async (next) => {
        setErrors({});
        setTakenId(null);
        const body = postTagUpdateBody(saved, next, editingLocale);
        try {
            if (Object.keys(body).length > 0) await update.mutateAsync({ id: tag.id, body });
            toast.add({ title: t("saved"), timeout: 3000, data: { tone: "success" } });
            setDone(true);
            close({ discard: true });
        } catch (error) {
            const fields = postFieldErrors(error);
            const name = Object.entries(fields).find(([field]) => field.startsWith("name"))?.[1];
            setErrors({ name: name ?? "", slug: fields.slug ?? "" });
            setTakenId(takenTagId(error));
            if (name === undefined && fields.slug === undefined) {
                toast.add({ title: apiErrorMessage(error) ?? tc("saveFailed"), timeout: 5000, data: { tone: "error" } });
            }
        }
    });

    return (
        <SheetGuard when={form.formState.isDirty && !update.isPending && !done}>
            <SheetFrame
                title={displayLocalized(tag.name, mainLocale, mainLocale) || t("untitled")}
                description={t("usedBy", { count: formatNumber(tag.post_count, locale) })}
                footer={
                    <>
                        <Button type="button" variant="outline" onClick={() => setMerging({ target: null })}>
                            <GitMerge aria-hidden="true" />
                            {t("merge")}
                        </Button>
                        <span className="flex-1" />
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => close({ discard: true })}
                            disabled={update.isPending}
                        >
                            {tc("cancel")}
                        </Button>
                        <Button type="submit" form={FORM_ID} variant="primary" isLoading={update.isPending}>
                            {t("save")}
                        </Button>
                    </>
                }
            >
                <form id={FORM_ID} onSubmit={submit} className="flex flex-col gap-4" noValidate>
                    <Field label={t("name")} htmlFor={ids.name} name={nameField} required error={errors.name || undefined}>
                        <Input
                            id={ids.name}
                            {...textProps}
                            maxLength={POST_TAXONOMY_FIELD_MAX.tagName}
                            aria-invalid={errors.name ? true : undefined}
                            {...form.register(nameField)}
                        />
                    </Field>
                    {takenId !== null ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-md bg-inset p-3 text-meta">
                            <span className="min-w-0 flex-1 text-muted-foreground">{t("takenHint")}</span>
                            <Button type="button" size="sm" onClick={() => setMerging({ target: takenId })}>
                                {t("mergeInto")}
                            </Button>
                        </div>
                    ) : null}
                    <Field label={t("slug")} htmlFor={ids.slug} name="slug" hint={t("slugHint")} error={errors.slug || undefined}>
                        <Input
                            id={ids.slug}
                            dir="ltr"
                            maxLength={POST_SLUG_INPUT_MAX}
                            aria-invalid={errors.slug ? true : undefined}
                            {...form.register("slug")}
                        />
                    </Field>
                </form>
            </SheetFrame>
            <OverlayTarget target={merging} identity={(value) => String(value.target)}>
                {(value, { open }) => (
                    <MergeTagDialog
                        open={open}
                        tag={tag}
                        initialTarget={value.target}
                        onClose={() => setMerging(null)}
                        onMerged={() => {
                            setDone(true);
                            close({ discard: true });
                        }}
                    />
                )}
            </OverlayTarget>
        </SheetGuard>
    );
}
