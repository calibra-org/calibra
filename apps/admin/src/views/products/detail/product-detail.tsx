"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { normalizePageSlug } from "@raayti/links";
import { OverlayTarget } from "@raayti/panel-kit/motion";
import { useTabTitle } from "@raayti/panel-kit/tab";
import type { Locale } from "@raayti/shared/i18n";
import { titleParts, titleValue } from "@raayti/shared/tab";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useFormContext, useWatch } from "react-hook-form";

import { useEditingLocale } from "#/components/localized";
import { ConflictDialog } from "#/components/record/conflict-dialog";
import { RecordBanner } from "#/components/record/next-step";
import { RecordCard } from "#/components/record/record-card";
import { RecordSaveButton, useRecordForm, useRecordFormState } from "#/components/record/record-form";
import { type RecordMenuItem, RecordOverflowMenu } from "#/components/record/record-header";
import { RecordPage } from "#/components/record/record-page";
import { RemoveSamplesButton } from "#/components/samples/sample-notice";
import { resetSectionGridStorage } from "#/components/sections/draggable-section-grid";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Button, buttonVariants } from "#/components/ui/button";
import { useCopyToClipboard } from "#/components/ui/data-grid/cells/copy-button";
import { toast } from "#/components/ui/toast";
import { CopyPlus, ExternalLink, Hash, Link2, Trash2 } from "#/icons";
import type { AdminProductDetailView } from "#/lib/adapters/product-detail";
import { formatDate, formatRelativeTime } from "#/lib/format";
import { useRouter } from "#/lib/i18n/navigation";
import { useDuplicateProduct, useRestoreProducts } from "#/lib/products/mutations";
import type { VariationView } from "#/lib/products/queries";
import { apiMutate } from "#/lib/queries/api-client";
import type { AdminInventoryItem, InventoryEdit } from "#/lib/queries/product-stock";
import { routes } from "#/lib/routes";
import { useShopSlug } from "#/lib/shop/shop-context";
import { useShopInfo } from "#/lib/shop/shop-info-context";
import type { AdminProduct } from "#/lib/types";
import { RemoveProductDialog, type RemoveProductTarget } from "#/views/products/list/remove-product-dialog";
import { useReportMenuItem } from "#/views/support/report-problem";

import { MoreSettingsCard, OrganisationCard, StatusCard, TaxCard, WaitlistCard } from "./cards/aside-cards";
import { BasicsCard } from "./cards/basics-card";
import { DownloadsCard, ExternalLinkCard, GroupedCard, PricingCard, RelatedCard, ShippingCard } from "./cards/commerce-cards";
import { IdentifierFields } from "./cards/identifier-fields";
import { ImagesCard } from "./cards/images-card";
import { SeoCard, useProductSlugState } from "./cards/seo-card";
import { SpecsCard } from "./cards/specs-card";
import { NewModeCard, ProductStatsStrip } from "./cards/stats-and-mode";
import { VersionsCard } from "./cards/versions-card";
import { stockAttention, versionsStockSummary } from "./product-facts";
import { type ProductSaveApi, ProductSaveError, parseSaveFailure, runProductSave } from "./product-save";
import { emptyProductDetailValues, type ProductDetailFormValues, productDetailSchema, productToFormValues } from "./schema";
import { MediaUrlMapProvider } from "./sections/media-url-map";

export interface ProductDetailProps {
    /** The saved product, or `null` on `/new`. */
    product: AdminProductDetailView | null;
    variations: readonly VariationView[];
    inventory: readonly AdminInventoryItem[];
    taxClassOptions: { id: number; slug: string; name: string }[];
    shippingClassOptions: { id: number; slug: string; name: string }[];
}

const STATUS_TONE: Record<ProductDetailFormValues["status"], StatusTone> = {
    publish: "success",
    draft: "neutral",
    private: "neutral",
    pending: "warning",
};

/** The form fields in reading order, so a failed submit focuses the first one on screen. */
const FIELD_ORDER = [
    "name",
    "shortDescription",
    "regularPriceMinor",
    "salePriceMinor",
    "versions",
    "slug",
    "externalUrl",
] as const;

