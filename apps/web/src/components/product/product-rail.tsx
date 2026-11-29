import { ChevronLeft, ChevronRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { ProductCard } from "#/components/product/product-card";
import type { Product } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";

/**
 * A titled, horizontally scrolling row of product cards (snap-scrolling on touch, a grid-like row on
 * wide screens). Renders nothing for an empty list so a shop without sale items has no empty rail.
 */
export async function ProductRail({
    title,
    icon,
    href,
    products,
}: {
    title: string;
    icon?: ReactNode;
    href?: string;
    products: Product[];
}) {
    if (products.length === 0) return null;
    const [t, locale] = await Promise.all([getTranslations("common"), getLocale()]);
    const Arrow = locale === "fa" ? ChevronLeft : ChevronRight;
    return (
        <section aria-label={title} className="space-y-4">
            <div className="flex items-center justify-between gap-4">
                <h2 className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-foreground">
                    {icon ? (
                        <span className="grid size-9 place-items-center rounded-xl bg-accent-soft text-accent">{icon}</span>
                    ) : null}
                    {title}
                </h2>
                {href ? (
                    <Link
                        href={href}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
                    >
                        {t("viewAll")}
                        <Arrow aria-hidden="true" className="size-4" />
                    </Link>
                ) : null}
            </div>
            <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:gap-4 [scrollbar-width:none]">
                {products.map((product) => (
                    <li key={product.id} className="flex w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[23%] xl:w-[19%]">
                        <ProductCard product={product} />
                    </li>
                ))}
            </ul>
        </section>
    );
}
