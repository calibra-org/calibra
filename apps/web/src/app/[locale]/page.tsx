import { ArrowLeft, ArrowRight } from "lucide-react";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { ProductImage } from "#/components/product/product-image";
import { ProductRail } from "#/components/product/product-rail";
import { RecentlyViewedSection } from "#/components/recently-viewed/recent-section";
import { buttonClass } from "#/components/ui/button";
import { getCategories, listProducts, productRail } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { productImageSrc } from "#/lib/product-image";
import { routes } from "#/lib/routes";
import { requireTenant } from "#/lib/tenant/current-tenant";

/**
 * Home: a branded hero (the API has no banner/merchandising endpoint yet, so it is built from the
 * shop's own name, tagline, catalog size, and featured products), the top categories, then product
 * rails for featured, on-sale, newest, and most-reviewed products. Every rail is real catalog data;
 * an empty rail simply doesn't render.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, activeLocale, tenant, categories, featured, onSale, newest, popular, catalog] = await Promise.all([
        getTranslations("home"),
        getLocale(),
        requireTenant(),
        getCategories(),
        productRail({ featured: true, limit: 12, sort: "newest" }),
        productRail({ on_sale: true, limit: 12, sort: "newest" }),
        productRail({ sort: "newest", limit: 12 }),
        productRail({ sort: "popularity", limit: 12 }),
        listProducts({ limit: 1 }).catch(() => null),
    ]);
    const roots = categories.filter((c) => !c.parent_id).slice(0, 8);
    const heroProducts = (featured.length >= 4 ? featured : [...featured, ...newest])
        .filter((p, i, all) => productImageSrc(p) && all.findIndex((x) => x.id === p.id) === i)
        .slice(0, 4);
    const brand = tenant.branding;
    const total = catalog?.meta.total ?? 0;
    const Arrow = activeLocale === "fa" ? ArrowLeft : ArrowRight;

    return (
        <div className="space-y-14 sm:space-y-20">
            <section className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
                <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-accent-soft [mask-image:radial-gradient(120%_90%_at_100%_0%,black,transparent_70%)]"
                />
                <div className="relative grid items-center gap-8 p-6 sm:p-10 lg:grid-cols-[1.05fr_1fr] lg:gap-12 lg:p-14">
                    <div className="space-y-5 sm:space-y-6">
                        <h1 className="text-3xl leading-[1.25] font-black tracking-tight text-foreground sm:text-5xl sm:leading-[1.2]">
                            {brand.tagline || brand.name}
                        </h1>
                        <p className="max-w-md text-base leading-8 text-muted-foreground">
                            {total > 0
                                ? t("heroBody", { shop: brand.name, count: total, formatted: formatNumber(total, activeLocale) })
                                : t("heroBodyEmpty", { shop: brand.name })}
                        </p>
                        <div className="flex flex-wrap gap-3">
                            <Link href={routes.products.generate()} className={buttonClass("primary", "lg")}>
                                {t("heroCta")}
                                <Arrow aria-hidden="true" className="size-4.5" />
                            </Link>
                            <Link href={routes.categories.generate()} className={buttonClass("outline", "lg")}>
                                {t("heroSecondary")}
                            </Link>
                        </div>
                    </div>
                    {heroProducts.length >= 2 ? (
                        <ul className="grid grid-cols-2 gap-3 sm:gap-4">
                            {heroProducts.map((product, index) => (
                                <li key={product.id} className={index % 2 === 1 ? "translate-y-5" : undefined}>
                                    <Link
                                        href={routes.product.generate({ slug: product.slug ?? String(product.id) })}
                                        className="group block rounded-xl border border-border bg-surface p-2 shadow-card transition duration-300 ease-out hover:-translate-y-1 hover:shadow-lift"
                                    >
                                        <span className="relative block aspect-square overflow-hidden rounded-lg bg-muted">
                                            <ProductImage
                                                src={productImageSrc(product)}
                                                alt={product.name ?? ""}
                                                sizes="(min-width: 1024px) 20vw, 45vw"
                                                priority
                                                className="transition-transform duration-500 group-hover:scale-[1.04]"
                                            />
                                        </span>
                                        <span className="mt-2 line-clamp-1 px-1 text-xs font-medium text-foreground">
                                            {product.name}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>
            </section>

            {roots.length > 0 ? (
                <section aria-labelledby="home-categories" className="space-y-4">
                    <h2 id="home-categories" className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
                        {t("shopByCategory")}
                    </h2>
                    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                        {roots.map((category) => (
                            <li key={category.id}>
                                <Link
                                    href={routes.category.generate({ slug: category.slug ?? String(category.id) })}
                                    className="group flex h-full min-h-16 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3.5 transition hover:border-border-strong hover:shadow-card"
                                >
                                    <span className="text-sm font-semibold text-foreground sm:text-[0.95rem]">
                                        {category.name}
                                    </span>
                                    <Arrow
                                        aria-hidden="true"
                                        className="size-4 shrink-0 text-muted-foreground transition group-hover:text-accent-ink"
                                    />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            <ProductRail
                title={t("onSale")}
                subtitle={t("onSaleBody")}
                href={routes.products.generate(undefined, { on_sale: "1" })}
                products={onSale}
            />
            <ProductRail
                title={t("featured")}
                href={routes.products.generate(undefined, { featured: "1" })}
                products={featured}
            />
            <ProductRail
                title={t("newArrivals")}
                href={routes.products.generate(undefined, { sort: "newest" })}
                products={newest}
            />
            <ProductRail
                title={t("popular")}
                href={routes.products.generate(undefined, { sort: "popularity" })}
                products={popular}
            />
            <RecentlyViewedSection />
        </div>
    );
}