/** The per-user card order the old draggable grid kept; deleted once, it has no reader any more. */
const RETIRED_GRID_KEYS = ["products.detail.sections.main", "products.detail.sections.sidebar"];

/** `POST`/`PATCH` through the admin proxy, bound to the save sequencer's interface. */
function useProductSaveApi(locale: string): ProductSaveApi {
    const shop = useShopSlug();
    return useMemo(
        () => ({
            createProduct: async (body) => {
                const result = await apiMutate<{ data: { id: number } }>("POST", "products", { shop, locale, body });
                return Number(result.data.id);
            },
            updateProduct: async (id, body, ifMatch) => {
                await apiMutate("PATCH", `products/${id}`, { shop, locale, body, ifMatch });
            },
            batchVariations: async (id, body) => {
                const result = await apiMutate<{ data: { created?: number[] } }>("POST", `products/${id}/variations/batch`, {
                    shop,
                    locale,
                    body,
                });
                return { created: (result.data.created ?? []).map(Number) };
            },
            updateInventory: async (id, items: InventoryEdit[]) => {
                await apiMutate("PATCH", `products/${id}/inventory`, { shop, locale, body: { items } });
            },
        }),
        [locale, shop],
    );
}

/**
 * The product record page (`docs/detail-pages.md` §2), archetype A, for `/products/[id]` and
 * `/products/new`, simple and variable products alike.
 *
 * One react-hook-form form holds everything the page edits, the product's own stock and every
 * version's price, stock and status included, and the header saves it in one sequence (product,
 * versions, stock; `product-save.ts`). The sticky header carries «N تغییر ذخیره‌نشده» and
 * «انصراف» while dirty, ⌘S saves, and the leave guard asks before any exit.
 *
 * The main column runs in order of use: stats, basics, images, price and stock (or versions), specs,
 * SEO and address, the type's own card, shipping, related products. The aside holds the status lead,
 * organisation, tax, waiting shoppers and the rarely used settings.
 */
