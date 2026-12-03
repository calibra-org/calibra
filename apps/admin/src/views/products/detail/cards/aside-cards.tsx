"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { Controller, useWatch } from "react-hook-form";

import { ChipsCombobox } from "#/components/record/chips-combobox";
import { Disclosure } from "#/components/record/disclosure";
import { Field } from "#/components/record/field";
import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { Button } from "#/components/ui/button";
import type { ComboboxOption } from "#/components/ui/combobox/combobox.types";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "#/components/ui/dialog";
import { RadioCard, RadioGroup } from "#/components/ui/radio-group";
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { formatDate, formatNumber, formatRelativeTime } from "#/lib/format";
import { useCreateBrandInline, useCreateCategoryInline, useCreateTagInline } from "#/lib/products/mutations";
import { useBrandsList, useCategoriesTree, useTagsList } from "#/lib/products/queries";
import { useProductAlerts } from "#/lib/queries/product-stock";
import { flattenCategoryTree } from "#/views/products/categories/build-tree";

import type { ProductDetailFormValues } from "../schema";

import { EnumSelect, IdSelect, nullableText, useProductForm } from "./shared";

type ProductType = ProductDetailFormValues["type"];
const PRODUCT_STATUSES = ["publish", "draft", "pending", "private"] as const;
const VISIBILITIES = ["visible", "catalog", "search", "hidden"] as const;
const TYPES: ProductType[] = ["simple", "variable", "grouped", "external"];

/**
 * The lead card «وضعیت» (`docs/detail-pages.md` §2.3 item 1): the publishing status (not on `/new`,
 * where the two header buttons set it), where the product shows, «محصول ویژه», when it was created
 * and edited, and its type with «تغییر» (applied on Save).
 */
export function StatusCard({
    isNew,
    createdAt,
    updatedAt,
    savedVersionCount,
}: {
    isNew: boolean;
    createdAt: string | null;
    updatedAt: string | null;
    savedVersionCount: number;
}) {
    const t = useTranslations("Products.record.statusCard");
    const tStatus = useTranslations("ProductStatus");
    const tType = useTranslations("Products.record.meta.type");
    const locale = useLocale() as Locale;
    const { control } = useProductForm();
    const type = useWatch({ control, name: "type" });
    const [typeOpen, setTypeOpen] = useState(false);
    return (
        <RecordCard title={t("title")}>
            {!isNew && (
                <Controller
                    control={control}
                    name="status"
                    render={({ field }) => (
                        <Field label={t("status")} htmlFor="status">
                            <EnumSelect
                                id="status"
                                value={field.value}
                                options={PRODUCT_STATUSES}
                                label={(value) => tStatus(value)}
                                onChange={field.onChange}
                            />
                        </Field>
                    )}
                />
            )}
            <Controller
                control={control}
                name="catalogVisibility"
                render={({ field }) => (
                    <Field label={t("visibility")} htmlFor="catalogVisibility">
                        <EnumSelect
                            id="catalogVisibility"
                            value={field.value}
                            options={VISIBILITIES}
                            label={(value) => t(`visibilityOptions.${value}`)}
                            onChange={field.onChange}
                        />
                    </Field>
                )}
            />
            <Controller
                control={control}
                name="featured"
                render={({ field }) => (
                    <SettingRow
                        htmlFor="featured"
                        label={t("featured")}
                        hint={t("featuredHint")}
                        control={
                            <Switch
                                id="featured"
                                aria-describedby="featured-hint"
                                checked={field.value}
                                onCheckedChange={field.onChange}
                            />
                        }
                    />
                )}
            />
            <KeyValueList className="empty:hidden">
                {!isNew && (
                    <KeyValue
                        label={t("type")}
                        value={
                            <span className="flex items-center gap-2">
                                {tType(type)}
                                <Button
                                    type="button"
                                    variant="link"
                                    size="sm"
                                    className="h-auto p-0 text-meta"
                                    onClick={() => setTypeOpen(true)}
                                >
                                    {t("change")}
                                </Button>
                            </span>
                        }
                    />
                )}
                {createdAt !== null && <KeyValue label={t("created")} value={formatDate(createdAt, locale)} />}
                {updatedAt !== null && (
                    <KeyValue
                        label={t("updated")}
                        value={formatRelativeTime(updatedAt, locale)}
                        title={formatDate(updatedAt, locale)}
                    />
                )}
            </KeyValueList>
            <TypeDialog open={typeOpen} onOpenChange={setTypeOpen} savedVersionCount={savedVersionCount} />
        </RecordCard>
    );
}

