"use client";

import { OverlayTarget } from "@raayti/panel-kit/motion";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { Controller, useFormState, useWatch } from "react-hook-form";

import { type PickerProduct, ProductPicker } from "#/components/business/product-picker";
import { MediaPicker } from "#/components/media-picker";
import { Field, FieldGrid } from "#/components/record/field";
import { RecordCard } from "#/components/record/record-card";
import { SettingRow, SettingRowGroup } from "#/components/record/setting-row";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { NumberField } from "#/components/ui/number-field";
import { Separator } from "#/components/ui/separator";
import { Switch } from "#/components/ui/switch";
import { FileText, Plus, Trash2 } from "#/icons";
import type { AdminMedia } from "#/lib/types";

import type { ProductDetailFormValues } from "../schema";

import { IdentifierFields } from "./identifier-fields";
import { PriceFields } from "./price-fields";
import { AutomaticSuggestionsRow, ExplainLink, usePickCap } from "./related-recs";
import { IdSelect, nullableText, useErrorText, useProductForm } from "./shared";
import { StockFields } from "./stock-fields";

/** Price + sale bound to the product's own fields. */
function ProductPrice() {
    const errorText = useErrorText();
    const { control, setValue } = useProductForm();
    const [regularPriceMinor, salePriceMinor, saleStartsAt, saleEndsAt] = useWatch({
        control,
        name: ["regularPriceMinor", "salePriceMinor", "saleStartsAt", "saleEndsAt"],
    });
    const { errors } = useFormState({ control, name: ["regularPriceMinor", "salePriceMinor"] });
    return (
        <PriceFields
            idPrefix="product"
            value={{ regularPriceMinor, salePriceMinor, saleStartsAt, saleEndsAt }}
            errors={{
                regularPriceMinor: errorText(errors.regularPriceMinor?.message),
                salePriceMinor: errorText(errors.salePriceMinor?.message),
            }}
            onChange={(next) => {
                const keys = ["regularPriceMinor", "salePriceMinor", "saleStartsAt", "saleEndsAt"] as const;
                const current = { regularPriceMinor, salePriceMinor, saleStartsAt, saleEndsAt };
                for (const key of keys) {
                    if (next[key] !== current[key]) setValue(key, next[key], { shouldDirty: true, shouldValidate: false });
                }
            }}
        />
    );
}

/**
 * «قیمت و موجودی» (`docs/detail-pages.md` §2.2 item 4) for a simple product, «قیمت» for an external
 * one: price and sale with its schedule, then (simple only) stock tracking with quantity, threshold
 * and backorders, the identifiers, and «فقط یک عدد در هر سفارش». Stock is form state, saved by Save.
 */
export function PricingCard({ defaultThreshold }: { defaultThreshold: number }) {
    const t = useTranslations("Products.record.pricing");
    const { control } = useProductForm();
    const type = useWatch({ control, name: "type" });
    const simple = type === "simple";
    return (
        <RecordCard title={simple ? t("title") : t("priceTitle")}>
            <ProductPrice />
            <Separator />
            {simple && (
                <>
                    <Controller
                        control={control}
                        name="stock"
                        render={({ field }) => (
                            <StockFields
                                idPrefix="stock"
                                value={field.value}
                                onChange={field.onChange}
                                defaultThreshold={defaultThreshold}
                            />
                        )}
                    />
                    <Separator />
                </>
            )}
            <IdentifierFields />
            {simple && (
                <Controller
                    control={control}
                    name="soldIndividually"
                    render={({ field }) => (
                        <SettingRow
                            htmlFor="soldIndividually"
                            label={t("soldIndividually")}
                            hint={t("soldIndividuallyHint")}
                            control={
                                <Switch
                                    id="soldIndividually"
                                    aria-describedby="soldIndividually-hint"
                                    checked={field.value}
                                    onCheckedChange={field.onChange}
                                />
                            }
                        />
                    )}
                />
            )}
        </RecordCard>
    );
}