export function ProductDetail({ product, variations, inventory, taxClassOptions, shippingClassOptions }: ProductDetailProps) {
    const t = useTranslations("Products.record");
    const tStatus = useTranslations("ProductStatus");
    const tSamples = useTranslations("Samples");
    const tErrors = useTranslations("Products.record.errors");
    const locale = useLocale() as Locale;
    const router = useRouter();
    const queryClient = useQueryClient();
    const copy = useCopyToClipboard();
    const shop = useShopInfo();
    const api = useProductSaveApi(locale);
    const { editingLocale, mainLocale } = useEditingLocale();
    const isNew = product === null;
    const productId = product?.id ?? null;
    const isTrashed = product?.deletedAt !== null && product?.deletedAt !== undefined;
    const defaultThreshold = product?.defaultLowStockThreshold ?? 5;

    /** The server's copy as form values: the save's diff baseline. It follows every refetch. */
    const saved = useMemo(
        () =>
            product === null
                ? emptyProductDetailValues()
                : productToFormValues(product, { variations, inventory }, editingLocale, mainLocale),
        [product, variations, inventory, editingLocale, mainLocale],
    );
    const savedRef = useRef(saved);
    savedRef.current = saved;
    const form = useForm<ProductDetailFormValues>({
        resolver: zodResolver(productDetailSchema),
        defaultValues: saved,
        mode: "onSubmit",
        reValidateMode: "onChange",
    });
    /** A refetch (after a save, another tab) re-seeds the form while it has no unsaved changes. */
    useEffect(() => {
        if (!form.formState.isDirty) form.reset(saved);
    }, [saved, form]);

    useEffect(() => {
        for (const key of RETIRED_GRID_KEYS) resetSectionGridStorage(key);
    }, []);

    /** On `/new` the slug follows the name until the slug itself is edited. */
    const slugEdited = useRef(!isNew);
    const name = useWatch({ control: form.control, name: "name" });
    useEffect(() => {
        if (slugEdited.current) return;
        const next = normalizePageSlug(name ?? "");
        if (next !== form.getValues("slug")) form.setValue("slug", next, { shouldDirty: true });
    }, [name, form]);
    const onSlugEdit = useCallback(() => {
        slugEdited.current = true;
    }, []);
    const slugState = useProductSlugState(form.control, productId);

    const [conflict, setConflict] = useState<{ updatedAt: string | null } | null>(null);
    const refetchRecord = useCallback(async () => {
        if (productId === null) return;
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["admin", "product", productId] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "product-variations", productId] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "products", productId] }),
        ]);
    }, [productId, queryClient]);

    const save = async (
        values: ProductDetailFormValues,
        {
            leave,
            applyServerErrors,
        }: { leave: (navigate: () => void) => Promise<void>; applyServerErrors: (errors: Record<string, string>) => void },
        options: { force?: boolean } = {},
    ) => {
        try {
            const result = await runProductSave({
                values,
                saved: isNew ? null : savedRef.current,
                productId,
                ifMatch: options.force === true ? undefined : product?.updatedAt,
                api,
                locale: editingLocale,
            });
            form.reset(values);
            void queryClient.invalidateQueries({ queryKey: ["admin", "products", "list"] });
            void queryClient.invalidateQueries({ queryKey: ["admin", "product-counts"] });
            if (result.created) {
                toast.add({ title: t("toasts.created"), timeout: 2500, data: { tone: "success" } });
                await leave(() => router.replace(routes.products.detail.generate({ id: result.productId })));
                return;
            }
            await refetchRecord();
            toast.add({ title: t("toasts.saved"), timeout: 2500, data: { tone: "success" } });
        } catch (error) {
            const failure = parseSaveFailure(error);
            const step = error instanceof ProductSaveError ? error.step : "product";
            if (failure.conflictUpdatedAt !== null || failure.status === 409 || failure.status === 412) {
                setConflict({ updatedAt: failure.conflictUpdatedAt });
                return;
            }
            applyServerErrors(failure.fieldErrors);
            const description =
                failure.message ??
                (failure.status === undefined ? t("toasts.network") : Object.values(failure.fieldErrors)[0]) ??
                t(`toasts.failedAt.${step}`);
            toast.add({
                title: step === "product" ? t("toasts.saveFailed") : t(`toasts.failedAt.${step}`),
                description,
                timeout: 6000,
                data: { tone: "error" },
            });
            /** A created product whose versions or stock failed still exists: go to it, the form re-seeds there. */
            if (error instanceof ProductSaveError && isNew && error.productId !== null) {
                form.reset(values);
                const productId = error.productId;
                await leave(() => router.replace(routes.products.detail.generate({ id: productId })));
                return;
            }
            if (step !== "product") await refetchRecord();
        }
    };

    const disabledReason = (() => {
        if (isTrashed) return undefined;
        if (slugState === "taken") return tErrors("slug_taken");
        if (slugState === "checking") return tErrors("slugChecking");
        return undefined;
    })();
    const record = useRecordForm({
        form,
        fieldOrder: FIELD_ORDER,
        disabledReason,
        canSave: !isTrashed,
        savePristine: isNew,
        onSubmit: (values, helpers) => save(values, helpers),
    });

    const type = useWatch({ control: form.control, name: "type" });
    const storefrontUrl = useMemo(() => {
        const origin = shop?.storefrontUrl;
        if (!origin || product === null) return null;
        const slug = saved.slug.trim();
        if (slug === "") return null;
        return `${origin.replace(/\/$/, "")}/product/${encodeURIComponent(slug)}`;
    }, [shop?.storefrontUrl, product, saved.slug]);
    const isPublished = saved.status === "publish" && !isTrashed;

    const duplicate = useDuplicateProduct();
    const restore = useRestoreProducts();
    const [removing, setRemoving] = useState<RemoveProductTarget | null>(null);
    const removeTarget = (mode: RemoveProductTarget["mode"]): RemoveProductTarget | null =>
        product === null
            ? null
            : { mode, product: { id: product.id, name: { fa: saved.name, en: saved.name } } as unknown as AdminProduct };

    const reportItem = useReportMenuItem("product", {
        topic: "catalog",
        ref: product === null ? undefined : { kind: "product", id: product.id },
    });
    const overflow: RecordMenuItem[] =
        product === null
            ? []
            : [
                  {
                      id: "duplicate",
                      label: t("menu.duplicate"),
                      icon: <CopyPlus aria-hidden="true" />,
                      disabled: duplicate.isPending,
                      onSelect: async () => {
                          if (!(await record.guard.confirm())) return;
                          try {
                              const result = await duplicate.mutateAsync({ id: product.id });
                              toast.add({ title: t("toasts.duplicated"), timeout: 2500, data: { tone: "success" } });
                              await record.guard.leave(() =>
                                  router.push(routes.products.detail.generate({ id: result.data.id })),
                              );
                          } catch {
                              toast.add({ title: t("toasts.duplicateFailed"), data: { tone: "error" } });
                          }
                      },
                  },
                  {
                      id: "copyLink",
                      label: t("menu.copyLink"),
                      icon: <Link2 aria-hidden="true" />,
                      disabled: storefrontUrl === null,
                      description: storefrontUrl === null ? t("menu.noLink") : undefined,
                      onSelect: () => {
                          if (storefrontUrl !== null) copy(storefrontUrl);
                      },
                  },
                  {
                      id: "copyId",
                      label: t("menu.copyId"),
                      icon: <Hash aria-hidden="true" />,
                      onSelect: () => copy(String(product.id)),
                  },
                  reportItem,
                  isTrashed
                      ? {
                            id: "delete",
                            label: t("menu.deleteForever"),
                            icon: <Trash2 aria-hidden="true" />,
                            tone: "danger" as const,
                            separatorBefore: true,
                            onSelect: () => setRemoving(removeTarget("force")),
                        }
                      : {
                            id: "trash",
                            label: t("menu.trash"),
                            icon: <Trash2 aria-hidden="true" />,
                            tone: "danger" as const,
                            separatorBefore: true,
                            onSelect: () => setRemoving(removeTarget("trash")),
                        },
              ];
    const folded: RecordMenuItem[] =
        product === null
            ? []
            : [
                  {
                      id: "view",
                      label: t("viewOnStore"),
                      icon: <ExternalLink aria-hidden="true" />,
                      href: storefrontUrl ?? undefined,
                      external: true,
                      disabled: !isPublished || storefrontUrl === null,
                      description: isPublished
                          ? storefrontUrl === null
                              ? t("menu.noLink")
                              : undefined
                          : t("viewOnStoreDisabled"),
                  },
              ];

    const versionsCount = saved.versions.filter((version) => version.status !== "archived").length;
    const meta =
        product === null ? undefined : (
            <span className="flex flex-wrap items-center gap-x-1.5">
                {saved.sku ? (
                    <>
                        <bdi dir="ltr" className="font-mono">
                            {saved.sku}
                        </bdi>
                        <span aria-hidden="true">·</span>
                    </>
                ) : null}
                <span>
                    {saved.type === "variable" ? t("meta.versions", { count: versionsCount }) : t(`meta.type.${saved.type}`)}
                </span>
                <span aria-hidden="true">·</span>
                <span title={formatDate(product.createdAt, locale)}>
                    {t("meta.created", { date: formatDate(product.createdAt, locale) })}
                </span>
                <span aria-hidden="true">·</span>
                <span title={formatDate(product.updatedAt, locale)}>
                    {t("meta.edited", { when: formatRelativeTime(product.updatedAt, locale) })}
                </span>
            </span>
        );

    const attention = (() => {
        if (product === null || isTrashed) return null;
        if (saved.type === "variable") {
            const summary = versionsStockSummary(saved.versions, defaultThreshold);
            const live = saved.versions.filter((version) => version.status === "active").length;
            if (live > 0 && summary.out === live) return "out" as const;
            return summary.low + summary.out > 0 ? ("low" as const) : null;
        }
        if (saved.type !== "simple") return null;
        const state = stockAttention(saved.stock, defaultThreshold);
        return state === "ok" ? null : state;
    })();

    const initialMediaSeeds = useMemo(
        () => (product?.images ?? []).map((image) => ({ id: image.mediaId, url: image.url, variants: image.variants })),
        [product?.images],
    );
    const downloadUrls = useMemo(
        () => new Map((product?.downloads ?? []).map((download) => [download.mediaId, download.url])),
        [product?.downloads],
    );
    const coverMediaId = useWatch({ control: form.control, name: "imageMediaIds.0" }) ?? null;
    const isDigital = useWatch({ control: form.control, name: "isDigital" });
    useTabTitle(
        product === null
            ? null
            : titleParts(
                  titleValue(saved.name || t("untitled"), locale),
                  product.status === "publish" ? null : tStatus(product.status),
              ),
    );
    const requestVariable = useCallback(() => form.setValue("type", "variable", { shouldDirty: true }), [form]);

    return (
        <FormProvider {...form}>
            <MediaUrlMapProvider initial={initialMediaSeeds}>
                <RecordPage
                    archetype="split"
                    form={record}
                    header={{
                        title:
                            product === null ? (
                                t("titleNew")
                            ) : (
                                <span dir="auto" title={saved.name || undefined}>
                                    {saved.name || t("untitled")}
                                </span>
                            ),
                        back: { href: routes.products.list.generate(), label: t("backToList") },
                        badges:
                            product === null ? undefined : (
                                <>
                                    <StatusBadge tone={isTrashed ? "neutral" : STATUS_TONE[saved.status]}>
                                        {tStatus(saved.status)}
                                    </StatusBadge>
                                    {attention !== null && (
                                        <StatusBadge tone={attention === "out" ? "danger" : "warning"} dot={false}>
                                            {t(`attention.${attention}`)}
                                        </StatusBadge>
                                    )}
                                </>
                            ),
                        subtitle: meta,
                        overflow: overflow.length > 0 ? <RecordOverflowMenu items={overflow} folded={folded} /> : undefined,
                        actions: isNew ? <SaveDraftButton /> : <ViewOnStoreButton url={storefrontUrl} enabled={isPublished} />,
                        primaryAction: isNew ? <PublishButton /> : <RecordSaveButton label={t("save")} />,
                    }}
                    banner={
                        isTrashed ? (
                            <RecordBanner
                                tone="danger"
                                action={
                                    <Button
                                        type="button"
                                        size="sm"
                                        isLoading={restore.isPending}
                                        onClick={async () => {
                                            try {
                                                await restore.mutateAsync({ ids: [product!.id] });
                                                await refetchRecord();
                                                toast.add({ title: t("toasts.restored"), data: { tone: "success" } });
                                            } catch {
                                                toast.add({ title: t("toasts.restoreFailed"), data: { tone: "error" } });
                                            }
                                        }}
                                    >
                                        {t("restore")}
                                    </Button>
                                }
                            >
                                {t("trashedBanner")}
                            </RecordBanner>
                        ) : product?.isSample === true ? (
                            <RecordBanner
                                tone="neutral"
                                action={
                                    <RemoveSamplesButton
                                        onRemoved={() =>
                                            void record.guard.leave(() => router.push(routes.products.list.generate()))
                                        }
                                    />
                                }
                            >
                                {tSamples("product")}
                            </RecordBanner>
                        ) : undefined
                    }
                    lead={
                        <fieldset disabled={isTrashed} className="contents">
                            <StatusCard
                                isNew={isNew}
                                createdAt={product?.createdAt ?? null}
                                updatedAt={product?.updatedAt ?? null}
                                savedVersionCount={
                                    saved.versions.filter((version) => version.id !== null && version.status !== "archived")
                                        .length
                                }
                            />
                        </fieldset>
                    }
                    main={
                        <fieldset disabled={isTrashed} className="contents">
                            {product !== null && (
                                <ProductStatsStrip product={product} saved={saved} defaultThreshold={defaultThreshold} />
                            )}
                            {isNew && <NewModeCard />}
                            <BasicsCard />
                            <ImagesCard />
                            {(type === "simple" || type === "external") && <PricingCard defaultThreshold={defaultThreshold} />}
                            {type === "variable" && (
                                <VersionsCard defaultThreshold={defaultThreshold} coverMediaId={coverMediaId} />
                            )}
                            {(type === "variable" || type === "grouped") && <ParentIdentifiersCard />}
                            {type !== "grouped" && type !== "external" && <SpecsCard onRequestVariableType={requestVariable} />}
                            {type === "external" && <ExternalLinkCard />}
                            {type === "grouped" && <GroupedCard productId={productId} />}
                            {isDigital && (type === "simple" || type === "variable") && (
                                <DownloadsCard initialUrls={downloadUrls} />
                            )}
                            {(type === "simple" || type === "variable") && (
                                <ShippingCard shippingClassOptions={shippingClassOptions} />
                            )}
                            <SeoCard productId={productId} slugState={slugState} onSlugEdit={onSlugEdit} />
                            <RelatedCard productId={productId} />
                        </fieldset>
                    }
                    aside={
                        <fieldset disabled={isTrashed} className="contents">
                            <OrganisationCard />
                            {type !== "grouped" && <TaxCard taxClassOptions={taxClassOptions} />}
                            {productId !== null && <WaitlistCard productId={productId} />}
                            <MoreSettingsCard />
                        </fieldset>
                    }
                >
                    <OverlayTarget target={removing} identity={(row) => `${row.mode}:${row.product.id}`}>
                        {(row, { open }) => (
                            <RemoveProductDialog
                                open={open}
                                target={row}
                                onOpenChange={(next) => (next ? undefined : setRemoving(null))}
                                onRemoved={(mode) => {
                                    if (mode === "force")
                                        void record.guard.leave(() => router.push(routes.products.list.generate()));
                                    else void refetchRecord();
                                }}
                            />
                        )}
                    </OverlayTarget>
                    <OverlayTarget target={conflict} identity={(row) => row.updatedAt ?? "unknown"}>
                        {(row, { open }) => (
                            <ConflictDialog
                                open={open}
                                serverUpdatedAt={row.updatedAt}
                                onReload={async () => {
                                    setConflict(null);
                                    form.reset(savedRef.current);
                                    await refetchRecord();
                                    form.reset(savedRef.current);
                                }}
                                onOverwrite={async () => {
                                    setConflict(null);
                                    await save(
                                        form.getValues(),
                                        { leave: record.guard.leave, applyServerErrors: record.applyServerErrors },
                                        { force: true },
                                    );
                                }}
                                onClose={() => setConflict(null)}
                            />
                        )}
                    </OverlayTarget>
                </RecordPage>
            </MediaUrlMapProvider>
        </FormProvider>
    );
}

