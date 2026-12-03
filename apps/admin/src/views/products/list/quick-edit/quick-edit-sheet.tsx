"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo } from "react";
import { Controller, FormProvider, useForm, useFormContext, useFormState, useWatch } from "react-hook-form";

import { useEditingLocale } from "#/components/localized";
import { Field, FieldGrid, fieldDescribedBy } from "#/components/record/field";
import { ConfirmLeaveDialog } from "#/components/record/leave-guard";
import { isSaveShortcut, useRecordForm } from "#/components/record/record-form";
import { SettingRow } from "#/components/record/setting-row";
import { StatusBadge } from "#/components/StatusBadge";
import { Button, buttonVariants, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Kbd } from "#/components/ui/kbd";
import { SheetDescription, SheetTitle } from "#/components/ui/sheet";
import { Switch } from "#/components/ui/switch";
import { toast } from "#/components/ui/toast";
import { ExternalLink, X } from "#/icons";
import { formatMoney } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useQuickEditProduct } from "#/lib/products/mutations";
import { useProductRow } from "#/lib/products/queries";
import { useSettingsGroup } from "#/lib/queries/settings-groups";
import { routes } from "#/lib/routes";
import { SheetBackButton, SheetLoading, SheetNotFound, useCloseSheet, useSheetScrollMemory } from "#/lib/sheets";
import { useSheetRecordGuard } from "#/lib/sheets/guard";
import type { AdminProduct } from "#/lib/types";
import { cn } from "#/lib/utils";
import { IdentifierFields } from "#/views/products/detail/cards/identifier-fields";
import { OrganisationFields } from "#/views/products/detail/cards/organisation-fields";
import { PriceFields, type PriceValue } from "#/views/products/detail/cards/price-fields";
import { EnumSelect, useErrorText } from "#/views/products/detail/cards/shared";
import { StockFields } from "#/views/products/detail/cards/stock-fields";
import { parseSaveFailure } from "#/views/products/detail/product-save";
import { ProductThumb } from "#/views/products/reviews/product-thumb";

import { productStatusTone } from "../columns";

import {
    QUICK_EDIT_FIELD_ORDER,
    quickEditDefaults,
    quickEditPayload,
    quickEditSchema,
    quickEditScope,
    type QuickEditValues,
} from "./quick-edit-schema";
import { quickEditSheet } from "./quick-edit-sheet-definition";

const STATUSES = ["publish", "draft", "pending", "private"] as const;
const VISIBILITIES = ["visible", "catalog", "search", "hidden"] as const;
/** The platform's own default when the products settings group hasn't loaded (or doesn't say). */
const FALLBACK_LOW_STOCK_THRESHOLD = 5;

/**
 * «ویرایش سریع» on the products list: a record sheet (`docs/detail-pages.md` §1.1) that slides in
 * beside the table (560px), or up from the bottom on a phone, instead of a full-width form inside
 * the row. It edits the frequent 80% (name, status, identifiers, price and sale, stock,
 * organisation) with the product page's own fields, in four sections; everything else is behind
 * «ویرایش کامل».
 *
 * One save for everything, as on a record page: «ذخیره» stays disabled (outline) until something
 * changed, the footer counts the changes, ⌘S / Ctrl+S or ⌘ / Ctrl+Enter save, and Esc or the scrim
 * asks before dropping changes (the explicit «انصراف» drops them without asking). Focus starts on
 * the name and goes back to the product's row on close. The list row updates optimistically while
 * the request runs; a failure keeps the sheet open with the API's reason on the field or in a toast.
 *
 * Content of the `?sheets=products.quick-edit~<id>` layer: the row comes from the cached list when the
 * list is on screen, else from `GET products?ids=<id>`, so a link (or a review sheet's product) opens it
 * too.
 */
export function QuickEditSheet(): ReactNode {
    const params = quickEditSheet.useParams();
    const query = useProductRow(params?.id ?? null);
    if (query.data === null || (query.isError && query.data === undefined)) return <SheetNotFound />;
    if (query.data === undefined) return <SheetLoading />;
    return <QuickEditForm product={query.data} />;
}

