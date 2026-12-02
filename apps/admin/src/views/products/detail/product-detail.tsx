"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Locale } from "@raayti/shared/i18n";
import { Boxes, ExternalLink, Eye, Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Controller, FormProvider, useForm, useFormContext, useFormState, useWatch } from "react-hook-form";

import { ConflictDialog } from "#/components/record/conflict-dialog";
import { DetailPageShell } from "#/components/sections/detail-page-shell";
import type { SectionSpec } from "#/components/sections/draggable-section-grid";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { HelperTooltip } from "#/components/ui/helper-tooltip";
import { Input } from "#/components/ui/input";
import { JalaliDateRangeInput } from "#/components/ui/jalali-date-range-input";
import { LazyRichTextEditor } from "#/components/ui/lazy-rich-text-editor";
import { MoneyInput } from "#/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import { type AdminProductDetailView, toAdminProductDetail } from "#/lib/adapters/product-detail";
import { formatDate, formatWithPattern, getActiveDateTimeConfig } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useCreateProduct, useUpdateProduct } from "#/lib/products/mutations";
import { useProduct, useSlugAvailability } from "#/lib/products/queries";

import { Field, ToggleRow } from "./form-primitives";
import { NavigationGuard } from "./navigation-guard";
import {
    emptyProductDetailValues,
    formValuesToPayload,
    type ProductDetailFormValues,
    productDetailSchema,
    productToFormValues,
} from "./schema";
import { BrandsBody } from "./sections/brands-card";
import { CategoriesBody } from "./sections/categories-card";
import { ChoicesBody } from "./sections/choices-card";
import { FeaturedImageBody } from "./sections/featured-image-card";
import { GalleryBody } from "./sections/gallery-card";
import { MediaUrlMapProvider } from "./sections/media-url-map";
import { SellingModeBody } from "./sections/selling-mode-card";
import { SpecsBody } from "./sections/specs-card";
import { StockAlertsBody } from "./sections/stock-alerts-card";
import { TagsBody } from "./sections/tags-card";
import { VersionsBody } from "./sections/versions-card";

export interface ProductDetailProps {
    /** SDK-shape payload from the server component. Adapted client-side. */
    initialSdkPayload?: unknown;
    /** Already-adapted detail view, supplied by the client loader so the SDK shape never re-adapts. */
    initialProduct?: AdminProductDetailView;
    isNew?: boolean;
    taxClassOptions: { id: number; slug: string; name: string }[];
    shippingClassOptions: { id: number; slug: string; name: string }[];
}

/**
 * The catalog stores one translation, always Persian (see `productToFormValues`). The text fields
 * follow that content, not the UI: under the Persian UI they inherit RTL; under any other UI they
 * take `dir="auto"` so Persian text still flows RTL while an empty field follows the page.
 */
const CONTENT_LOCALE = "fa" satisfies Locale;

function contentDir(locale: Locale): "auto" | undefined {
    return locale === CONTENT_LOCALE ? undefined : "auto";
}

const statusTone: Record<"draft" | "publish" | "pending" | "private", StatusTone> = {
    publish: "success",
    draft: "neutral",
    pending: "warning",
    private: "info",
};

/**
 * Client wrapper around the product detail form. Mounts the same `DetailPageShell` that
 * `orders/detail` uses: shared `PageHeader`, draggable + collapsible sections in the main
 * column, a 320px sidebar. Each card body is a leaf component below; the shell handles the
 * grip handles, chevrons, per-user layout persistence, and the two-column responsive grid.
 *
 * Save / status / dirty state live in `headerActions` per the
 * [`DETAIL_PAGE.md`](../../components/sections/DETAIL_PAGE.md) convention.
 *
 * Optimistic concurrency: the `If-Match` header carries the loaded product's `updated_at`;
 * a 409 surfaces the `ConflictDialog`.
 */
