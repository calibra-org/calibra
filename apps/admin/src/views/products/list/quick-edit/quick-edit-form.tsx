"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { Boxes, ExternalLink, FolderTree, ImageOff, Sparkles, Tag, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";

import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Input } from "#/components/ui/input";
import { JalaliDateRangeInput } from "#/components/ui/jalali-date-range-input";
import { MoneyInput } from "#/components/ui/money-input";
import { NumberField } from "#/components/ui/number-field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { toast } from "#/components/ui/toast";
import { Link } from "#/lib/i18n/navigation";
import { type CatalogVisibility, useQuickEditProduct } from "#/lib/products/mutations";
import { useBrandsList } from "#/lib/products/queries";
import { quickEditStockEdit } from "#/lib/products/quick-edit-stock";
import type { AdminProduct, ProductStatus, StockStatus } from "#/lib/types";
import { cn } from "#/lib/utils";
import { Field, ToggleRow } from "#/views/products/detail/form-primitives";

import { formatIdList, parseIdList, type QuickEditValues, quickEditSchema } from "./quick-edit-schema";

interface QuickEditFormProps {
    product: AdminProduct;
    onClose: () => void;
}

const STATUSES: ProductStatus[] = ["publish", "draft", "pending", "private"];
const STOCK_STATUSES: StockStatus[] = ["instock", "outofstock", "onbackorder"];
const VISIBILITIES: CatalogVisibility[] = ["visible", "catalog", "search", "hidden"];
const BACKORDER_OPTIONS = ["no", "notify", "yes"] as const;
/** Sentinel for the brand select's "no brand" option — Base UI select values must be strings. */
const NO_BRAND = "none";

const productStatusTone: Record<ProductStatus, StatusTone> = {
    publish: "success",
    draft: "neutral",
    pending: "warning",
    private: "info",
};

/**
 * Quick Edit form. Splits into three labelled sections (Identity, Pricing & inventory,
 * Organization) under a sticky header strip that surfaces the active product's thumbnail, name,
 * status, and save controls. Optimistic save through `useQuickEditProduct`, `Cmd/Ctrl+S` saves,
 * `Esc` cancels with a dirty-state confirm.
 */