/** «پیوند خرید» for an external product: where the buy button goes, and what it says. */
export function ExternalLinkCard() {
    const t = useTranslations("Products.record.external");
    const { register } = useProductForm();
    return (
        <RecordCard title={t("title")} description={t("description")}>
            <FieldGrid>
                <Field label={t("url")} htmlFor="externalUrl" span="full">
                    <Input
                        id="externalUrl"
                        dir="ltr"
                        inputMode="url"
                        placeholder="https://"
                        {...register("externalUrl", nullableText)}
                    />
                </Field>
                <Field label={t("buttonText")} htmlFor="externalButtonText">
                    <Input
                        id="externalButtonText"
                        placeholder={t("buttonTextPlaceholder")}
                        {...register("externalButtonText", nullableText)}
                    />
                </Field>
            </FieldGrid>
        </RecordCard>
    );
}

/** The product being edited cannot be linked to itself. */
function useNotSelf(selfId: number | null) {
    const t = useTranslations("ProductPicker.reasons");
    return useCallback((product: PickerProduct) => (selfId !== null && product.id === selfId ? t("self") : null), [selfId, t]);
}

/** «محصولات این گروه»: the products a grouped product sells together, in drag-and-drop order. */
export function GroupedCard({ productId }: { productId: number | null }) {
    const t = useTranslations("Products.record.grouped");
    const { control } = useProductForm();
    const notSelf = useNotSelf(productId);
    return (
        <RecordCard title={t("title")} description={t("description")}>
            <Controller
                control={control}
                name="groupedMemberIds"
                render={({ field }) => (
                    <ProductPicker
                        value={field.value}
                        onChange={field.onChange}
                        display="sortable"
                        unavailable={notSelf}
                        placeholder={t("placeholder")}
                        aria-label={t("title")}
                    />
                )}
            />
        </RecordCard>
    );
}

/** The last path segment of a file URL, decoded, as a readable file name. */
function fileName(url: string | null | undefined): string | null {
    if (url === null || url === undefined || url === "") return null;
    try {
        const segment = new URL(url, "https://x.invalid").pathname.split("/").filter(Boolean).pop();
        return segment === undefined ? null : decodeURIComponent(segment);
    } catch {
        return null;
    }
}

/**
 * «فایل‌های دانلودی» for a digital product (§2.2 item 8): one row per file with its name, the media
 * file, the download limit and the expiry in days. Maps to `downloads`.
 */