/** «نوع محصول»: four radio cards with the consequence of the switch; applied to the form, saved by Save. */
function TypeDialog({
    open,
    onOpenChange,
    savedVersionCount,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    savedVersionCount: number;
}) {
    const t = useTranslations("Products.record.typeDialog");
    const { getValues, setValue, formState } = useProductForm();
    const current = getValues("type");
    const saved = (formState.defaultValues?.type ?? current) as ProductType;
    const [choice, setChoice] = useState<ProductType>(current);
    const consequence =
        saved === "variable" && choice !== "variable" && savedVersionCount > 0
            ? t("toSimple", { count: savedVersionCount })
            : choice === "variable" && saved !== "variable"
              ? t("toVariable")
              : null;
    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (next) setChoice(getValues("type"));
                onOpenChange(next);
            }}
        >
            <DialogContent size="md">
                <DialogHeader>
                    <DialogTitle>{t("title")}</DialogTitle>
                    <DialogDescription>{t("description")}</DialogDescription>
                </DialogHeader>
                <RadioGroup
                    value={choice}
                    onValueChange={(next) => setChoice(next as ProductType)}
                    className="grid gap-2"
                    aria-label={t("title")}
                >
                    {TYPES.map((type) => (
                        <RadioCard key={type} value={type}>
                            <span className="flex flex-col gap-0.5">
                                <span className="font-medium text-foreground text-ui">{t(`options.${type}.title`)}</span>
                                <span className="text-meta text-muted-foreground">{t(`options.${type}.body`)}</span>
                            </span>
                        </RadioCard>
                    ))}
                </RadioGroup>
                {consequence !== null && consequence !== "" && (
                    <p className="rounded-md bg-warning-subtle px-3 py-2 text-meta text-warning-foreground">{consequence}</p>
                )}
                <DialogFooter>
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t("cancel")}
                    </Button>
                    <Button
                        type="button"
                        variant="primary"
                        onClick={() => {
                            if (choice !== getValues("type")) setValue("type", choice, { shouldDirty: true });
                            onOpenChange(false);
                        }}
                    >
                        {t("apply")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** A taxonomy row's name in the content locale. */
function nameOf(name: { fa?: string; en?: string } | string, locale: Locale): string {
    if (typeof name === "string") return name;
    return name[locale] ?? name.fa ?? name.en ?? "";
}

/**
 * «سازمان‌دهی» (§2.3 item 2): categories, brand and tags as chosen tags with ×, each adding through a
 * search popover (categories as an indented tree, one brand, creatable tags). Replaces three
 * always-open 500px pickers.
 */
export function OrganisationCard() {
    const t = useTranslations("Products.record.organisation");
    const locale = useLocale() as Locale;
    const { control } = useProductForm();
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
        <RecordCard title={t("title")}>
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
                                creatable
                                onCreate={(label) => created(() => createTag.mutateAsync({ name: label }), label)}
                                placeholder={t("addTag")}
                            />
                        </div>
                    </Field>
                )}
            />
        </RecordCard>
    );
}

const TAX_STATUSES = ["taxable", "shipping", "none"] as const;

