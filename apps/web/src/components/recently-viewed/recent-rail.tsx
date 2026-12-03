"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { loadProductsByIds } from "#/actions/recently-viewed";
import { ProductCard } from "#/components/product/product-card";
import type { Product } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { readRecent, recentIds } from "#/lib/recently-viewed";
import { routes } from "#/lib/routes";

/**
 * "بازدیدهای اخیر" rail. Signed-in shoppers get their list from the server (`initial`); a guest's
 * comes from this browser and is loaded after mount. The product being viewed is left out, and the
 * rail renders nothing at all while the list is empty.
 */
export function RecentRail({ initial, excludeId = null }: { initial: Product[] | null; excludeId?: number | null }) {
    const t = useTranslations("recent");
    const tc = useTranslations("common");
    const locale = useLocale();
    const [products, setProducts] = useState<Product[]>(() => (initial ?? []).filter((p) => p.id !== excludeId));
    const Arrow = locale === "fa" ? ArrowLeft : ArrowRight;

    useEffect(() => {
        if (initial !== null) return;
        const ids = recentIds(readRecent(), excludeId);
        if (ids.length === 0) return;
        let alive = true;
        void loadProductsByIds(ids)
            .then((loaded) => {
                if (alive) setProducts(loaded);
            })
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, [initial, excludeId]);

    if (products.length === 0) return null;
    return (
        <section aria-label={t("title")} className="space-y-4" data-testid="recent-rail">
            <div className="flex items-end justify-between gap-4">
                <div className="space-y-1">
                    <h2 className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">{t("title")}</h2>
                    <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
                </div>
                {initial !== null ? (
                    <Link
                        href={routes.account.recentlyViewed.generate()}
                        className="group inline-flex shrink-0 items-center gap-1.5 rounded-md py-1 text-sm font-semibold text-accent-ink"
                    >
                        {tc("viewAll")}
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