export function DownloadsCard({ initialUrls }: { initialUrls: ReadonlyMap<number, string | null> }) {
    const t = useTranslations("Products.record.downloads");
    const { control, setValue } = useProductForm();
    const downloads = useWatch({ control, name: "downloads" });
    const [urls, setUrls] = useState<Map<number, string | null>>(() => new Map(initialUrls));
    /** Which row the media picker fills (`new` appends one); mounted through `OverlayTarget`. */
    const [picking, setPicking] = useState<{ slot: number | "new" } | null>(null);

    const write = (next: ProductDetailFormValues["downloads"]) =>
        setValue(
            "downloads",
            next.map((row, position) => ({ ...row, position })),
            { shouldDirty: true },
        );
    const onPick = (selection: AdminMedia | AdminMedia[]) => {
        const media = Array.isArray(selection) ? selection[0] : selection;
        if (media === undefined) return;
        setUrls((current) => new Map(current).set(media.id, media.url));
        const label = fileName(media.url) ?? `#${media.id}`;
        const slot = picking?.slot;
        if (slot === "new") {
            write([
                ...downloads,
                {
                    mediaId: media.id,
                    fileLabel: label,
                    downloadLimit: null,
                    downloadExpiryDays: null,
                    position: downloads.length,
                },
            ]);
        } else if (typeof slot === "number") {
            write(downloads.map((row, index) => (index === slot ? { ...row, mediaId: media.id } : row)));
        }
        setPicking(null);
    };

    return (
        <RecordCard
            title={t("title")}
            description={t("description")}
            action={
                downloads.length > 0 ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPicking({ slot: "new" })}>
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                ) : undefined
            }
        >
            {downloads.length === 0 ? (
                <div className="flex flex-col items-start gap-2">
                    <p className="text-muted-foreground text-ui">{t("empty")}</p>
                    <Button type="button" size="sm" onClick={() => setPicking({ slot: "new" })}>
                        <Plus aria-hidden="true" />
                        {t("add")}
                    </Button>
                </div>
            ) : (
                <ul className="flex flex-col divide-y divide-border-subtle">
                    {downloads.map((row, index) => (
                        <li key={`${row.id ?? "new"}-${index}`} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                            <div className="flex items-end gap-2">
                                <Field label={t("name")} htmlFor={`download-${index}-label`} className="flex-1">
                                    <Input
                                        id={`download-${index}-label`}
                                        value={row.fileLabel}
                                        onChange={(event) =>
                                            write(
                                                downloads.map((r, i) =>
                                                    i === index ? { ...r, fileLabel: event.target.value } : r,
                                                ),
                                            )
                                        }
                                    />
                                </Field>
                                <IconButton
                                    type="button"
                                    variant="ghost"
                                    tone="danger"
                                    size="sm"
                                    aria-label={t("remove", { name: row.fileLabel })}
                                    onClick={() => write(downloads.filter((_, i) => i !== index))}
                                >
                                    <Trash2 aria-hidden="true" />
                                </IconButton>
                            </div>
                            <FieldGrid cols={3}>
                                <Field label={t("file")} htmlFor={`download-${index}-file`}>
                                    <Button
                                        id={`download-${index}-file`}
                                        type="button"
                                        variant="outline"
                                        size="md"
                                        className="justify-start overflow-hidden"
                                        onClick={() => setPicking({ slot: index })}
                                    >
                                        <FileText aria-hidden="true" />
                                        <bdi dir="ltr" className="truncate">
                                            {fileName(urls.get(row.mediaId)) ?? `#${row.mediaId}`}
                                        </bdi>
                                    </Button>
                                </Field>
                                <Field label={t("limit")} htmlFor={`download-${index}-limit`}>
                                    <NumberField
                                        id={`download-${index}-limit`}
                                        value={row.downloadLimit}
                                        nullable
                                        min={0}
                                        placeholder={t("unlimited")}
                                        onValueChange={(next) =>
                                            write(downloads.map((r, i) => (i === index ? { ...r, downloadLimit: next } : r)))
                                        }
                                    />
                                </Field>
                                <Field label={t("expiry")} htmlFor={`download-${index}-expiry`}>
                                    <NumberField
                                        id={`download-${index}-expiry`}
                                        value={row.downloadExpiryDays}
                                        nullable
                                        min={0}
                                        placeholder={t("unlimited")}
                                        onValueChange={(next) =>
                                            write(downloads.map((r, i) => (i === index ? { ...r, downloadExpiryDays: next } : r)))
                                        }
                                    />
                                </Field>
                            </FieldGrid>
                        </li>
                    ))}
                </ul>
            )}
            <OverlayTarget target={picking} identity={(row) => String(row.slot)}>
                {(row, { open }) => (
                    <MediaPicker
                        open={open}
                        mode="single"
                        value={typeof row.slot === "number" ? (downloads[row.slot]?.mediaId ?? null) : null}
                        onOpenChange={(next) => (next ? undefined : setPicking(null))}
                        onSelect={onPick}
                    />
                )}
            </OverlayTarget>
        </RecordCard>
    );
}

/**
 * «ارسال» (§2.2 item 9): whether the product ships at all, then its weight, package size and shipping
 * class. A digital product keeps just the switch (the downloads card takes over).
 */
