import { ArrowLeft, ArrowRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { ProductCard } from "#/components/product/product-card";
import type { Product } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";

/**
 * A titled, horizontally scrolling row of product cards (snap-scrolling on touch; five across on
 * wide screens). Renders nothing for an empty list, so a shop without sale items has no empty rail.
 */
export async function ProductRail({
    title,
    subtitle,
    href,
    products,
}: {
    title: string;
    subtitle?: string;
    href?: string;
    products: Product[];
}) {
    if (products.length === 0) return null;
    const [t, locale] = await Promise.all([getTranslations("common"), getLocale()]);
    const Arrow = locale === "fa" ? ArrowLeft : ArrowRight;
    return (
        <section aria-label={title} className="space-y-4">
            <div className="flex items-end justify-between gap-4">
                <div className="space-y-1">
                    <h2 className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">{title}</h2>
                    {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
                </div>
                {href ? (
                    <Link
                        href={href}
                        className="group inline-flex shrink-0 items-center gap-1.5 rounded-md py-1 text-sm font-semibold text-accent-ink"
                    >
                        {t("viewAll")}
                        <Arrow
                            aria-hidden="true"
                            className="size-4 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
                        />
                    </Link>
                ) : null}
            </div>
            <ul className="scrollbar-none relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-3 sm:gap-4">
                {products.map((product) => (
                    <li key={product.id} className="w-[44%] shrink-0 snap-start sm:w-[30%] lg:w-[22.5%] xl:w-[18.4%]">
                        <ProductCard product={product} />
                    </li>
                ))}
            </ul>
        </section>
    );
}