export function ProductDetail({
    initialSdkPayload,
    initialProduct,
    isNew = false,
    taxClassOptions,
    shippingClassOptions,
}: ProductDetailProps) {
    const t = useTranslations("Products.detail");
    const tDnd = useTranslations("Products.detail.dnd");
    const router = useRouter();
    const locale = useLocale() as Locale;

    const initial: AdminProductDetailView | undefined =
        initialProduct ?? (initialSdkPayload ? toAdminProductDetail(initialSdkPayload as never) : undefined);

    const product = useProduct(initial?.id ?? null, initial ? { initialData: initial } : undefined);

    const form = useForm<ProductDetailFormValues>({
        resolver: zodResolver(productDetailSchema),
        defaultValues: isNew ? emptyProductDetailValues() : initial ? productToFormValues(initial) : emptyProductDetailValues(),
        mode: "onSubmit",
    });

    useEffect(() => {
        if (product.data && !isNew) {
            form.reset(productToFormValues(product.data));
        }
    }, [product.data, isNew, form]);

    const update = useUpdateProduct(initial?.id ?? 0);
    const create = useCreateProduct();
    const [conflictUpdatedAt, setConflictUpdatedAt] = useState<string | null>(null);
    const [conflictOpen, setConflictOpen] = useState(false);

    const onSubmit = form.handleSubmit(async (values) => {
        const payload = formValuesToPayload(values);
        if (isNew) {
            try {
                const result = await create.mutateAsync({ body: payload });
                toast.add({ title: t("toasts.created"), data: { tone: "success" } });
                router.push(`/products/${result.data.id}`);
            } catch (error) {
                toast.add({ title: t("toasts.error"), description: String(error), data: { tone: "error" } });
            }
            return;
        }
        try {
            await update.mutateAsync({ body: payload, ifMatch: initial?.updatedAt });
            toast.add({ title: t("toasts.saved"), data: { tone: "success" } });
            form.reset(values);
        } catch (error) {
            const proxyError = error as { status?: number; body?: { data?: { updated_at?: string } } };
            if (proxyError.status === 409) {
                setConflictUpdatedAt(proxyError.body?.data?.updated_at ?? null);
                setConflictOpen(true);
                return;
            }
            toast.add({ title: t("toasts.error"), description: String(error), data: { tone: "error" } });
        }
    });

    /**
     * `handleSubmit` hands back a fresh function every render; the ref keeps the Ctrl/Cmd+S
     * listener and the save button pointed at the latest one without re-binding either.
     */
    const onSubmitRef = useRef(onSubmit);
    useLayoutEffect(() => {
        onSubmitRef.current = onSubmit;
    });
    const submit = useCallback(() => void onSubmitRef.current(), []);

    useEffect(() => {
        const handler = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && (event.key ?? "").toLowerCase() === "s") {
                event.preventDefault();
                submit();
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [submit]);

    /**
     * Only the two fields that decide which sections exist are subscribed here. Every other
     * watched value (title, slug hint, prices, pickers) is read through `useWatch` /
     * `useFormState` inside the leaf that renders it — a render-time `watch()` or a
     * `formState.*` read at this level re-renders the whole editor (and, through
     * `FormProvider`, every `useFormContext` consumer) on each keystroke.
     */
    const type = useWatch({ control: form.control, name: "type" });
    const isDigital = useWatch({ control: form.control, name: "isDigital" });
    const isMutating = update.isPending || create.isPending;

    const labels = { grabHandle: tDnd("grabHandle"), collapse: tDnd("collapse"), expand: tDnd("expand") };

    /**
     * Three composite cards collapse what used to be ten flat sections. Each outer card is one
     * concern; the inner blocks (separated by `<InnerSection>` headers) are the pieces of that
     * concern. The operator scans the page as three groups instead of ten cards:
     *
     *   1. howItSells   selling-mode picker + (simple|variable) specs + (variable) choices + versions
     *   2. productInfo  general identity + long-form description
     *   3. commerce     pricing + (simple) inventory + (physical) shipping
     *   4. advanced     opt-in switches — kept separate because it's collapsed by default
     */
    const requestVariable = useCallback(() => form.setValue("type", "variable", { shouldDirty: true }), [form]);

    const mainSections: SectionSpec[] = useMemo(() => {
        const sections: SectionSpec[] = [
            {
                id: "productInfo",
                title: t("sections.productInfo"),
                badge:
                    locale === CONTENT_LOCALE ? undefined : (
                        <Badge variant="secondary">
                            {t.rich("contentLocale", { lang: (chunks) => <bdi lang={CONTENT_LOCALE}>{chunks}</bdi> })}
                        </Badge>
                    ),
                body: (
                    <div className="flex flex-col gap-6">
                        <GeneralBody locale={locale} productId={initial?.id} showIdentifiers={type !== "simple"} />
                        <InnerSection title={t("sections.description")}>
                            <DescriptionBody locale={locale} />
                        </InnerSection>
                    </div>
                ),
            },
            {
                id: "howItSells",
                title: t("sections.howItSells"),
                body: (
                    <div className="flex flex-col gap-6">
                        <SellingModeBody productId={initial?.id ?? null} locale={locale} />
                        {type !== "external" && type !== "grouped" ? (
                            <InnerSection title={t("sections.specs")}>
                                <SpecsBody onRequestVariableType={requestVariable} />
                            </InnerSection>
                        ) : null}
                        {type === "variable" ? (
                            <>
                                <InnerSection title={t("sections.choices")}>
                                    <ChoicesBody productType={type} onRequestVariableType={requestVariable} />
                                </InnerSection>
                                <InnerSection title={t("sections.versions")}>
                                    <VersionsBody productId={initial?.id ?? null} productType={type} />
                                </InnerSection>
                            </>
                        ) : null}
                    </div>
                ),
            },
        ];
        if (type !== "grouped") {
            sections.push({
                id: "commerce",
                title: t("sections.commerce"),
                body: (
                    <div className="flex flex-col gap-6">
                        <PricingBody externalUrlVariant={type === "external"} />
                        {type === "simple" ? (
                            <InnerSection title={t("sections.inventory")}>
                                <InventoryBody />
                            </InnerSection>
                        ) : null}
                        {(type === "simple" || type === "variable") && !isDigital ? (
                            <InnerSection title={t("sections.shipping")}>
                                <ShippingBody />
                            </InnerSection>
                        ) : null}
                    </div>
                ),
            });
        }
        sections.push({ id: "advanced", title: t("sections.advanced"), body: <AdvancedBody />, defaultCollapsed: true });
        return sections;
    }, [type, isDigital, t, locale, initial?.id, requestVariable]);

    /** Stock editing + waiting-shopper counts exist only once the product is saved. */
    const savedProductId = isNew ? undefined : initial?.id;
    const sidebarSections: SectionSpec[] = useMemo(() => {
        const sections: SectionSpec[] = [
            { id: "publish", title: t("sections.publish"), body: <PublishBody /> },
            ...(savedProductId === undefined
                ? []
                : [
                      {
                          id: "stockAlerts",
                          title: t("sections.stockAlerts"),
                          body: <StockAlertsBody productId={savedProductId} />,
                      },
                  ]),
            { id: "featuredImage", title: t("sections.image"), body: <FeaturedImageBody /> },
            { id: "gallery", title: t("sections.gallery"), body: <GalleryBody /> },
            { id: "categories", title: t("sections.categories"), body: <CategoriesBody /> },
            { id: "tags", title: t("sections.tags"), body: <TagsBody /> },
            { id: "brand", title: t("sections.brand"), body: <BrandsBody /> },
            { id: "tax", title: t("sections.tax"), body: <TaxBody options={taxClassOptions} />, defaultCollapsed: true },
        ];
        if (!isDigital) {
            sections.push({
                id: "shippingClass",
                title: t("sections.shippingClass"),
                body: <ShippingClassBody options={shippingClassOptions} />,
                defaultCollapsed: true,
            });
        }
        return sections;
    }, [t, isDigital, taxClassOptions, shippingClassOptions, savedProductId]);

    const initialMediaSeeds = useMemo(
        () => (initial?.images ?? []).map((img) => ({ id: img.mediaId, url: img.url, variants: img.variants })),
        [initial?.images],
    );

    return (
        <FormProvider {...form}>
            <DirtyNavigationGuard />
            <MediaUrlMapProvider initial={initialMediaSeeds}>
                <form onSubmit={onSubmit}>
                    <DetailPageShell
                        title={<ProductName />}
                        badges={<ProductBadges />}
                        back={{ href: "/products", label: t("backToList") }}
                        subtitle={
                            <ProductSubtitle
                                edited={
                                    initial?.updatedAt
                                        ? t.rich("lastEditedAt", {
                                              date: formatDate(initial.updatedAt, locale),
                                              time: formatWithPattern(
                                                  initial.updatedAt,
                                                  getActiveDateTimeConfig().timeFormat,
                                                  locale,
                                              ),
                                              stamp: (chunks) => <bdi>{chunks}</bdi>,
                                          })
                                        : null
                                }
                            />
                        }
                        primaryAction={<SaveButton isNew={isNew} isMutating={isMutating} onSave={submit} />}
                        mainSections={mainSections}
                        sidebarSections={sidebarSections}
                        storageKeyPrefix="products.detail.sections"
                        labels={labels}
                    />
                </form>

                <ConflictDialog
                    open={conflictOpen}
                    serverUpdatedAt={conflictUpdatedAt}
                    onReload={() => {
                        setConflictOpen(false);
                        void product.refetch();
                    }}
                    onOverwrite={async () => {
                        setConflictOpen(false);
                        try {
                            await update.mutateAsync({ body: formValuesToPayload(form.getValues()) });
                            toast.add({ title: t("toasts.saved"), data: { tone: "success" } });
                            form.reset(form.getValues());
                        } catch (error) {
                            toast.add({ title: t("toasts.error"), description: String(error), data: { tone: "error" } });
                        }
                    }}
                    onClose={() => setConflictOpen(false)}
                />
            </MediaUrlMapProvider>
        </FormProvider>
    );
}

function useFormFromCtx() {
    return useFormContext<ProductDetailFormValues>();
}

/** Header title: the product name only (spec §4.5 — badges and the SKU sit beside and under it). */
function ProductName() {
    const t = useTranslations("Products.detail");
    const { control } = useFormFromCtx();
    const name = useWatch({ control, name: "name" });
    return (
        <span className="block min-w-0 max-w-full truncate" title={name || undefined} dir="auto">
            {name || t("untitled")}
        </span>
    );
}

/** At most two title badges: the status pill, plus a neutral type label when the product is not simple. */
function ProductBadges() {
    const tStatus = useTranslations("ProductStatus");
    const tType = useTranslations("Products.detail.types");
    const { control } = useFormFromCtx();
    const [type, status] = useWatch({ control, name: ["type", "status"] });
    return (
        <>
            <StatusBadge tone={statusTone[status]}>{tStatus(status)}</StatusBadge>
            {type !== "simple" && <Badge>{tType(type)}</Badge>}
        </>
    );
}

/** Subtitle: the SKU (Latin, isolated LTR) and the last-edited stamp, separated by a middot. */
function ProductSubtitle({ edited }: { edited: ReactNode }) {
    const { control } = useFormFromCtx();
    const sku = useWatch({ control, name: "sku" });
    const hasSku = sku !== null && sku.length > 0;
    if (!hasSku && edited === null) return null;
    return (
        <span className="flex flex-wrap items-center gap-x-1.5">
            {hasSku && (
                <bdi dir="ltr" className="font-mono text-meta">
                    {sku}
                </bdi>
            )}
            {hasSku && edited !== null && <span aria-hidden="true">·</span>}
            {edited}
        </span>
    );
}

/** Save button. Reads `isDirty` / `isSubmitting` through `useFormState` so only it re-renders when they flip. */
function SaveButton({ isNew, isMutating, onSave }: { isNew: boolean; isMutating: boolean; onSave: () => void }) {
    const t = useTranslations("Products.detail");
    const { control } = useFormFromCtx();
    const { isDirty, isSubmitting: isFormSubmitting } = useFormState({ control });
    const isSubmitting = isFormSubmitting || isMutating;

    return (
        <Button
            variant="primary"
            size="sm"
            type="button"
            onClick={onSave}
            disabled={(!isDirty && !isNew) || isSubmitting}
            className="min-w-20"
        >
            {isSubmitting && <Spinner size="sm" />}
            {isNew ? t("actions.create") : t("actions.save")}
        </Button>
    );
}

function DirtyNavigationGuard() {
    const { control } = useFormFromCtx();
    const { isDirty } = useFormState({ control });
    return <NavigationGuard when={isDirty} />;
}

/**
 * Visual divider used inside composite section cards. Renders a subtitle-style heading with a
 * faint top rule so the inner blocks read as siblings sharing one parent concern instead of
 * collapsing into one mushy column. The composite card's own title already carries the heading
 * for the first block, so callers wrap every block AFTER the first.
 */
function InnerSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-3 border-border border-t pt-5">
            <h3 className="font-medium text-foreground text-ui">{title}</h3>
            {children}
        </section>
    );
}

