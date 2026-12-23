import { cn } from "@raayti/shared";
import { useTranslations } from "next-intl";

import { PriceBlock } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Skeleton } from "#/components/ui/misc";
import { HeartButton } from "#/components/wishlist/heart-button";
import type { Product } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";

/**
 * Catalog card: a fixed square image tile, a two-line title (always two lines tall), and the price
 * block pinned to the bottom with a reserved sale row — so every card in a row has the same height
 * and every price sits on the same baseline. One sale indicator only: the discount chip. The heart
 * sits on the image corner as a sibling of the link (a button can't live inside an anchor).
 */
export function ProductCard({ product, priority = false }: { product: Product; priority?: boolean }) {
    const t = useTranslations("product");
    const image = productImageSrc(product);
    const outOfStock = product.stock_status === "out_of_stock";
    const name = product.name ?? "";
    return (
        <div className="relative size-full">
            <Link
                href={routes.product.generate({ slug: product.slug ?? String(product.id) })}
                className="group relative flex size-full flex-col rounded-xl border border-border bg-surface p-2 transition-[box-shadow,border-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lift sm:p-2.5"
            >
                <div className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                    <ProductImage
                        src={image}
                        alt={name}
                        sizes="(min-width: 1280px) 18vw, (min-width: 768px) 28vw, 46vw"
                        priority={priority}
                        className={cn(
                            "transition-transform duration-500 ease-out group-hover:scale-[1.04]",
                            outOfStock && "opacity-45 grayscale",
                        )}
                    />
                    {product.is_sample ? (
                        <span
                            data-testid="sample-mark"
                            className="absolute start-2 top-2 rounded-full bg-surface/95 px-2.5 py-0.5 text-2xs font-semibold text-muted-foreground shadow-xs"
                        >
                            {t("sample")}
                        </span>
                    ) : null}
                    {outOfStock ? (
                        <span className="absolute start-2 bottom-2 rounded-full bg-surface/95 px-2.5 py-0.5 text-2xs font-semibold text-muted-foreground shadow-xs">
                            {t("outOfStock")}
                        </span>
                    ) : null}
                </div>
                <div className="flex flex-1 flex-col gap-2 px-1.5 pt-3 pb-1.5">
                    <h3 className="line-clamp-2 h-12 text-sm leading-6 font-medium text-foreground transition-colors group-hover:text-accent-ink">
                        {name}
                    </h3>
                    <div className="mt-auto">
                        {outOfStock ? (
                            <p className="flex min-h-[3.25rem] items-end text-sm font-semibold text-muted-foreground">
                                {t("unavailableShort")}
                            </p>
                        ) : (
                            <PriceBlock
                                effective={product.effective_price}
                                regular={product.regular_price}
                                onSale={product.on_sale}
                                size="sm"
                                reserve
                            />
                        )}
                    </div>
                </div>
            </Link>
            <HeartButton productId={product.id} name={name} className="absolute end-3.5 top-3.5 sm:end-4 sm:top-4" />
        </div>
    );
}

/** The grid's column template, shared with its skeleton so loading and loaded layouts match exactly. */
export const GRID_CLASS = "grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 xl:grid-cols-4";

/** A responsive grid of equal product cards. */
export function ProductGrid({ products, eager = 0, className }: { products: Product[]; eager?: number; className?: string }) {
    return (
        <ul className={cn(GRID_CLASS, className)}>
            {products.map((product, index) => (
                <li key={product.id} className="min-w-0">
                    <ProductCard product={product} priority={index < eager} />
                </li>
            ))}
        </ul>
    );
}

/** A placeholder card with the real card's exact proportions. */
export function ProductCardSkeleton() {
    return (
        <div className="flex flex-col rounded-xl border border-border bg-surface p-2 sm:p-2.5">
            <Skeleton className="aspect-square rounded-lg" />
            <div className="space-y-2 px-1.5 pt-3 pb-1.5">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-5 h-5 w-1/2" />
            </div>
        </div>
    );
}

/** Skeleton grid for loading states. */
export function ProductGridSkeleton({ count = 8, className }: { count?: number; className?: string }) {
    return (
        <ul className={cn(GRID_CLASS, className)} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <li key={i}>
                    <ProductCardSkeleton />
                </li>
            ))}
        </ul>
    );
}
