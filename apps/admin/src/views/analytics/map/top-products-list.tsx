"use client";

import type { Locale } from "@raayti/shared/i18n";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { ScrollArea } from "#/components/ui/scroll-area";
import { formatMoney, formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { AdminRegionalProvinceDetail } from "#/lib/types";

import { itemVariants, listVariants } from "./motion-variants";

interface TopProductsListProps {
    products: AdminRegionalProvinceDetail["topProducts"];
    locale: Locale;
}

/**
 * The province's best sellers, in the side panel beside its map (same frame as `CountyList`, so
 * switching between the two never moves anything). One compact row each: rank, thumbnail, the name
 * on one line and a muted «۲ عدد · ۲۹۹٬۹۹۸٬۰۰۰ تومان». No proportional bars: with a handful of
 * units they exaggerate tiny differences. The SKU is in the row's tooltip; the row opens the product.
 */
export function TopProductsList({ products, locale }: TopProductsListProps) {
    const t = useTranslations("OrdersMap");
    const tCommon = useTranslations("Common");

    if (products.length === 0) {
        return (
            <div className="flex min-h-0 flex-1 items-center justify-center">
                <p className="py-4 text-center text-muted-foreground text-meta">{tCommon("noResults")}</p>
            </div>
        );
    }

    return (
        <div className="-mx-3 flex min-h-0 flex-1 flex-col overflow-hidden">
            <ScrollArea className="h-full">
                <motion.ul className="flex flex-col gap-0.5 p-2" variants={listVariants} initial="hidden" animate="show">
                    {products.map((product, index) => (
                        <motion.li key={product.productId} variants={itemVariants}>
                            <Link
                                href={routes.products.detail.generate({ id: product.productId }) as never}
                                title={product.sku ? `${product.name} · ${product.sku}` : product.name}
                                className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
                            >
                                <span className="w-4 shrink-0 text-center text-faint text-meta tabular-nums">
                                    {formatNumber(index + 1, locale)}
                                </span>
                                {product.imageUrl ? (
                                    // oxlint-disable-next-line nextjs/no-img-element -- a 28px thumb in a side list; next/image's optimizer adds nothing here
                                    <img
                                        src={product.imageUrl}
                                        alt=""
                                        className="size-7 shrink-0 rounded border border-border bg-muted object-cover"
                                        loading="lazy"
                                    />
                                ) : (
                                    <span className="size-7 shrink-0 rounded border border-border bg-muted" aria-hidden="true" />
                                )}
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="truncate font-medium text-ui">{product.name || t("topProductsLabel")}</span>
                                    <span className="truncate text-meta text-muted-foreground tabular-nums">
                                        {t("productUnits", { count: formatNumber(product.units, locale) })} ·{" "}
                                        {formatMoney(product.revenueMinor, locale)}
                                    </span>
                                </span>
                            </Link>
                        </motion.li>
                    ))}
                </motion.ul>
            </ScrollArea>
        </div>
    );
}