/** «مالیات» (§2.3 item 3): tax status and tax class together. */
export function TaxCard({ taxClassOptions }: { taxClassOptions: readonly { id: number; name: string }[] }) {
    const t = useTranslations("Products.record.tax");
    const { control } = useProductForm();
    return (
        <RecordCard title={t("title")}>
            <Controller
                control={control}
                name="taxStatus"
                render={({ field }) => (
                    <Field label={t("status")} htmlFor="taxStatus">
                        <EnumSelect
                            id="taxStatus"
                            value={field.value}
                            options={TAX_STATUSES}
                            label={(value) => t(`statusOptions.${value}`)}
                            onChange={field.onChange}
                        />
                    </Field>
                )}
            />
            <Controller
                control={control}
                name="taxClassId"
                render={({ field }) => (
                    <Field label={t("class")} htmlFor="taxClassId">
                        <IdSelect
                            id="taxClassId"
                            value={field.value}
                            options={taxClassOptions}
                            noneLabel={t("standard")}
                            onChange={field.onChange}
                        />
                    </Field>
                )}
            />
        </RecordCard>
    );
}

/** «منتظران موجودی» (§2.3 item 4): only when someone is waiting for stock or a lower price. */
export function WaitlistCard({ productId }: { productId: number }) {
    const t = useTranslations("Products.record.waitlist");
    const locale = useLocale() as Locale;
    const alerts = useProductAlerts(productId);
    const summary = alerts.data?.summary;
    const stock = Number(summary?.back_in_stock_waiting ?? 0);
    const price = Number(summary?.price_drop_waiting ?? 0);
    if (stock + price === 0) return null;
    const latest = (alerts.data?.data ?? []).filter((alert) => alert.status === "active").slice(0, 5);
    return (
        <RecordCard title={t("title")} description={t("hint")}>
            <KeyValueList>
                <KeyValue label={t("stock")} value={<span className="tabular-nums">{formatNumber(stock, locale)}</span>} />
                <KeyValue label={t("price")} value={<span className="tabular-nums">{formatNumber(price, locale)}</span>} />
            </KeyValueList>
            {latest.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    <p className="font-medium text-meta text-muted-foreground">{t("latest")}</p>
                    <ul className="flex flex-col divide-y divide-border-subtle text-meta">
                        {latest.map((alert) => (
                            <li key={alert.id} className="flex items-center justify-between gap-2 py-1.5">
                                <bdi dir="ltr" className="truncate">
                                    {alert.recipient ?? "—"}
                                </bdi>
                                <span className="shrink-0 text-muted-foreground">
                                    {alert.type === "back_in_stock" ? t("typeStock") : t("typePrice")}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </RecordCard>
    );
}

/** «تنظیمات بیشتر» (§2.3 item 5): reviews, in-store sales and the purchase note, folded with a summary. */
export function MoreSettingsCard() {
    const t = useTranslations("Products.record.more");
    const { control, register } = useProductForm();
    const [reviews, pos] = useWatch({ control, name: ["reviewsAllowed", "posAvailable"] });
    return (
        <RecordCard>
            <Disclosure
                label={t("title")}
                summary={[reviews ? t("reviews") : t("reviewsOff"), pos ? t("pos") : t("posOff")].join("، ")}
            >
                <SettingRowGroup>
                    <Controller
                        control={control}
                        name="reviewsAllowed"
                        render={({ field }) => (
                            <SettingRow
                                htmlFor="reviewsAllowed"
                                label={t("reviews")}
                                control={<Switch id="reviewsAllowed" checked={field.value} onCheckedChange={field.onChange} />}
                            />
                        )}
                    />
                    <Controller
                        control={control}
                        name="posAvailable"
                        render={({ field }) => (
                            <SettingRow
                                htmlFor="posAvailable"
                                label={t("pos")}
                                control={<Switch id="posAvailable" checked={field.value} onCheckedChange={field.onChange} />}
                            />
                        )}
                    />
                </SettingRowGroup>
                <Field label={t("purchaseNote")} htmlFor="purchaseNote" hint={t("purchaseNoteHint")}>
                    <Textarea
                        id="purchaseNote"
                        rows={2}
                        className="field-sizing-content min-h-16 max-h-40 resize-none"
                        aria-describedby="purchaseNote-hint"
                        {...register("purchaseNote", nullableText)}
                    />
                </Field>
            </Disclosure>
        </RecordCard>
    );
}