function QuickEditForm({ product }: { product: AdminProduct }) {
    const t = useTranslations("Products.list.quickEdit");
    const typeT = useTranslations("Products.list.type");
    const statusT = useTranslations("ProductStatus");
    const recordT = useTranslations("RecordPage");
    const locale = useLocale() as Locale;
    const closeSheet = useCloseSheet();
    const mutation = useQuickEditProduct();
    const scope = quickEditScope(product.type);

    const { editingLocale } = useEditingLocale();
    const defaults = useMemo(() => quickEditDefaults(product, editingLocale), [product, editingLocale]);
    const form = useForm<QuickEditValues>({ defaultValues: defaults, resolver: zodResolver(quickEditSchema) });

    const record = useRecordForm({
        form,
        fieldOrder: QUICK_EDIT_FIELD_ORDER,
        onSubmit: async (values, { applyServerErrors, leave }) => {
            try {
                await mutation.mutateAsync({
                    id: product.id,
                    payload: quickEditPayload(product, editingLocale, defaults, values),
                });
            } catch (error) {
                const failure = parseSaveFailure(error);
                applyServerErrors(failure.fieldErrors);
                const description =
                    failure.message ??
                    (failure.status === undefined ? t("network") : Object.values(failure.fieldErrors)[0]) ??
                    undefined;
                toast.add({ title: t("saveFailed"), description, timeout: 6000, data: { tone: "error" } });
                return;
            }
            toast.add({ title: t("saved", { name: values.name.trim() }), timeout: 2500, data: { tone: "success" } });
            await leave(() => closeSheet({ discard: true }));
        },
    });
    const { guard } = record;
    /** The layer's close (Esc, the scrim, the ×, Back) asks through this guard while there are changes. */
    useSheetRecordGuard(guard);

    const requestClose = () => {
        if (record.isSaving) return;
        closeSheet();
    };
    /** «انصراف» discards without asking. */
    const discardAndClose = () => closeSheet({ discard: true });

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const enter = (event.metaKey || event.ctrlKey) && event.key === "Enter";
        if (!enter && !isSaveShortcut(event.nativeEvent)) return;
        /** Never the browser's save dialog, even when there is nothing to save yet. */
        event.preventDefault();
        if (!record.canSave) return;
        const node = document.getElementById(record.formId);
        if (node instanceof HTMLFormElement) node.requestSubmit();
    };

    const scrollMemory = useSheetScrollMemory<HTMLDivElement>();
    /**
     * Focus starts on the name. The shell asks for it on open, but a cold open mounts this form only
     * once its chunk and row arrive, so the form takes focus itself when it lands.
     */
    useEffect(() => {
        const name = document.getElementById("qe-name");
        if (name !== null && !(document.activeElement instanceof HTMLInputElement)) name.focus();
    }, []);
    const liveStatus = useWatch({ control: form.control, name: "status" });
    const name = product.name[locale] || `#${product.id}`;
    const meta = [product.sku.length > 0 ? product.sku : null, typeT(product.type)].filter((part) => part !== null);

    return (
        <div role="group" aria-label={t("title")} className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
            <header className="flex shrink-0 items-center gap-3 border-border border-b px-4 py-3">
                <SheetBackButton />
                <ProductThumb src={product.imageUrl} className="size-9" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <SheetTitle className="truncate" dir="auto">
                        {name}
                    </SheetTitle>
                    <SheetDescription className="truncate">
                        {t("title")}
                        {meta.map((part) => (
                            <span key={part}>
                                <span aria-hidden="true"> · </span>
                                <bdi>{part}</bdi>
                            </span>
                        ))}
                    </SheetDescription>
                </div>
                <StatusBadge tone={productStatusTone[liveStatus]}>{statusT(liveStatus)}</StatusBadge>
                <IconButton type="button" variant="ghost" size="sm" aria-label={t("close")} onClick={requestClose}>
                    <X className="size-4" aria-hidden="true" />
                </IconButton>
            </header>

            <FormProvider {...form}>
                <form {...record.formProps} className="flex min-h-0 flex-1 flex-col" aria-label={t("title")}>
                    <div ref={scrollMemory} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
                        <Section title={t("sections.basics")}>
                            <BasicsFields />
                        </Section>
                        {scope.ownPrice ? (
                            <Section title={t("sections.price")}>
                                <PriceSection />
                            </Section>
                        ) : (
                            <Section title={t("sections.priceAndStock")}>
                                <ManagedElsewhere product={product} />
                            </Section>
                        )}
                        {scope.ownStock && (
                            <Section title={t("sections.stock")}>
                                <StockSection />
                            </Section>
                        )}
                        <Section title={t("sections.organisation")}>
                            <OrganisationFields linkToSheet={false} />
                            <FeaturedRow />
                        </Section>
                    </div>

                    <footer className="flex shrink-0 flex-wrap items-center gap-2 border-border border-t px-4 py-3">
                        <Link
                            href={routes.products.detail.generate({ id: product.id }) as never}
                            prefetch={false}
                            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ms-2 text-muted-foreground")}
                        >
                            <ExternalLink className="size-4" aria-hidden="true" />
                            {t("openFullEdit")}
                        </Link>
                        <span aria-live="polite" className="ms-auto text-meta text-muted-foreground tabular-nums">
                            {record.dirty ? (
                                recordT("unsaved", { count: Math.max(1, record.dirtyCount) })
                            ) : (
                                <span className="hidden items-center gap-3 text-faint md:inline-flex">
                                    <span className="inline-flex items-center gap-1.5">
                                        {t("shortcutSave")}
                                        <Kbd keys="Mod+S" size="sm" />
                                    </span>
                                    <span className="inline-flex items-center gap-1.5">
                                        {t("shortcutClose")}
                                        <Kbd keys="Esc" size="sm" />
                                    </span>
                                </span>
                            )}
                        </span>
                        <Button type="button" variant="ghost" onClick={discardAndClose} disabled={record.isSaving}>
                            {t("cancel")}
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={!record.canSave}
                            isLoading={record.isSaving}
                            aria-keyshortcuts="Meta+S Control+S Meta+Enter Control+Enter"
                            title={record.dirty ? undefined : t("nothingToSave")}
                        >
                            {t("save")}
                        </Button>
                    </footer>
                </form>
            </FormProvider>
            <ConfirmLeaveDialog open={guard.dialogOpen} onAnswer={guard.answer} />
        </div>
    );
}