/**
 * Identity fields. SKU + GTIN render here only when the product has no Inventory block (every type
 * but `simple`); a simple product edits them under Inventory so the form never shows two copies.
 * Errors come from a scoped `useFormState` and the slug lives in its own subscriber, so typing in
 * other fields never re-renders this body.
 */
function GeneralBody({
    locale,
    productId,
    showIdentifiers,
}: {
    locale: Locale;
    productId: number | undefined;
    showIdentifiers: boolean;
}) {
    const tField = useTranslations("Products.detail.fields");
    const tTip = useTranslations("Products.detail.tooltips");
    const { control, register } = useFormFromCtx();
    const { errors } = useFormState({ control, name: ["name", "slug"] });

    return (
        <div className="grid grid-cols-12 gap-3">
            <Field
                id="name"
                label={tField("name")}
                span="col-span-12"
                error={errors.name?.message}
                helper={<HelperTooltip>{tTip("name")}</HelperTooltip>}
            >
                <Input id="name" dir={contentDir(locale)} {...register("name")} />
            </Field>

            <SlugField
                locale={locale}
                productId={productId}
                span={showIdentifiers ? "col-span-12 md:col-span-6" : "col-span-12"}
                error={errors.slug?.message}
            />

            {showIdentifiers ? (
                <>
                    <Field
                        id="sku"
                        label={tField("sku")}
                        span="col-span-12 md:col-span-3"
                        helper={<HelperTooltip>{tTip("sku")}</HelperTooltip>}
                    >
                        <Input
                            id="sku"
                            dir="ltr"
                            className="font-mono"
                            {...register("sku", { setValueAs: (v) => (v === "" ? null : v) })}
                        />
                    </Field>

                    <Field
                        id="gtin"
                        label={tField("gtin")}
                        span="col-span-12 md:col-span-3"
                        helper={<HelperTooltip>{tTip("gtin")}</HelperTooltip>}
                    >
                        <Input
                            id="gtin"
                            dir="ltr"
                            className="font-mono"
                            {...register("gtin", { setValueAs: (v) => (v === "" ? null : v) })}
                        />
                    </Field>
                </>
            ) : null}

            <Field
                id="shortDescription"
                label={tField("shortDescription")}
                span="col-span-12"
                helper={<HelperTooltip>{tTip("shortDescription")}</HelperTooltip>}
            >
                <Textarea id="shortDescription" rows={2} dir={contentDir(locale)} {...register("shortDescription")} />
            </Field>

            <Field
                id="keyFeaturesText"
                label={tField("keyFeatures")}
                span="col-span-12"
                helper={<HelperTooltip>{tTip("keyFeatures")}</HelperTooltip>}
            >
                <Textarea id="keyFeaturesText" rows={4} dir={contentDir(locale)} {...register("keyFeaturesText")} />
            </Field>

            <Field
                id="warranty"
                label={tField("warranty")}
                span="col-span-12"
                helper={<HelperTooltip>{tTip("warranty")}</HelperTooltip>}
            >
                <Input
                    id="warranty"
                    dir={contentDir(locale)}
                    {...register("warranty", { setValueAs: (v) => (v === "" ? null : v) })}
                />
            </Field>

            <Controller
                control={control}
                name="isDigital"
                render={({ field }) => (
                    <ToggleRow
                        id="isDigital"
                        span="col-span-12 md:col-span-6"
                        title={tField("isDigital")}
                        icon={<ExternalLink className="size-4" aria-hidden="true" />}
                        checked={field.value}
                        onChange={field.onChange}
                    />
                )}
            />
        </div>
    );
}

