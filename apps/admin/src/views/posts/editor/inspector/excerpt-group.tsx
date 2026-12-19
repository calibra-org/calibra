"use client";

import { POST_FIELD_MAX, type PostDocument, postExcerpt } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { type FieldPath, useFormContext, useWatch } from "react-hook-form";

import { localizedName, readLocalized, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { Button } from "#/components/ui/button";
import { Textarea } from "#/components/ui/textarea";

import type { PostMetaValues } from "../form";
import { FieldCounter, InspectorGroup, useCounterVisibility } from "../inspector-section";

/**
 * «خلاصه»: the excerpt, two lines that grow to six; its counter shows while it has focus or nears
 * the cap. Left empty, the excerpt is made from the start of the text, which shows under the field
 * with «استفاده و ویرایش» to take it as a starting point.
 */
export function ExcerptGroup({
    document,
    locked,
    errors,
}: {
    document: PostDocument;
    locked: boolean;
    errors: Record<string, string>;
}) {
    const t = useTranslations("PostEditor");
    const form = useFormContext<PostMetaValues>();
    const { editingLocale } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const auto = useMemo(() => postExcerpt(document), [document]);
    const values = useWatch({ control: form.control, name: "excerpt" });
    const excerpt = readLocalized(values, editingLocale);
    const name = localizedName("excerpt", editingLocale) as FieldPath<PostMetaValues>;
    const counter = useCounterVisibility(excerpt.length, POST_FIELD_MAX.excerpt);
    const error = errors[`excerpt.${editingLocale}`];

    return (
        <InspectorGroup
            id="excerpt"
            title={t("fields.excerpt")}
            action={<FieldCounter length={excerpt.length} max={POST_FIELD_MAX.excerpt} visible={counter.visible} />}
        >
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-2" data-field={name} {...counter.handlers}>
                <Textarea
                    {...textProps}
                    rows={2}
                    maxLength={POST_FIELD_MAX.excerpt}
                    placeholder={t("excerpt.placeholder")}
                    aria-label={t("fields.excerpt")}
                    aria-invalid={error === undefined ? undefined : true}
                    className="max-h-40 min-h-0 resize-none [field-sizing:content]"
                    {...form.register(name)}
                />
                {error === undefined ? null : (
                    <p role="alert" className="text-danger text-meta">
                        {error}
                    </p>
                )}
                {excerpt.trim() === "" && auto !== "" ? (
                    <div className="flex items-start gap-2">
                        <p
                            className="line-clamp-2 min-w-0 flex-1 text-meta text-muted-foreground"
                            data-testid="post-excerpt-auto"
                        >
                            {t("excerpt.auto", { text: auto })}
                        </p>
                        {locked ? null : (
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="shrink-0"
                                onClick={() => form.setValue(name, auto as never, { shouldDirty: true })}
                                data-testid="post-excerpt-use-auto"
                            >
                                {t("excerpt.useAuto")}
                            </Button>
                        )}
                    </div>
                ) : null}
            </fieldset>
        </InspectorGroup>
    );
}
