"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { useFormState, useWatch } from "react-hook-form";

import { Field, FieldGrid } from "#/components/record/field";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { NumberField } from "#/components/ui/number-field";
import { Separator } from "#/components/ui/separator";
import { ImageIcon, Trash2 } from "#/icons";
import { variantUrl } from "#/lib/media-variants";
import { SheetFrame, SheetNotFound, useCloseSheet } from "#/lib/sheets";
import { SheetGuard } from "#/lib/sheets/guard";
import { cn } from "#/lib/utils";

import { VERSION_STATUSES, type VersionDraft } from "../schema";
import { useMediaUrlMap } from "../sections/media-url-map";

import { PriceFields } from "./price-fields";
import { EnumSelect, useErrorText, useProductForm } from "./shared";
import { StockFields } from "./stock-fields";
import { versionSheet } from "./version-sheets-definition";

/**
 * The version sheet (`docs/detail-pages.md` §2.2 item 5, 560px): everything about one version that
 * the table row has no room for. Its image (picked from the product's images), price, sale and
 * schedule, stock settings, SKU, weight and size, and status. It edits a local draft; «اعمال» writes
 * it to the page form (still nothing on the server until the header Save).
 */
export function VersionSheet({
    defaultThreshold,
    nameOf,
}: {
    defaultThreshold: number;
    nameOf: (version: VersionDraft) => string;
}): ReactNode {
    const versionKey = versionSheet.useParams()?.key ?? "";
    const closeSheet = useCloseSheet();
    const onClose = () => closeSheet({ discard: true });
    const t = useTranslations("Products.record.versionSheet");
    const tVersions = useTranslations("Products.record.versions");
    const tShipping = useTranslations("Products.record.shipping");
    const tPricing = useTranslations("Products.record.pricing");
    const errorText = useErrorText();
    const { control, getValues, setValue } = useProductForm();
    const imageIds = useWatch({ control, name: "imageMediaIds" });
    const index = getValues("versions").findIndex((version) => version.key === versionKey);
    const { errors } = useFormState({ control, name: `versions.${index}` as const });
    const [draft, setDraft] = useState<VersionDraft | null>(() => getValues("versions")[index] ?? null);
    const { getMedia } = useMediaUrlMap();
    const [initial] = useState(draft);
    if (draft === null) return <SheetNotFound />;

    const set = (patch: Partial<VersionDraft>) => setDraft((current) => (current === null ? current : { ...current, ...patch }));
    const apply = () => {
        const versions = getValues("versions");
        const at = versions.findIndex((version) => version.key === versionKey);
        if (at !== -1)
            setValue(`versions.${at}`, draft, { shouldDirty: true, shouldValidate: errors.versions?.[at] !== undefined });
        onClose();
    };
    const remove = () => {
        setValue(
            "versions",
            getValues("versions").filter((version) => version.key !== versionKey),
            { shouldDirty: true },
        );
        onClose();
    };
    const unitField = (key: "weightGrams" | "lengthMm" | "widthMm" | "heightMm", label: string, unit: string) => (
        <Field label={label} htmlFor={`version-${key}`}>
            <NumberField
                id={`version-${key}`}
                value={draft[key]}
                nullable
                min={0}
                onValueChange={(next) => set({ [key]: next })}
                suffix={unit}
            />
        </Field>
    );

    return (
        <SheetGuard when={draft !== initial}>
            <SheetFrame
                title={<span dir="auto">{nameOf(draft)}</span>}
                description={draft.sku ? <bdi dir="ltr">{draft.sku}</bdi> : t("title")}
                footer={
                    <div className="flex w-full items-center gap-2">
                        <Button type="button" variant="ghost" tone="danger" size="sm" onClick={remove}>
                            <Trash2 aria-hidden="true" />
                            {t("remove")}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" className="ms-auto" onClick={onClose}>
                            {t("cancel")}
                        </Button>
                        <Button type="button" variant="primary" size="sm" onClick={apply}>
                            {t("apply")}
                        </Button>
                    </div>
                }
            >
                <div className="flex flex-col gap-5">
                    <section className="flex flex-col gap-2" aria-labelledby="version-image-label">
                        <h3 id="version-image-label" className="font-semibold text-foreground text-ui">
                            {t("image")}
                        </h3>
                        <div className="flex flex-wrap gap-2">
                            <ImageChoice
                                selected={draft.imageMediaId === null}
                                label={t("noImage")}
                                onSelect={() => set({ imageMediaId: null })}
                            />
                            {imageIds.map((id, position) => (
                                <ImageChoice
                                    key={id}
                                    selected={draft.imageMediaId === id}
                                    label={`${t("image")} ${position + 1}`}
                                    url={variantUrl(getMedia(id), "thumbnail")}
                                    onSelect={() => set({ imageMediaId: id })}
                                />
                            ))}
                        </div>
                        {imageIds.length === 0 && <p className="text-meta text-muted-foreground">{t("imageHint")}</p>}
                    </section>
                    <Separator />
                    <section className="flex flex-col gap-3">
                        <h3 className="font-semibold text-foreground text-ui">{t("price")}</h3>
                        <PriceFields
                            idPrefix="version"
                            value={draft}
                            onChange={(next) => set(next)}
                            errors={{
                                regularPriceMinor:
                                    draft.status === "active" && draft.regularPriceMinor === null
                                        ? errorText("version_price_required")
                                        : undefined,
                                salePriceMinor:
                                    draft.salePriceMinor !== null &&
                                    draft.regularPriceMinor !== null &&
                                    draft.salePriceMinor >= draft.regularPriceMinor
                                        ? errorText("sale_price_must_be_below_regular")
                                        : undefined,
                            }}
                        />
                    </section>
                    <Separator />
                    <section className="flex flex-col gap-3">
                        <h3 className="font-semibold text-foreground text-ui">{t("stock")}</h3>
                        <StockFields
                            idPrefix="version-stock"
                            value={draft.stock}
                            onChange={(stock) => set({ stock })}
                            defaultThreshold={defaultThreshold}
                            showBackorderTip={false}
                        />
                    </section>
                    <Separator />
                    <section className="flex flex-col gap-3">
                        <h3 className="font-semibold text-foreground text-ui">{t("identifiers")}</h3>
                        <FieldGrid>
                            <Field label={tPricing("sku")} htmlFor="version-sku">
                                <Input
                                    id="version-sku"
                                    dir="ltr"
                                    className="font-mono"
                                    value={draft.sku ?? ""}
                                    onChange={(event) => set({ sku: event.target.value === "" ? null : event.target.value })}
                                />
                            </Field>
                            <Field label={t("status")} htmlFor="version-status">
                                <EnumSelect
                                    id="version-status"
                                    value={draft.status}
                                    options={VERSION_STATUSES}
                                    label={(status) => tVersions(`statusOptions.${status}`)}
                                    onChange={(status) => set({ status })}
                                />
                            </Field>
                        </FieldGrid>
                    </section>
                    <Separator />
                    <section className="flex flex-col gap-3">
                        <h3 className="font-semibold text-foreground text-ui">{t("shipping")}</h3>
                        <FieldGrid>{unitField("weightGrams", tShipping("weight"), tShipping("grams"))}</FieldGrid>
                        <FieldGrid cols={3}>
                            {unitField("lengthMm", tShipping("length"), tShipping("mm"))}
                            {unitField("widthMm", tShipping("width"), tShipping("mm"))}
                            {unitField("heightMm", tShipping("height"), tShipping("mm"))}
                        </FieldGrid>
                    </section>
                </div>
            </SheetFrame>
        </SheetGuard>
    );
}

/** One image option (or «بدون تصویر») in the version's image picker. */
function ImageChoice({
    selected,
    label,
    url,
    onSelect,
}: {
    selected: boolean;
    label: string;
    url?: string | null;
    onSelect: () => void;
}) {
    return (
        <button
            type="button"
            aria-pressed={selected}
            aria-label={label}
            title={label}
            onClick={onSelect}
            className={cn(
                "grid size-16 place-items-center overflow-hidden rounded-md border bg-inset outline-none",
                "focus-visible:outline-2 focus-visible:outline-ring",
                selected ? "border-selected-border bg-selected" : "border-border-subtle hover:bg-accent",
            )}
        >
            {url === undefined ? (
                <span className="px-1 text-center text-micro text-muted-foreground">{label}</span>
            ) : url === null ? (
                <ImageIcon className="size-4 text-faint" aria-hidden="true" />
            ) : (
                // oxlint-disable-next-line nextjs/no-img-element -- media thumbnail, no Next/Image loader configured
                <img src={url} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
            )}
        </button>
    );
}
