"use client";

import { useTranslations } from "next-intl";

import { RecordPage } from "#/components/record/record-page";
import { RecordPageSkeleton } from "#/components/record/record-skeleton";
import { RecordLoadError, RecordNotFound } from "#/components/record/record-states";
import { useProductVariations } from "#/lib/products/queries";
import { proxyErrorStatus } from "#/lib/queries/api-client";
import { useProductInventory } from "#/lib/queries/product-stock";
import { useProductDetail, useShippingClassOptions, useTaxClassOptions } from "#/lib/queries/products";
import { routes } from "#/lib/routes";

import { ProductDetail } from "./product-detail";

interface ProductDetailLoaderProps {
    /** Numeric product id for the edit screen; omitted (with `isNew`) for the create screen. */
    productId?: number;
    isNew?: boolean;
}

/** The route skeleton's geometry, shared with `loading.tsx` so nothing jumps when the record lands. */
export const PRODUCT_SKELETON = { archetype: "split", stats: true, mainCards: 4, asideCards: 3 } as const;

/**
 * Client data boundary for the product record page. It waits for the product, its versions and its
 * stock rows (all three are form state, `docs/detail-pages.md` §2.4) plus the tax and shipping
 * classes, showing the route skeleton meanwhile, a not-found page for a missing product and a
 * retryable error otherwise. A failed background refetch keeps the page mounted.
 */
export function ProductDetailLoader({ productId, isNew = false }: ProductDetailLoaderProps) {
    const t = useTranslations("Products.record");
    const id = isNew ? null : (productId ?? 0);
    const validId = id !== null && Number.isInteger(id) && id > 0;
    const taxClasses = useTaxClassOptions();
    const shippingClasses = useShippingClassOptions();
    const detail = useProductDetail(validId ? id : 0);
    const variations = useProductVariations(validId ? id : null);
    const inventory = useProductInventory(validId ? id : null);

    const optionsPending = taxClasses.isPending || shippingClasses.isPending;
    const retry = () => {
        void taxClasses.refetch();
        void shippingClasses.refetch();
        if (validId) {
            void detail.refetch();
            void variations.refetch();
            void inventory.refetch();
        }
    };

    if (isNew) {
        if (optionsPending) return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={3} />;
        if (taxClasses.data === undefined || shippingClasses.data === undefined) return <LoadFailure onRetry={retry} />;
        return (
            <ProductDetail
                product={null}
                variations={[]}
                inventory={[]}
                taxClassOptions={taxClasses.data}
                shippingClassOptions={shippingClasses.data}
            />
        );
    }

    if (validId && (detail.isPending || variations.isPending || inventory.isPending || optionsPending)) {
        return <RecordPageSkeleton {...PRODUCT_SKELETON} />;
    }
    if (!validId || proxyErrorStatus(detail.error) === 404) {
        return (
            <RecordPage
                archetype="single"
                header={{
                    title: t("resource"),
                    back: { href: routes.products.list.generate(), label: t("backToList") },
                    sticky: false,
                }}
                main={
                    <RecordNotFound
                        resource={t("resource")}
                        backHref={routes.products.list.generate()}
                        backLabel={t("backToList")}
                    />
                }
            />
        );
    }
    if (
        detail.data === undefined ||
        variations.data === undefined ||
        inventory.data === undefined ||
        taxClasses.data === undefined ||
        shippingClasses.data === undefined
    ) {
        return <LoadFailure onRetry={retry} isRetrying={detail.isRefetching} />;
    }
    return (
        <ProductDetail
            product={detail.data}
            variations={variations.data}
            inventory={inventory.data}
            taxClassOptions={taxClasses.data}
            shippingClassOptions={shippingClasses.data}
        />
    );
}

/** The header keeps the reader's bearings (back + title) above the retryable error. */
function LoadFailure({ onRetry, isRetrying }: { onRetry: () => void; isRetrying?: boolean }) {
    const t = useTranslations("Products.record");
    return (
        <RecordPage
            archetype="single"
            header={{
                title: t("resource"),
                back: { href: routes.products.list.generate(), label: t("backToList") },
                sticky: false,
            }}
            main={<RecordLoadError onRetry={onRetry} isRetrying={isRetrying} />}
        />
    );
}