export function ShippingCard({ shippingClassOptions }: { shippingClassOptions: readonly { id: number; name: string }[] }) {
    const t = useTranslations("Products.record.shipping");
    const { control } = useProductForm();
    const [isDigital, type] = useWatch({ control, name: ["isDigital", "type"] });
    const ships = !isDigital && type !== "grouped" && type !== "external";
    const unitField = (name: "weightGrams" | "lengthMm" | "widthMm" | "heightMm", label: string, unit: string) => (
        <Controller
            control={control}
            name={name}
            render={({ field }) => (
                <Field label={label} htmlFor={name}>
                    <NumberField id={name} value={field.value} nullable min={0} onValueChange={field.onChange} suffix={unit} />
                </Field>
            )}
        />
    );
    return (
        <RecordCard title={t("title")}>
            {(type === "simple" || type === "variable") && (
                <Controller
                    control={control}
                    name="isDigital"
                    render={({ field }) => (
                        <SettingRow
                            htmlFor="isDigital"
                            label={t("digital")}
                            hint={t("digitalHint")}
                            control={
                                <Switch
                                    id="isDigital"
                                    aria-describedby="isDigital-hint"
                                    checked={field.value}
                                    onCheckedChange={field.onChange}
                                />
                            }
                        />
                    )}
                />
            )}
            {ships && (
                <>
                    <FieldGrid>{unitField("weightGrams", t("weight"), t("grams"))}</FieldGrid>
                    <fieldset className="flex flex-col gap-1.5">
                        <legend className="mb-1.5 font-medium text-foreground text-ui">{t("dimensions")}</legend>
                        <FieldGrid cols={3}>
                            {unitField("lengthMm", t("length"), t("mm"))}
                            {unitField("widthMm", t("width"), t("mm"))}
                            {unitField("heightMm", t("height"), t("mm"))}
                        </FieldGrid>
                    </fieldset>
                    <FieldGrid>
                        <Controller
                            control={control}
                            name="shippingClassId"
                            render={({ field }) => (
                                <Field label={t("shippingClass")} htmlFor="shippingClassId">
                                    <IdSelect
                                        id="shippingClassId"
                                        value={field.value}
                                        options={shippingClassOptions}
                                        noneLabel={t("none")}
                                        onChange={field.onChange}
                                    />
                                </Field>
                            )}
                        />
                    </FieldGrid>
                </>
            )}
        </RecordCard>
    );
}

/**
 * «محصولات مرتبط» (§2.2 item 10, `docs/recommendations-reference.md`): the merchant's "similar picks"
 * (upsells) and "goes with" picks (cross-sells), each up to 10 in drag-and-drop order. They lead the
 * product page's "Similar items" and "Goes well with this" rails, before the automatic suggestions,
 * which the switch below can turn off. «چرا این پیشنهادها؟» opens the explain sheet.
 */
export function RelatedCard({ productId }: { productId: number | null }) {
    const t = useTranslations("Products.record.related");
    const { control } = useProductForm();
    const notSelf = useNotSelf(productId);
    const [upsellIds, crossSellIds] = useWatch({ control, name: ["upsellIds", "crossSellIds"] });
    const upsellCap = usePickCap(upsellIds ?? [], notSelf);
    const crossSellCap = usePickCap(crossSellIds ?? [], notSelf);
    return (
        <RecordCard title={t("title")} action={productId === null ? undefined : <ExplainLink productId={productId} />}>
            <SettingRowGroup>
                <Controller
                    control={control}
                    name="upsellIds"
                    render={({ field }) => (
                        <Field label={t("upsells")} htmlFor="upsellIds" hint={t("upsellsHint")}>
                            <ProductPicker
                                id="upsellIds"
                                value={field.value}
                                onChange={field.onChange}
                                display="sortable"
                                unavailable={upsellCap}
                                placeholder={t("placeholder")}
                                aria-label={t("upsells")}
                            />
                        </Field>
                    )}
                />
                <Controller
                    control={control}
                    name="crossSellIds"
                    render={({ field }) => (
                        <Field label={t("crossSells")} htmlFor="crossSellIds" hint={t("crossSellsHint")}>
                            <ProductPicker
                                id="crossSellIds"
                                value={field.value}
                                onChange={field.onChange}
                                display="sortable"
                                unavailable={crossSellCap}
                                placeholder={t("placeholder")}
                                aria-label={t("crossSells")}
                            />
                        </Field>
                    )}
                />
                {productId === null ? null : <AutomaticSuggestionsRow productId={productId} />}
            </SettingRowGroup>
        </RecordCard>
    );
}
