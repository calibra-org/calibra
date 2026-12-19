"use client";

import { POST_FIELD_MAX } from "@raayti/composer/post";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { Controller, type FieldPath, useFormContext, useWatch } from "react-hook-form";

import { localizedName, readLocalized, useEditingLocale, useLocalizedControlProps } from "#/components/localized";
import { MediaFieldPreview } from "#/components/media-picker";
import { Input } from "#/components/ui/input";
import { cn } from "#/lib/utils";

import type { PostMetaValues } from "../form";

/**
 * The featured image, at the top of the «نوشته» tab with no title of its own (the slot names
 * itself): a compact drop zone while empty, the 16:9 image once set, with the alt text's state and
 * «تغییر» / «حذف» on one quiet row under it. The alt field stays registered (hidden) and opens on a
 * click of that state, or by itself when the save refused it.
 */
export function CoverSlot({ locked, errors }: { locked: boolean; errors: Record<string, string> }) {
    const t = useTranslations("PostEditor.cover");
    const form = useFormContext<PostMetaValues>();
    const { editingLocale } = useEditingLocale();
    const textProps = useLocalizedControlProps();
    const altId = useId();
    const altRef = useRef<HTMLInputElement | null>(null);
    const [editingAlt, setEditingAlt] = useState(false);
    const cover = useWatch({ control: form.control, name: "cover" });
    const altValues = useWatch({ control: form.control, name: "coverAlt" });
    const alt = readLocalized(altValues, editingLocale).trim();
    const altName = localizedName("coverAlt", editingLocale) as FieldPath<PostMetaValues>;
    const altError = errors[`coverAlt.${editingLocale}`];
    const showAlt = cover !== null && cover !== undefined && (editingAlt || altError !== undefined);
    const altRegistration = form.register(altName);

    const openAlt = () => {
        setEditingAlt(true);
        requestAnimationFrame(() => altRef.current?.focus());
    };

    const altState = locked ? (
        alt === "" ? null : (
            <span className="block truncate text-muted-foreground" title={alt}>
                {t("altValue", { alt })}
            </span>
        )
    ) : (
        <button
            type="button"
            onClick={openAlt}
            data-testid="post-cover-alt-state"
            className={cn(
                "block max-w-full truncate rounded-sm text-start outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring",
                alt === "" ? "text-warning" : "text-muted-foreground",
            )}
            title={alt === "" ? undefined : alt}
        >
            {alt === "" ? t("addAlt") : t("altValue", { alt })}
        </button>
    );

    return (
        <div className="flex flex-col gap-2 border-sidebar-border border-b px-5 py-4" data-field="cover" data-testid="post-cover">
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-2">
                <Controller
                    control={form.control}
                    name="cover"
                    render={({ field }) => (
                        <MediaFieldPreview
                            variant="compact"
                            label={t("label")}
                            emptyLabel={t("add")}
                            value={field.value}
                            onChange={field.onChange}
                            aspectRatio="16 / 9"
                            previewSize="large"
                            disabled={locked}
                            footerStart={altState}
                        />
                    )}
                />
                <Input
                    id={altId}
                    {...textProps}
                    {...altRegistration}
                    ref={(node) => {
                        altRegistration.ref(node);
                        altRef.current = node;
                    }}
                    onBlur={(event) => {
                        void altRegistration.onBlur(event);
                        if (altError === undefined) setEditingAlt(false);
                    }}
                    maxLength={POST_FIELD_MAX.coverAlt}
                    placeholder={t("altPlaceholder")}
                    aria-label={t("altLabel")}
                    aria-invalid={altError === undefined ? undefined : true}
                    className={showAlt ? undefined : "hidden"}
                    data-testid="post-cover-alt"
                />
            </fieldset>
            {altError === undefined ? null : (
                <p role="alert" className="text-danger text-meta">
                    {altError}
                </p>
            )}
            {errors.cover === undefined ? null : (
                <p role="alert" className="text-danger text-meta">
                    {errors.cover}
                </p>
            )}
        </div>
    );
}
