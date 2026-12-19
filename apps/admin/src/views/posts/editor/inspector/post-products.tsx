"use client";

import { type PostDocument, postProductIds } from "@raayti/composer/post";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { Package } from "#/icons";
import { formatMoney, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useProductPickerRows } from "#/lib/queries/product-picker";
import { routes } from "#/lib/routes";
import { textDirection } from "#/lib/text-direction";

import { InspectorGroup } from "../inspector-section";

/**
 * «محصولات این نوشته» (feature F4): the products the body shows (product cards and hand-picked
 * grids), each a row with its thumbnail, name (up to two lines: a name that mixes Persian and Latin
 * cannot be cut cleanly on one) and price that opens the product in a new tab. A
 * product deleted since says so. Hidden while the body shows none.
 */
export function PostProducts({ document }: { document: PostDocument }) {
    const t = useTranslations("PostEditor.products");
    const locale = useLocale() as Locale;
    const ids = useMemo(() => postProductIds(document), [document]);
    const rows = useProductPickerRows(ids);
    if (ids.length === 0) return null;

    return (
        <InspectorGroup
            id="products"
            collapsible
            defaultOpen
            title={t("title")}
            count={formatNumber(ids.length, locale)}
            testId="post-products"
        >
            <ul className="-mx-2 flex flex-col">
                {rows.map((state) => {
                    if (state.status === "loading") {
                        return (
                            <li key={state.id} className="flex h-9 items-center gap-2 px-2">
                                <Skeleton className="size-6 rounded-sm" />
                                <Skeleton className="h-3 flex-1" />
                            </li>
                        );
                    }
                    if (state.status === "missing" || state.row.deleted) {
                        return (
                            <li
                                key={state.id}
                                className="flex h-9 items-center gap-2 px-2 text-danger text-ui"
                                data-testid="post-product-missing"
                            >
                                <span className="grid size-6 shrink-0 place-items-center rounded-sm bg-inset">
                                    <Package className="size-3.5" aria-hidden="true" />
                                </span>
                                {t("deleted")}
                            </li>
                        );
                    }
                    const product = state.row;
                    return (
                        <li key={state.id}>
                            <Link
                                href={routes.products.detail.generate({ id: product.id }) as never}
                                target="_blank"
                                rel="noopener"
                                className="flex min-h-9 items-center gap-2 rounded-md px-2 py-1 outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:outline-2 focus-visible:outline-ring"
                                data-testid="post-product"
                            >
                                {product.thumbnailUrl ? (
                                    // oxlint-disable-next-line nextjs/no-img-element -- a 24px product thumbnail from the shop's own storage
                                    <img
                                        src={product.thumbnailUrl}
                                        alt=""
                                        loading="lazy"
                                        className="size-6 shrink-0 rounded-sm bg-inset object-cover"
                                    />
                                ) : (
                                    <span className="grid size-6 shrink-0 place-items-center rounded-sm bg-inset text-muted-foreground">
                                        <Package className="size-3.5" aria-hidden="true" />
                                    </span>
                                )}
                                <span
                                    dir={textDirection(product.name)}
                                    className="line-clamp-2 min-w-0 flex-1 text-start text-foreground text-ui leading-snug"
                                    title={product.name}
                                >
                                    {product.name}
                                </span>
                                {product.price === null ? null : (
                                    <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
                                        {formatMoney(product.price, locale)}
                                    </span>
                                )}
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </InspectorGroup>
    );
}