export function QuickEditForm({ product, onClose }: QuickEditFormProps) {
    const t = useTranslations("Products.list.quickEdit");
    const statusT = useTranslations("ProductStatus");
    const stockT = useTranslations("StockStatus");
    const visibilityT = useTranslations("Products.list.filters.visibilityOption");
    const backordersT = useTranslations("Products.list.quickEdit.backordersOptions");
    const locale = useLocale() as Locale;
    const mutation = useQuickEditProduct();
    const brandsQuery = useBrandsList();
    const brands = brandsQuery.data ?? [];
    const brandLabel = (id: number | null): string => {
        if (id === null) return t("noBrand");
        return brands.find((brand) => brand.id === id)?.name[locale] || `#${id}`;
    };

    const defaultValues: QuickEditValues = {
        name: product.name[locale],
        slug: product.slug[locale],
        shortDescription: product.shortDescription[locale],
        status: product.status,
        catalogVisibility: product.catalogVisibility,
        sku: product.sku,
        gtin: product.gtin ?? "",
        regularPriceMinor: product.regularPrice,
        salePriceMinor: product.salePrice,
        saleStartsAt: product.saleStartsAt,
        saleEndsAt: product.saleEndsAt,
        /** Stock fields edit the product-level inventory row (see `canEditStock`). */
        manageStock: product.stockRow?.manageStock ?? false,
        stockQuantity: product.stockRow ? product.stockRow.stockQuantity : null,
        stockStatus: product.stockRow?.stockStatus ?? product.stockStatus,
        lowStockThreshold: product.stockRow?.lowStockThreshold ?? null,
        backorders: product.stockRow?.backorders ?? "no",
        featured: product.featured,
        categoryIdsCsv: formatIdList(product.categoryIds),
        tagIdsCsv: formatIdList(product.tagIds),
        brandId: product.brandId,
    };

    const {
        control,
        handleSubmit,
        register,
        watch,
        formState: { errors, isDirty },
    } = useForm<QuickEditValues>({ defaultValues, resolver: zodResolver(quickEditSchema) });

    const manageStock = watch("manageStock");
    /** A variable product's stock lives on its variations: edit it on the product page instead. */
    const canEditStock = product.type !== "variable";
    const watchedStatus = watch("status");

    const onSubmit = handleSubmit(async (values) => {
        try {
            await mutation.mutateAsync({
                id: product.id,
                payload: {
                    name: values.name,
                    slug: values.slug,
                    shortDescription: values.shortDescription,
                    status: values.status,
                    catalogVisibility: values.catalogVisibility,
                    sku: values.sku,
                    gtin: values.gtin.length > 0 ? values.gtin : null,
                    regularPrice: values.regularPriceMinor,
                    salePrice: values.salePriceMinor,
                    saleStartsAt: values.saleStartsAt,
                    saleEndsAt: values.saleEndsAt,
                    manageStock: values.manageStock,
                    stockQuantity: values.manageStock ? (values.stockQuantity ?? 0) : null,
                    stockStatus: values.stockStatus,
                    lowStockThreshold: values.lowStockThreshold,
                    backorders: values.backorders,
                    featured: values.featured,
                    categoryIds: parseIdList(values.categoryIdsCsv),
                    tagIds: parseIdList(values.tagIdsCsv),
                    brandId: values.brandId,
                    stock: canEditStock ? quickEditStockEdit(defaultValues, values) : null,
                },
            });
            toast.add({ title: t("saved"), timeout: 2500, data: { tone: "success" } });
            onClose();
        } catch {
            toast.add({ title: t("saveFailed"), timeout: 4000, data: { tone: "error" } });
        }
    });

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                if (isDirty && !window.confirm(t("discardConfirm"))) return;
                onClose();
            }
            if ((event.metaKey || event.ctrlKey) && event.key === "s") {
                event.preventDefault();
                void onSubmit();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [isDirty, onClose, onSubmit, t]);

    return (
        <form onSubmit={onSubmit} className="relative flex flex-col bg-muted/30" aria-label={t("title")}>
            {/** Compact header strip — thumb, name + dirty chip, save bar. Stays inline with the table row. */}
            <header className="flex items-center gap-2 border-border border-b px-4 py-2">
                {product.imageUrl !== null ? (
                    // oxlint-disable-next-line nextjs/no-img-element -- mock CDN
                    <img
                        src={product.imageUrl}
                        alt={product.name[locale]}
                        className="size-7 shrink-0 rounded object-cover ring-1 ring-border"
                    />
                ) : (
                    <div className="grid size-7 shrink-0 place-items-center rounded bg-muted text-muted-foreground ring-1 ring-border">
                        <ImageOff className="size-3.5" aria-hidden="true" />
                    </div>
                )}
                <p className="truncate font-medium text-foreground text-ui">{product.name[locale] || `#${product.id}`}</p>
                <StatusBadge tone={productStatusTone[watchedStatus]}>{statusT(watchedStatus)}</StatusBadge>
                {isDirty && (
                    <span
                        className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-1.5 py-0.5 text-warning text-meta"
                        title={t("dirty")}
                    >
                        <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                        {t("dirty")}
                    </span>
                )}
                <span className="ms-auto inline-flex items-center gap-1.5">
                    <Link
                        href={`/products/${product.id}` as never}
                        className="hidden items-center gap-1 rounded-md px-2 py-1 text-muted-foreground text-meta hover:bg-accent hover:text-foreground sm:inline-flex"
                    >
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                        {t("openFullEdit")}
                    </Link>
                    <Button type="button" variant="ghost" size="sm" className="h-7 px-2" onClick={onClose}>
                        {t("cancel")}
                    </Button>
                    <Button
                        variant="primary"
                        type="submit"
                        size="sm"
                        disabled={mutation.isPending}
                        className={cn("h-7", mutation.isPending && "opacity-70")}
                    >
                        {mutation.isPending ? t("saving") : t("save")}
                    </Button>
                </span>
            </header>

            {/**
             * Compact dense grid — WordPress-style row-replace editor. Twelve-column track lets
             * every field claim only what it needs; no oversized inputs.
             */}
            <div className="grid grid-cols-12 gap-x-3 gap-y-3 px-4 py-4">
                <Field id="name" label={t("name")} error={errors.name?.message} span="col-span-12 md:col-span-6">
                    <Input id="name" {...register("name")} />
                </Field>
                <Field
                    id="slug"
                    label={t("slug")}
                    error={errors.slug?.message}
                    span="col-span-6 md:col-span-3"
                    hint={`/${watch("slug") || "product-slug"}`}
                >
                    <Input id="slug" dir="ltr" className="text-meta" {...register("slug")} />
                </Field>
                <Field
                    id="sku"
                    label={t("sku")}
                    helper={<HelperTooltip>{t("gtinHint")}</HelperTooltip>}
                    error={errors.sku?.message}
                    span="col-span-6 md:col-span-2"
                >
                    <Input id="sku" dir="ltr" className="font-mono text-meta" {...register("sku")} />
                </Field>
                <Field id="gtin" label={t("gtin")} span="col-span-6 md:col-span-2">
                    <Input id="gtin" dir="ltr" className="font-mono text-meta" {...register("gtin")} />
                </Field>

                <Controller
                    control={control}
                    name="regularPriceMinor"
                    render={({ field }) => (
                        <Field
                            id="regularPriceMinor"
                            label={t("regularPrice")}
                            error={errors.regularPriceMinor?.message}
                            span="col-span-6 md:col-span-3"
                        >
                            <MoneyInput
                                id="regularPriceMinor"
                                valueMinor={field.value}
                                onChangeMinor={(value) => field.onChange(value ?? 0)}
                                min={0}
                                step={1000}
                            />
                        </Field>
                    )}
                />
                <Controller
                    control={control}
                    name="salePriceMinor"
                    render={({ field }) => (
                        <Field
                            id="salePriceMinor"
                            label={t("salePrice")}
                            error={errors.salePriceMinor?.message}
                            hint={t("salePriceHint")}
                            span="col-span-6 md:col-span-3"
                        >
                            <MoneyInput
                                id="salePriceMinor"
                                valueMinor={field.value}
                                onChangeMinor={field.onChange}
                                nullable
                                min={0}
                                step={1000}
                            />
                        </Field>
                    )}
                />

                <Controller
                    control={control}
                    name="status"
                    render={({ field }) => (
                        <Field id="status" label={t("status")} error={errors.status?.message} span="col-span-6 md:col-span-3">
                            <Select value={field.value} onValueChange={(value) => field.onChange(value as ProductStatus)}>
                                <SelectTrigger id="status">
                                    <SelectValue>{statusT(field.value)}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {STATUSES.map((status) => (
                                        <SelectItem key={status} value={status}>
                                            {statusT(status)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    )}
                />

                <Controller
                    control={control}
                    name="catalogVisibility"
                    render={({ field }) => (
                        <Field id="catalogVisibility" label={t("visibility")} span="col-span-6 md:col-span-3">
                            <Select value={field.value} onValueChange={(value) => field.onChange(value as CatalogVisibility)}>
                                <SelectTrigger id="catalogVisibility">
                                    <SelectValue>{visibilityT(field.value)}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {VISIBILITIES.map((value) => (
                                        <SelectItem key={value} value={value}>
                                            {visibilityT(value)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    )}
                />

                <Controller
                    control={control}
                    name="brandId"
                    render={({ field }) => (
                        <Field id="brandId" label={t("brand")} span="col-span-6 md:col-span-3">
                            <Select
                                value={field.value === null ? NO_BRAND : String(field.value)}
                                onValueChange={(value) => field.onChange(value === NO_BRAND ? null : Number(value))}
                            >
                                <SelectTrigger id="brandId" loading={brandsQuery.isPending}>
                                    <SelectValue>{brandLabel(field.value)}</SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NO_BRAND}>{t("noBrand")}</SelectItem>
                                    {brands.map((brand) => (
                                        <SelectItem key={brand.id} value={String(brand.id)}>
                                            {brand.name[locale] || `#${brand.id}`}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </Field>
                    )}
                />

                <Controller
                    control={control}
                    name="saleStartsAt"
                    render={({ field: startsField }) => (
                        <Controller
                            control={control}
                            name="saleEndsAt"
                            render={({ field: endsField }) => (
                                <Field
                                    id="saleSchedule"
                                    label={t("saleSchedule")}
                                    hint={t("saleScheduleHint")}
                                    helper={<HelperTooltip>{t("saleScheduleHint")}</HelperTooltip>}
                                    span="col-span-12"
                                >
                                    <JalaliDateRangeInput
                                        value={{
                                            from: typeof startsField.value === "string" ? startsField.value.slice(0, 10) : null,
                                            to: typeof endsField.value === "string" ? endsField.value.slice(0, 10) : null,
                                        }}
                                        onChange={(next) => {
                                            startsField.onChange(next.from);
                                            endsField.onChange(next.to);
                                        }}
                                        hideQuickPicks
                                    />
                                </Field>
                            )}
                        />
                    )}
                />

                {canEditStock && manageStock && (
                    <Controller
                        control={control}
                        name="lowStockThreshold"
                        render={({ field }) => (
                            <Field
                                id="lowStockThreshold"
                                label={t("lowStockThreshold")}
                                helper={<HelperTooltip>{t("lowStockThresholdHint")}</HelperTooltip>}
                                span="col-span-6 md:col-span-3"
                            >
                                <NumberField
                                    id="lowStockThreshold"
                                    value={field.value}
                                    onValueChange={field.onChange}
                                    nullable
                                    min={0}
                                />
                            </Field>
                        )}
                    />
                )}

                {canEditStock && manageStock && (
                    <Controller
                        control={control}
                        name="backorders"
                        render={({ field }) => (
                            <Field id="backorders" label={t("backorders")} span="col-span-6 md:col-span-3">
                                <Select
                                    value={field.value}
                                    onValueChange={(value) => field.onChange(value as "no" | "notify" | "yes")}
                                >
                                    <SelectTrigger id="backorders">
                                        <SelectValue>{backordersT(field.value)}</SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {BACKORDER_OPTIONS.map((value) => (
                                            <SelectItem key={value} value={value}>
                                                {backordersT(value)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>
                        )}
                    />
                )}

                {canEditStock ? (
                    <>
                        <Controller
                            control={control}
                            name="manageStock"
                            render={({ field }) => (
                                <ToggleRow
                                    id="manageStock"
                                    span="col-span-12 md:col-span-4"
                                    title={t("manageStock")}
                                    description={t("manageStockHint")}
                                    icon={<Boxes className="size-4" aria-hidden="true" />}
                                    checked={field.value}
                                    onChange={field.onChange}
                                />
                            )}
                        />

                        {manageStock ? (
                            <Controller
                                control={control}
                                name="stockQuantity"
                                render={({ field }) => (
                                    <Field
                                        id="stockQuantity"
                                        label={t("stockQuantity")}
                                        error={errors.stockQuantity?.message}
                                        span="col-span-6 md:col-span-4"
                                    >
                                        <NumberField
                                            id="stockQuantity"
                                            value={field.value}
                                            onValueChange={field.onChange}
                                            nullable
                                            min={0}
                                        />
                                    </Field>
                                )}
                            />
                        ) : (
                            <Controller
                                control={control}
                                name="stockStatus"
                                render={({ field }) => (
                                    <Field id="stockStatus" label={t("stockStatus")} span="col-span-6 md:col-span-4">
                                        <Select
                                            value={field.value}
                                            onValueChange={(value) => field.onChange(value as StockStatus)}
                                        >
                                            <SelectTrigger id="stockStatus">
                                                <SelectValue>{stockT(field.value)}</SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                {STOCK_STATUSES.map((status) => (
                                                    <SelectItem key={status} value={status}>
                                                        {stockT(status)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </Field>
                                )}
                            />
                        )}
                    </>
                ) : (
                    <p className="col-span-12 text-meta text-muted-foreground md:col-span-8">{t("variableStockHint")}</p>
                )}

                <Controller
                    control={control}
                    name="featured"
                    render={({ field }) => (
                        <ToggleRow
                            id="featured"
                            span="col-span-12 md:col-span-4"
                            title={t("featured")}
                            description={t("featuredHint")}
                            icon={<Sparkles className="size-4" aria-hidden="true" />}
                            checked={field.value}
                            onChange={field.onChange}
                            compact
                        />
                    )}
                />

                <Controller
                    control={control}
                    name="categoryIdsCsv"
                    render={({ field }) => (
                        <Field id="categoryIdsCsv" label={t("categories")} hint={t("idCsvHint")} span="col-span-12 md:col-span-6">
                            <TokenInput
                                id="categoryIdsCsv"
                                value={field.value}
                                onChange={field.onChange}
                                icon={<FolderTree className="size-3.5" aria-hidden="true" />}
                                placeholder="1, 2, 3"
                            />
                        </Field>
                    )}
                />
                <Controller
                    control={control}
                    name="tagIdsCsv"
                    render={({ field }) => (
                        <Field id="tagIdsCsv" label={t("tags")} hint={t("idCsvHint")} span="col-span-12 md:col-span-6">
                            <TokenInput
                                id="tagIdsCsv"
                                value={field.value}
                                onChange={field.onChange}
                                icon={<Tag className="size-3.5" aria-hidden="true" />}
                                placeholder="1, 2, 3"
                            />
                        </Field>
                    )}
                />
            </div>
        </form>
    );
}

interface TokenInputProps {
    id: string;
    value: string;
    onChange: (next: string) => void;
    placeholder?: string;
    icon: React.ReactNode;
}

/**
 * Reads the CSV value, surfaces parsed ids as removable chips above the field, lets the user
 * keep typing additional ids in the underlying input. A pure cosmetic upgrade — the field still
 * binds to the same comma-separated string the zod schema expects.
 */
function TokenInput({ id, value, onChange, placeholder, icon }: TokenInputProps) {
    const ids = value
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

    const removeAt = (index: number) => {
        const next = ids.filter((_, i) => i !== index).join(",");
        onChange(next);
    };

    return (
        <div className="flex flex-col gap-1.5">
            {ids.length > 0 && (
                <div className="flex flex-wrap gap-1">
                    {ids.map((id, index) => (
                        // oxlint-disable-next-line react/no-array-index-key -- ids may repeat while the user is mid-typing; the position disambiguates them locally
                        <Badge key={`${id}-${index}`} variant="secondary" className="gap-1 ps-2 pe-1">
                            {icon}
                            <span className="font-mono text-micro">#{id}</span>
                            <button
                                type="button"
                                onClick={() => removeAt(index)}
                                className="grid size-4 place-items-center rounded-full hover:bg-foreground/10"
                                aria-label="Remove"
                            >
                                <X className="size-3" aria-hidden="true" />
                            </button>
                        </Badge>
                    ))}
                </div>
            )}
            <Input
                id={id}
                dir="ltr"
                placeholder={placeholder}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                className="font-mono text-meta"
            />
        </div>
    );
}
