"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo } from "react";
import { Controller, useFormContext } from "react-hook-form";

import { ChipsCombobox } from "#/components/record/chips-combobox";
import { Field } from "#/components/record/field";
import type { ComboboxOption } from "#/components/ui/combobox/combobox.types";
import { toast } from "#/components/ui/toast";
import { useCreateBrandInline, useCreateCategoryInline, useCreateTagInline } from "#/lib/products/mutations";
import { useBrandsList, useCategoriesTree, useTagsList } from "#/lib/products/queries";
import { flattenCategoryTree } from "#/views/products/categories/build-tree";

/** A taxonomy row's name in the content locale. */
function nameOf(name: { fa?: string; en?: string } | string, locale: Locale): string {
    if (typeof name === "string") return name;
    return name[locale] ?? name.fa ?? name.en ?? "";
}

/** The form fields {@link OrganisationFields} binds to, by name, in whichever product form is above it. */
export interface OrganisationValues {
    categoryIds: number[];
    brandId: number | null;
    tagIds: number[];
}

/**
 * The three organisation pickers without their card, bound by field name to the nearest
 * `FormProvider`: the product page's form, or the products list's quick edit sheet.
 */
export function OrganisationFields() {
    const t = useTranslations("Products.record.organisation");
    const locale = useLocale() as Locale;
    const { control } = useFormContext<OrganisationValues>();
    const categories = useCategoriesTree();
    const brands = useBrandsList();
    const tags = useTagsList();
    const createCategory = useCreateCategoryInline();
    const createBrand = useCreateBrandInline();
    const createTag = useCreateTagInline();

    const categoryOptions = useMemo<ComboboxOption[]>(
        () =>
            flattenCategoryTree(categories.data ?? [], null).map((row) => ({
                id: row.category.id,
                label: nameOf(row.category.name, locale),
                depth: row.depth,
            })),
        [categories.data, locale],
    );
    const brandOptions = useMemo<ComboboxOption[]>(
        () => (brands.data ?? []).map((brand) => ({ id: brand.id, label: nameOf(brand.name, locale) })),
        [brands.data, locale],
    );
    const tagOptions = useMemo<ComboboxOption[]>(
        () => (tags.data ?? []).map((tag) => ({ id: tag.id, label: nameOf(tag.name, locale) })),
        [tags.data, locale],
    );
    const created = useCallback(
        async (run: () => Promise<{ data: { id: number } }>, label: string): Promise<ComboboxOption> => {
            try {
                const result = await run();
                return { id: Number(result.data.id), label };
            } catch (error) {
                toast.add({ title: t("createFailed"), data: { tone: "error" } });
                throw error;
            }
        },
        [t],
    );

    return (
        <>
            <Controller
                control={control}
                name="categoryIds"
                render={({ field }) => (
                    <Field label={t("categories")} htmlFor="categoryIds">
                        <div id="categoryIds">
                            <ChipsCombobox
                                value={field.value}
                                onChange={(next) => field.onChange(next.map(Number))}
                                options={categoryOptions}
                                tree
                                loading={categories.isPending}
                                creatable
                                onCreate={(label) => created(() => createCategory.mutateAsync({ name: label }), label)}
                                placeholder={t("addCategory")}
                            />
                        </div>
                    </Field>
                )}
            />
            <Controller
                control={control}
                name="brandId"
                render={({ field }) => (
                    <Field label={t("brand")} htmlFor="brandId">
                        <div id="brandId">
                            <ChipsCombobox
                                value={field.value === null ? [] : [field.value]}
                                onChange={(next) => {
                                    const last = next.at(-1);
                                    field.onChange(last === undefined ? null : Number(last));
                                }}
                                options={brandOptions}
                                loading={brands.isPending}
                                creatable
                                onCreate={(label) => created(() => createBrand.mutateAsync({ name: label }), label)}
                                placeholder={t("addBrand")}
                            />
                        </div>
                    </Field>
                )}
            />
            <Controller
                control={control}
                name="tagIds"
                render={({ field }) => (
                    <Field label={t("tags")} htmlFor="tagIds">
                        <div id="tagIds">
                            <ChipsCombobox
                                value={field.value}
                                onChange={(next) => field.onChange(next.map(Number))}
                                options={tagOptions}
                                loading={tags.isPending}
                                creatable
                                onCreate={(label) => created(() => createTag.mutateAsync({ name: label }), label)}
                                placeholder={t("addTag")}
                            />
                        </div>
                    </Field>
                )}
            />
        </>
    );
}