/**
 * Slug input plus its availability hint. Owns the `slug` subscription and the availability
 * query so a keystroke here (or the query resolving) re-renders this field only.
 */
function SlugField({
    locale,
    productId,
    span,
    error,
}: {
    locale: Locale;
    productId: number | undefined;
    span: string;
    error: string | undefined;
}) {
    const t = useTranslations("Products.detail");
    const tField = useTranslations("Products.detail.fields");
    const tTip = useTranslations("Products.detail.tooltips");
    const { control, register } = useFormFromCtx();
    const slug = useWatch({ control, name: "slug" });
    const { defaultValues } = useFormState({ control, name: "slug" });
    /** The saved slug is the product's own: never check it, and exclude this row from the check. */
    const savedSlug = defaultValues?.slug ?? "";
    const isSavedSlug = productId !== undefined && (slug ?? "").trim() === savedSlug.trim();
    const slugCheck = useSlugAvailability({ slug: isSavedSlug ? null : slug, locale, excludeId: productId });

    return (
        <Field
            id="slug"
            label={tField("slug")}
            span={span}
            error={error}
            helper={<HelperTooltip>{tTip("slug")}</HelperTooltip>}
            hint={!isSavedSlug && slugCheck.data === false ? t("slugTaken") : undefined}
        >
            <Input id="slug" dir="ltr" {...register("slug")} />
        </Field>
    );
}