/** One titled block of the sheet; hairlines between blocks, no cards inside the sheet. */
function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-4 border-border-subtle border-t px-4 py-4 first:border-t-0">
            <h3 className="font-semibold text-foreground text-ui">{title}</h3>
            {children}
        </section>
    );
}

/** Name, publishing status and where it shows, SKU / GTIN, and the slug. */
function BasicsFields() {
    const t = useTranslations("Products.list.quickEdit");
    const statusT = useTranslations("ProductStatus");
    const cardT = useTranslations("Products.record.statusCard");
    const errorText = useErrorText();
    const { control, register } = useQuickEditForm();
    const { errors } = useFormState({ control, name: ["name", "slug"] });
    const nameError = errorText(errors.name?.message);
    const slugError = errorText(errors.slug?.message);
    return (
        <>
            <Field label={t("name")} htmlFor="qe-name" required error={nameError} name="name">
                <Input
                    id="qe-name"
                    dir="auto"
                    autoComplete="off"
                    aria-invalid={nameError !== undefined}
                    aria-describedby={fieldDescribedBy("qe-name", { error: nameError })}
                    {...register("name")}
                />
            </Field>
            <FieldGrid>
                <Controller
                    control={control}
                    name="status"
                    render={({ field }) => (
                        <Field label={cardT("status")} htmlFor="qe-status">
                            <EnumSelect
                                id="qe-status"
                                value={field.value}
                                options={STATUSES}
                                label={(value) => statusT(value)}
                                onChange={field.onChange}
                            />
                        </Field>
                    )}
                />
                <Controller
                    control={control}
                    name="catalogVisibility"
                    render={({ field }) => (
                        <Field label={cardT("visibility")} htmlFor="qe-visibility">
                            <EnumSelect
                                id="qe-visibility"
                                value={field.value}
                                options={VISIBILITIES}
                                label={(value) => cardT(`visibilityOptions.${value}`)}
                                onChange={field.onChange}
                            />
                        </Field>
                    )}
                />
            </FieldGrid>
            <IdentifierFields idPrefix="qe-" />
            <Field label={t("slug")} htmlFor="qe-slug" required error={slugError} name="slug">
                <Input
                    id="qe-slug"
                    dir="auto"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={slugError !== undefined}
                    aria-describedby={fieldDescribedBy("qe-slug", { error: slugError })}
                    {...register("slug")}
                />
            </Field>
        </>
    );
}

