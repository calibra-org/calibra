import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { productImageSrc } from "#/lib/product-image";

import { cn } from "../lib/cn";
import { isSoldOut, productHref, splitProductName } from "../lib/product";
import { PriceBlock } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import { ShopLink } from "../ui/link";
import { Rail } from "../ui/rail";
import { FOCUS_RING, PRESSABLE } from "../ui/styles";

import { PostProductTile } from "./body/blocks";
import { BlogSectionHeader } from "./section-header";

/** Up to this many products sit in a grid (four across from `sm`); more become a quiet rail. */
const POST_PRODUCTS_GRID_MAX = 4;

/** «محصولات این نوشته» shows only when the body names at least this many live products. */
export const POST_PRODUCTS_MIN = 2;

/**
 * «محصولات این نوشته» after the body: every live product the post names (cards, shelves, links),
 * once each in reading order, as a rail of shop tiles under the magazine's rule.
 */
export function PostProductsRail({ products }: { products: readonly CardProduct[] }) {
    const t = useTranslations("bazaar.blog");
    if (products.length < POST_PRODUCTS_MIN) return null;
    return (
        <section aria-labelledby="post-products" className="flex flex-col gap-5">
            <BlogSectionHeader id="post-products" title={t("postProducts")} />
            {products.length <= POST_PRODUCTS_GRID_MAX ? (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {products.map((product) => (
                        <li key={product.id}>
                            <PostProductTile product={product} sizes="(min-width: 640px) 11rem, 45vw" />
                        </li>
                    ))}
                </ul>
            ) : (
                <Rail label={t("postProducts")} quiet itemClassName="w-[42%] sm:w-[11rem]" className="gap-3">
                    {products.map((product) => (
                        <PostProductTile key={product.id} product={product} sizes="(min-width: 640px) 11rem, 42vw" />
                    ))}
                </Rail>
            )}
        </section>
    );
}

/** How many products the side list shows, so the side column stays within one screen. */
const ASIDE_MAX = 3;

/**
 * The same products as rows for the post's side column (from `lg`): photo, the product type and
 * brand on a muted line over the model name («گوشی موبایل سامسونگ» / «Galaxy A56», split from the
 * catalog name, which stays the link's title) and the price, up to three.
 */
export function PostProductsList({ products }: { products: readonly CardProduct[] }) {
    return (
        <ul className="flex flex-col">
            {products.slice(0, ASIDE_MAX).map((product) => {
                const name = splitProductName(product.name ?? "");
                return (
                    <li key={product.id}>
                        <article
                            className={cn(
                                "group relative flex items-center gap-3 rounded-control p-2 hover:bg-muted",
                                PRESSABLE.row,
                            )}
                        >
                            <div className="relative size-12 shrink-0 overflow-hidden rounded-control bg-surface ring-1 ring-divider">
                                <ProductImage src={productImageSrc(product)} alt="" sizes="48px" />
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col">
                                {name.kind ? (
                                    <p className="truncate text-caption leading-5 text-muted-foreground">{name.kind}</p>
                                ) : null}
                                <p className="truncate text-meta leading-6 font-bold text-foreground">
                                    <ShopLink
                                        href={productHref(product)}
                                        title={product.name ?? undefined}
                                        className={cn("rounded-control after:absolute after:inset-0", FOCUS_RING)}
                                    >
                                        <bdi>{name.model}</bdi>
                                    </ShopLink>
                                </p>
                                <PriceBlock
                                    effective={product.effective_price}
                                    regular={product.regular_price}
                                    onSale={false}
                                    soldOut={isSoldOut(product)}
                                    size="sm"
                                    layout="inline"
                                    align="start"
                                />
                            </div>
                        </article>
                    </li>
                );
            })}
        </ul>
    );
}
