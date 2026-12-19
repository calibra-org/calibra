import { useTranslations } from "next-intl";

import type { CardProduct } from "#/lib/client/card-product";
import { productImageSrc } from "#/lib/product-image";

import { cn } from "../lib/cn";
import { isSoldOut, productHref } from "../lib/product";
import { PriceBlock } from "../product/price-block";
import { ProductImage } from "../product/product-image";
import { ShopLink } from "../ui/link";
import { Rail } from "../ui/rail";
import { FOCUS_RING, PRESSABLE } from "../ui/styles";

import { PostProductTile } from "./body/blocks";
import { BlogSectionHeader } from "./section-header";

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
            <Rail label={t("postProducts")} itemClassName="w-[42%] sm:w-[11rem]" className="gap-4">
                {products.map((product) => (
                    <PostProductTile key={product.id} product={product} sizes="(min-width: 640px) 11rem, 42vw" />
                ))}
            </Rail>
        </section>
    );
}

/** How many products the side list shows, so the side column stays short beside a long outline. */
const ASIDE_MAX = 4;

/**
 * The same products as rows for the post's side column (from `lg`): photo, name (two lines) and
 * price, up to four, so they stay a glance away while reading. The caller titles the box.
 */
export function PostProductsList({ products }: { products: readonly CardProduct[] }) {
    return (
        <ul className="-my-1 flex flex-col divide-y divide-divider">
            {products.slice(0, ASIDE_MAX).map((product) => (
                <li key={product.id} className="py-1">
                    <article
                        className={cn(
                            "group relative -mx-2 flex items-center gap-3 rounded-card p-2 hover:bg-muted",
                            PRESSABLE.row,
                        )}
                    >
                        <div className="relative size-14 shrink-0 overflow-hidden rounded-control bg-surface">
                            <ProductImage src={productImageSrc(product)} alt="" sizes="56px" />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <p className="line-clamp-2 text-meta leading-6 font-medium text-foreground">
                                <ShopLink
                                    href={productHref(product)}
                                    className={cn("rounded-control after:absolute after:inset-0", FOCUS_RING)}
                                >
                                    <bdi>{product.name ?? ""}</bdi>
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
            ))}
        </ul>
    );
}