/** The parent SKU and GTIN of a variable or grouped product, which has no price card to hold them. */
function ParentIdentifiersCard() {
    const t = useTranslations("Products.record.pricing");
    return (
        <RecordCard title={t("identifiers")}>
            <IdentifierFields />
        </RecordCard>
    );
}

/** «مشاهده در فروشگاه»: disabled with its reason until the product is published (no draft preview yet). */
function ViewOnStoreButton({ url, enabled }: { url: string | null; enabled: boolean }) {
    const t = useTranslations("Products.record");
    if (enabled && url !== null) {
        return (
            <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                <ExternalLink aria-hidden="true" />
                {t("viewOnStore")}
            </a>
        );
    }
    return (
        <Button size="sm" type="button" disabledReason={t("viewOnStoreDisabled")}>
            <ExternalLink aria-hidden="true" />
            {t("viewOnStore")}
        </Button>
    );
}

/** Sets the status the `/new` header buttons stand for, then submits the page form. */
function useSubmitAs() {
    const state = useRecordFormState();
    const { setValue } = useFormContext<ProductDetailFormValues>();
    return (status: ProductDetailFormValues["status"]) => {
        setValue("status", status, { shouldDirty: true });
        const element = state === null ? null : document.getElementById(state.formId);
        if (element instanceof HTMLFormElement) element.requestSubmit();
    };
}

/** `/new` outline: «ذخیره به‌عنوان پیش‌نویس». */
function SaveDraftButton() {
    const t = useTranslations("Products.record");
    const state = useRecordFormState();
    const submitAs = useSubmitAs();
    return (
        <Button
            type="button"
            size="sm"
            disabled={state?.isSaving === true}
            disabledReason={state?.disabledReason}
            onClick={() => submitAs("draft")}
        >
            {t("saveDraft")}
        </Button>
    );
}

/** `/new` primary: «انتشار», publishing and creating in one click. */
function PublishButton() {
    const t = useTranslations("Products.record");
    const state = useRecordFormState();
    const submitAs = useSubmitAs();
    return (
        <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={state?.isSaving === true}
            disabledReason={state?.disabledReason}
            onClick={() => submitAs("publish")}
        >
            {t("publish")}
        </Button>
    );
}