/** The product page's price block: price, sale price, and the sale window as a sentence + popover under it. */
function PriceSection() {
    const errorText = useErrorText();
    const { control, setValue } = useQuickEditForm();
    const [regularPriceMinor, salePriceMinor, saleStartsAt, saleEndsAt] = useWatch({
        control,
        name: ["regularPriceMinor", "salePriceMinor", "saleStartsAt", "saleEndsAt"],
    });
    const { errors } = useFormState({ control, name: ["regularPriceMinor", "salePriceMinor"] });
    const current: PriceValue = { regularPriceMinor, salePriceMinor, saleStartsAt, saleEndsAt };
    return (
        <PriceFields
            idPrefix="product"
            value={current}
            errors={{
                regularPriceMinor: errorText(errors.regularPriceMinor?.message),
                salePriceMinor: errorText(errors.salePriceMinor?.message),
            }}
            onChange={(next) => {
                for (const key of ["regularPriceMinor", "salePriceMinor", "saleStartsAt", "saleEndsAt"] as const) {
                    if (next[key] !== current[key]) setValue(key, next[key], { shouldDirty: true });
                }
            }}
        />
    );
}

/** Tracking, then quantity / threshold / backorders while tracked, or the hand-picked status while not. */
function StockSection() {
    const { control } = useQuickEditForm();
    const settings = useSettingsGroup("products");
    const configured = Number((settings.data?.values as Record<string, unknown> | undefined)?.low_stock_threshold_default);
    const defaultThreshold = Number.isFinite(configured) && configured >= 0 ? configured : FALLBACK_LOW_STOCK_THRESHOLD;
    return (
        <Controller
            control={control}
            name="stock"
            render={({ field }) => (
                <StockFields
                    idPrefix="qe-stock"
                    value={field.value}
                    onChange={field.onChange}
                    defaultThreshold={defaultThreshold}
                />
            )}
        />
    );
}

/** «محصول ویژه» as a setting row: the switch at the inline start, beside its label. */
function FeaturedRow() {
    const cardT = useTranslations("Products.record.statusCard");
    const { control } = useQuickEditForm();
    return (
        <Controller
            control={control}
            name="featured"
            render={({ field }) => (
                <SettingRow
                    htmlFor="qe-featured"
                    label={cardT("featured")}
                    hint={cardT("featuredHint")}
                    control={
                        <Switch
                            id="qe-featured"
                            aria-describedby="qe-featured-hint"
                            checked={field.value}
                            onCheckedChange={field.onChange}
                        />
                    }
                />
            )}
        />
    );
}

/**
 * A variable product prices and stocks each version, a grouped one takes both from its products:
 * quick edit shows where they live instead of a fake product-level price or quantity.
 */
function ManagedElsewhere({ product }: { product: AdminProduct }) {
    const t = useTranslations("Products.list.quickEdit");
    const locale = useLocale() as Locale;
    const variable = product.type === "variable";
    const price = product.salePrice ?? product.regularPrice;
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-inset px-3 py-2.5">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {variable && price > 0 && (
                    <p className="font-medium text-foreground text-ui tabular-nums">
                        {t("fromPrice", { price: formatMoney(price, locale) })}
                    </p>
                )}
                <p className="text-meta text-muted-foreground">{variable ? t("versionsNote") : t("groupedNote")}</p>
            </div>
            <Link
                href={routes.products.detail.generate({ id: product.id }) as never}
                prefetch={false}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}
            >
                {variable ? t("manageVersions") : t("openGroup")}
            </Link>
        </div>
    );
}

/** The sheet's form from context, typed. */
function useQuickEditForm() {
    return useFormContext<QuickEditValues>();
}