function DescriptionBody({ locale }: { locale: Locale }) {
    const tField = useTranslations("Products.detail.fields");
    const { control } = useFormFromCtx();

    return (
        <Controller
            control={control}
            name="description"
            render={({ field }) => (
                <Field id="description" label={tField("description")}>
                    <LazyRichTextEditor value={field.value ?? ""} onChange={field.onChange} dir={contentDir(locale) ?? "rtl"} />
                </Field>
            )}
        />
    );
}

function PricingBody({ externalUrlVariant }: { externalUrlVariant: boolean }) {
    const tField = useTranslations("Products.detail.fields");
    const tTip = useTranslations("Products.detail.tooltips");
    const tTax = useTranslations("Products.detail.taxStatus");
    const { control, register } = useFormFromCtx();

    return (
        <div className="grid grid-cols-12 gap-3">
            <Controller
                control={control}
                name="regularPriceMinor"
                render={({ field }) => (
                    <Field
                        id="regularPrice"
                        label={tField("regularPrice")}
                        span="col-span-12 md:col-span-6"
                        helper={<HelperTooltip>{tTip("regularPrice")}</HelperTooltip>}
                    >
                        <MoneyInput
                            id="regularPrice"
                            valueMinor={field.value}
                            onChangeMinor={field.onChange}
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
                        id="salePrice"
                        label={tField("salePrice")}
                        span="col-span-12 md:col-span-6"
                        helper={<HelperTooltip>{tTip("salePrice")}</HelperTooltip>}
                    >
                        <MoneyInput
                            id="salePrice"
                            valueMinor={field.value}
                            onChangeMinor={field.onChange}
                            nullable
                            min={0}
                            step={1000}
                        />
                    </Field>
                )}
            />

            {externalUrlVariant ? (
                <Field
                    id="externalUrl"
                    label={tField("externalUrl")}
                    span="col-span-12"
                    helper={<HelperTooltip>{tTip("externalUrl")}</HelperTooltip>}
                >
                    <Input
                        id="externalUrl"
                        dir="ltr"
                        placeholder="https://"
                        {...register("externalUrl", { setValueAs: (v) => (v === "" ? null : v) })}
                    />
                </Field>
            ) : (
                <>
                    <Controller
                        control={control}
                        name="saleStartsAt"
                        render={({ field: starts }) => (
                            <Controller
                                control={control}
                                name="saleEndsAt"
                                render={({ field: ends }) => (
                                    <Field
                                        id="saleWindow"
                                        label={tField("saleWindow")}
                                        span="col-span-12 md:col-span-6"
                                        helper={<HelperTooltip>{tTip("saleWindow")}</HelperTooltip>}
                                    >
                                        <JalaliDateRangeInput
                                            value={{ from: starts.value, to: ends.value }}
                                            onChange={(next) => {
                                                starts.onChange(next.from ?? null);
                                                ends.onChange(next.to ?? null);
                                            }}
                                            direction="future"
                                        />
                                    </Field>
                                )}
                            />
                        )}
                    />
                    <Controller
                        control={control}
                        name="taxStatus"
                        render={({ field }) => (
                            <Field id="taxStatus" label={tField("taxStatus")} span="col-span-12 md:col-span-6">
                                <Select value={field.value} onValueChange={field.onChange}>
                                    <SelectTrigger id="taxStatus">
                                        <SelectValue>{(value) => (typeof value === "string" ? tTax(value) : null)}</SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {(["taxable", "shipping", "none"] as const).map((v) => (
                                            <SelectItem key={v} value={v}>
                                                {tTax(v)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>
                        )}
                    />
                </>
            )}
        </div>
    );
}

function InventoryBody() {
    const tField = useTranslations("Products.detail.fields");
    const { control, register } = useFormFromCtx();

    return (
        <div className="grid grid-cols-12 gap-3">
            <Field id="sku-inv" label={tField("sku")} span="col-span-12 md:col-span-6">
                <Input
                    id="sku-inv"
                    dir="ltr"
                    className="font-mono"
                    {...register("sku", { setValueAs: (v) => (v === "" ? null : v) })}
                />
            </Field>
            <Field id="gtin-inv" label={tField("gtin")} span="col-span-12 md:col-span-6">
                <Input
                    id="gtin-inv"
                    dir="ltr"
                    className="font-mono"
                    {...register("gtin", { setValueAs: (v) => (v === "" ? null : v) })}
                />
            </Field>
            <Controller
                control={control}
                name="soldIndividually"
                render={({ field }) => (
                    <ToggleRow
                        id="soldIndividually"
                        span="col-span-12 md:col-span-4"
                        title={tField("soldIndividually")}
                        icon={<Boxes className="size-4" aria-hidden="true" />}
                        checked={field.value}
                        onChange={field.onChange}
                    />
                )}
            />
        </div>
    );
}

function ShippingBody() {
    const tField = useTranslations("Products.detail.fields");
    const { register } = useFormFromCtx();

    return (
        <div className="grid grid-cols-12 gap-3">
            <Field id="weight" label={tField("weight")} span="col-span-6 md:col-span-3">
                <Input
                    id="weight"
                    type="number"
                    {...register("weightGrams", { setValueAs: (v) => (v === "" ? null : Number(v)) })}
                />
            </Field>
            <Field id="length" label={tField("length")} span="col-span-6 md:col-span-3">
                <Input
                    id="length"
                    type="number"
                    {...register("lengthMm", { setValueAs: (v) => (v === "" ? null : Number(v)) })}
                />
            </Field>
            <Field id="width" label={tField("width")} span="col-span-6 md:col-span-3">
                <Input id="width" type="number" {...register("widthMm", { setValueAs: (v) => (v === "" ? null : Number(v)) })} />
            </Field>
            <Field id="height" label={tField("height")} span="col-span-6 md:col-span-3">
                <Input
                    id="height"
                    type="number"
                    {...register("heightMm", { setValueAs: (v) => (v === "" ? null : Number(v)) })}
                />
            </Field>
        </div>
    );
}

function AdvancedBody() {
    const tField = useTranslations("Products.detail.fields");
    const { control, register } = useFormFromCtx();

    return (
        <div className="grid grid-cols-12 gap-3">
            <Field id="purchaseNote" label={tField("purchaseNote")} span="col-span-12">
                <Textarea id="purchaseNote" rows={2} {...register("purchaseNote")} />
            </Field>
            <Controller
                control={control}
                name="featured"
                render={({ field }) => (
                    <ToggleRow
                        id="featured"
                        span="col-span-6 md:col-span-4"
                        title={tField("featured")}
                        icon={<Sparkles className="size-4" aria-hidden="true" />}
                        checked={field.value}
                        onChange={field.onChange}
                    />
                )}
            />
            <Controller
                control={control}
                name="reviewsAllowed"
                render={({ field }) => (
                    <ToggleRow
                        id="reviewsAllowed"
                        span="col-span-6 md:col-span-4"
                        title={tField("enableReviews")}
                        icon={<Sparkles className="size-4" aria-hidden="true" />}
                        checked={field.value}
                        onChange={field.onChange}
                    />
                )}
            />
            <Controller
                control={control}
                name="posAvailable"
                render={({ field }) => (
                    <ToggleRow
                        id="posAvailable"
                        span="col-span-6 md:col-span-4"
                        title={tField("posAvailable")}
                        icon={<Eye className="size-4" aria-hidden="true" />}
                        checked={field.value}
                        onChange={field.onChange}
                    />
                )}
            />
        </div>
    );
}

function PublishBody() {
    const tField = useTranslations("Products.detail.fields");
    const tStatus = useTranslations("ProductStatus");
    const tVisibility = useTranslations("Products.detail.visibility");
    const { control } = useFormFromCtx();

    return (
        <div className="flex flex-col gap-3">
            <Controller
                control={control}
                name="status"
                render={({ field }) => (
                    <Field id="status" label={tField("status")}>
                        <Select value={field.value} onValueChange={field.onChange}>
                            <SelectTrigger id="status">
                                <SelectValue>{(value) => (typeof value === "string" ? tStatus(value) : null)}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {(["draft", "publish", "pending", "private"] as const).map((v) => (
                                    <SelectItem key={v} value={v}>
                                        {tStatus(v)}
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
                    <Field id="visibility" label={tField("visibility")}>
                        <Select value={field.value} onValueChange={field.onChange}>
                            <SelectTrigger id="visibility">
                                <SelectValue>{(value) => (typeof value === "string" ? tVisibility(value) : null)}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                {(["visible", "catalog", "search", "hidden"] as const).map((v) => (
                                    <SelectItem key={v} value={v}>
                                        {tVisibility(v)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                )}
            />
        </div>
    );
}

function TaxBody({ options }: { options: { id: number; slug: string; name: string }[] }) {
    const t = useTranslations("Products.detail");
    const tField = useTranslations("Products.detail.fields");
    const { control } = useFormFromCtx();
    return (
        <Controller
            control={control}
            name="taxClassId"
            render={({ field }) => (
                <Field id="taxClassId" label={tField("taxClass")}>
                    <Select
                        value={field.value === null ? "_none" : String(field.value)}
                        onValueChange={(v) => field.onChange(v === "_none" ? null : Number(v))}
                    >
                        <SelectTrigger id="taxClassId">
                            <SelectValue>
                                {(value) =>
                                    value === "_none" || value === null || value === undefined
                                        ? t("noneSelected")
                                        : (options.find((opt) => String(opt.id) === String(value))?.name ?? String(value))
                                }
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="_none">{t("noneSelected")}</SelectItem>
                            {options.map((opt) => (
                                <SelectItem key={opt.id} value={String(opt.id)}>
                                    {opt.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
            )}
        />
    );
}

function ShippingClassBody({ options }: { options: { id: number; slug: string; name: string }[] }) {
    const t = useTranslations("Products.detail");
    const tField = useTranslations("Products.detail.fields");
    const { control } = useFormFromCtx();
    return (
        <Controller
            control={control}
            name="shippingClassId"
            render={({ field }) => (
                <Field id="shippingClassId" label={tField("shippingClass")}>
                    <Select
                        value={field.value === null ? "_none" : String(field.value)}
                        onValueChange={(v) => field.onChange(v === "_none" ? null : Number(v))}
                    >
                        <SelectTrigger id="shippingClassId">
                            <SelectValue>
                                {(value) =>
                                    value === "_none" || value === null || value === undefined
                                        ? t("noneSelected")
                                        : (options.find((opt) => String(opt.id) === String(value))?.name ?? String(value))
                                }
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="_none">{t("noneSelected")}</SelectItem>
                            {options.map((opt) => (
                                <SelectItem key={opt.id} value={String(opt.id)}>
                                    {opt.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
            )}
        />
    );
}
