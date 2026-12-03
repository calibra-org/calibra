"use client";

import { useTranslations } from "next-intl";
import { Controller, useFormContext } from "react-hook-form";

import { BrandField, CategoryField, TagField } from "#/components/business/taxonomy-field";
import { cn } from "#/lib/utils";

/** The form fields {@link OrganisationFields} binds to, by name, in whichever product form is above it. */
export interface OrganisationValues {
    categoryIds: number[];
    brandId: number | null;
    tagIds: number[];
}

/**
 * The three organisation fields without their card, bound by field name to the nearest
 * `FormProvider` (the product page's form, or the products list's quick edit sheet): categories as
 * a tree with paths, one brand with its logo, tags with free entry. Each is a `TaxonomyField`, so
 * the ids (and the save payload) are exactly what the form held before. `linkToSheet` is off inside
 * the quick edit sheet, which is modal.
 */
export function OrganisationFields({ linkToSheet = true, divided = false }: { linkToSheet?: boolean; divided?: boolean }) {
    const t = useTranslations("Products.record.organisation");
    const { control } = useFormContext<OrganisationValues>();
    const section = cn(divided && "py-4 first:pt-0 last:pb-0");

    return (
        <div className={cn("flex flex-col", divided ? "divide-y divide-border-subtle" : "gap-4")}>
            <div className={section} data-field="categoryIds">
                <Controller
                    control={control}
                    name="categoryIds"
                    render={({ field }) => (
                        <CategoryField
                            id="categoryIds"
                            label={t("categories")}
                            value={field.value}
                            onChange={field.onChange}
                            linkToSheet={linkToSheet}
                        />
                    )}
                />
            </div>
            <div className={section} data-field="brandId">
                <Controller
                    control={control}
                    name="brandId"
                    render={({ field }) => (
                        <BrandField
                            id="brandId"
                            mode="single"
                            label={t("brand")}
                            value={field.value}
                            onChange={field.onChange}
                            linkToSheet={linkToSheet}
                        />
                    )}
                />
            </div>
            <div className={section} data-field="tagIds">
                <Controller
                    control={control}
                    name="tagIds"
                    render={({ field }) => (
                        <TagField
                            id="tagIds"
                            label={t("tags")}
                            value={field.value}
                            onChange={field.onChange}
                            linkToSheet={linkToSheet}
                        />
                    )}
                />
            </div>
        </div>
    );
}
