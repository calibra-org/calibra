"use client";

import { useTranslations } from "next-intl";
import { useFormState } from "react-hook-form";

import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Input } from "#/components/ui/input";

import { nullableText, useErrorText, useProductForm } from "./shared";

/** SKU and GTIN/EAN, Latin and LTR. The two tooltips are two of the page's few (§2.5). */
export function IdentifierFields({ idPrefix = "" }: { idPrefix?: string }) {
    const t = useTranslations("Products.record.pricing");
    const errorText = useErrorText();
    const { control, register } = useProductForm();
    const { errors } = useFormState({ control, name: ["sku", "gtin"] });
    const skuError = errorText(errors.sku?.message);
    const gtinError = errorText(errors.gtin?.message);
    return (
        <FieldGrid>
            <Field
                label={t("sku")}
                htmlFor={`${idPrefix}sku`}
                error={skuError}
                labelAddon={<HelperTooltip>{t("skuTip")}</HelperTooltip>}
            >
                <Input
                    id={`${idPrefix}sku`}
                    dir="ltr"
                    className="font-mono"
                    aria-invalid={skuError !== undefined}
                    aria-describedby={fieldDescribedBy(`${idPrefix}sku`, { error: skuError })}
                    {...register("sku", nullableText)}
                />
            </Field>
            <Field
                label={t("gtin")}
                htmlFor={`${idPrefix}gtin`}
                error={gtinError}
                labelAddon={<HelperTooltip>{t("gtinTip")}</HelperTooltip>}
            >
                <Input
                    id={`${idPrefix}gtin`}
                    dir="ltr"
                    inputMode="numeric"
                    className="font-mono"
                    aria-invalid={gtinError !== undefined}
                    aria-describedby={fieldDescribedBy(`${idPrefix}gtin`, { error: gtinError })}
                    {...register("gtin", nullableText)}
                />
            </Field>
        </FieldGrid>
    );
}
