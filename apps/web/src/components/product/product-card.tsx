import { useTranslations } from "next-intl";

import { PriceBlock } from "#/components/money";
import { ProductImage } from "#/components/product/product-image";
import { Badge } from "#/components/ui/misc";
import type { Product } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";

/** Catalog card: image, name, price (sale-aware), and stock/sale badges. The whole card is one link. */
export function ProductCard({ product, priority = false }: { product: Product; priority?: boolean }) {
    const t = useTranslations("product");
    const image = product.gallery_image_urls?.[0] ?? product.featured_image_url;
    const outOfStock = product.stock_status === "out_of_stock";
    const name = product.name ?? "";
    return (
        <Link
            href={`/product/${encodeURIComponent(product.slug ?? String(product.id))}`}
            className="group flex flex-col overflow-hidden rounded-(--radius-card) border border-border bg-surface shadow-(--shadow-card) transition duration-200 hover:-translate-y-0.5 hover:shadow-(--shadow-lift)"
        >
            <div className="relative aspect-square overflow-hidden bg-muted">
                <ProductImage
                    src={image}
                    alt={name}
                    sizes="(min-width: 1280px) 20vw, (min-width: 768px) 30vw, 50vw"
                    priority={priority}
                    className={
                        outOfStock
                            ? "opacity-60 grayscale transition duration-300 group-hover:scale-105"
                            : "transition duration-300 group-hover:scale-105"
                    }
                />
                <div className="absolute inset-x-2 top-2 flex flex-wrap gap-1.5">
                    {product.on_sale ? <Badge tone="accent">{t("sale")}</Badge> : null}
                    {outOfStock ? <Badge tone="neutral">{t("outOfStock")}</Badge> : null}
                </div>
            </div>
            <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
                <h3 className="line-clamp-2 min-h-[2.75em] text-sm leading-6 font-semibold text-foreground group-hover:text-accent">
                    {name}
                </h3>
                <PriceBlock
                    effective={product.effective_price}
                    regular={product.regular_price}
                    onSale={product.on_sale}
                    size="sm"
                    className="mt-auto"
                />
            </div>
        </Link>
    );
}

/** A responsive grid of product cards. */
export function ProductGrid({ products, eager = 0 }: { products: Product[]; eager?: number }) {
    return (
        <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
            {products.map((product, index) => (
                <li key={product.id} className="flex">
                    <div className="flex w-full">
                        <ProductCard product={product} priority={index < eager} />
                    </div>
                </li>
            ))}
        </ul>
    );
}
