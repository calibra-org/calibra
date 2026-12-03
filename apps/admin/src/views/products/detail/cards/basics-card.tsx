"use client";

import { useTranslations } from "next-intl";
import { Controller, useFormState, useWatch } from "react-hook-form";

import { Disclosure } from "#/components/record/disclosure";
import { Field, fieldDescribedBy } from "#/components/record/field";
import { RecordCard } from "#/components/record/record-card";
import { Input } from "#/components/ui/input";
import { LazyRichTextEditor } from "#/components/ui/lazy-rich-text-editor";
import { Textarea } from "#/components/ui/textarea";

import { nullableText, useContentDir, useErrorText, useProductForm } from "./shared";

/** Grows with its text from about two lines to eight, then scrolls (no cramped inner scroll). */
const AUTO_GROW = "field-sizing-content min-h-16 max-h-48 resize-none";

/**
 * «اطلاعات پایه» (`docs/detail-pages.md` §2.2 item 2): the name, the short description, the long
 * description, and the rarely touched key features and warranty behind «جزئیات بیشتر». The slug
 * lives in «سئو و نشانی».
 */
export function BasicsCard() {
    const t = useTranslations("Products.record.basics");
    const dir = useContentDir();
    const errorText = useErrorText();
    const { control, register } = useProductForm();
    const { errors } = useFormState({ control, name: ["name"] });
    const nameError = errorText(errors.name?.message);

    return (
        <RecordCard title={t("title")}>
            <Field label={t("name")} htmlFor="name" required error={nameError}>
                <Input
                    id="name"
                    dir={dir}
                    aria-invalid={nameError !== undefined}
                    aria-describedby={fieldDescribedBy("name", { error: nameError })}
                    {...register("name")}
                />
            </Field>
            <Field label={t("shortDescription")} htmlFor="shortDescription" hint={t("shortDescriptionHint")}>
                <Textarea
                    id="shortDescription"
                    rows={2}
                    dir={dir}
                    className={AUTO_GROW}
                    aria-describedby="shortDescription-hint"
                    {...register("shortDescription", nullableText)}
                />
            </Field>
            <Controller
                control={control}
                name="description"
                render={({ field }) => (
                    <Field label={t("description")} htmlFor="description">
                        <LazyRichTextEditor value={field.value ?? ""} onChange={field.onChange} dir={dir ?? "rtl"} />
                    </Field>
                )}
            />
            <MoreDetails />
        </RecordCard>
    );
}

/** Key features and warranty, folded away with a summary of what they hold. */
function MoreDetails() {
    const t = useTranslations("Products.record.basics");
    const dir = useContentDir();
    const { control, register } = useProductForm();
    const [features, warranty] = useWatch({ control, name: ["keyFeaturesText", "warranty"] });
    const featureCount = features
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0).length;
    const summary =
        featureCount === 0 && (warranty ?? "").trim() === ""
            ? t("moreSummaryEmpty")
            : t("moreSummary", { features: featureCount, warranty: (warranty ?? "").trim() || t("noWarranty") });
    return (
        <Disclosure label={t("more")} summary={summary}>
            <Field label={t("keyFeatures")} htmlFor="keyFeaturesText" hint={t("keyFeaturesHint")}>
                <Textarea
                    id="keyFeaturesText"
                    rows={3}
                    dir={dir}
                    className={AUTO_GROW}
                    aria-describedby="keyFeaturesText-hint"
                    {...register("keyFeaturesText")}
                />
            </Field>
            <Field label={t("warranty")} htmlFor="warranty">
                <Input id="warranty" dir={dir} {...register("warranty", nullableText)} />
            </Field>
        </Disclosure>
    );
}
