import { Flame, Percent, Sparkles, Star } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ProductImage } from "#/components/product/product-image";
import { ProductRail } from "#/components/product/product-rail";
import { buttonClass } from "#/components/ui/button";
import { getCategories, productRail } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { requireTenant } from "#/lib/tenant/current-tenant";

/**
 * Home: a branded hero (the API has no banner/merchandising endpoint yet, so the hero is built from
 * the shop's own name, tagline, and featured products), top categories, then product rails for
 * featured, on-sale, newest, and most-reviewed products. Every rail is real catalog data; an empty
 * rail simply doesn't render.
 */
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, tenant, categories, featured, onSale, newest, popular] = await Promise.all([
        getTranslations("home"),
        requireTenant(),
        getCategories(),
        productRail({ featured: true, limit: 12, sort: "newest" }),
        productRail({ on_sale: true, limit: 12, sort: "newest" }),
        productRail({ sort: "newest", limit: 12 }),
        productRail({ sort: "popularity", limit: 12 }),
    ]);
    const roots = categories.filter((c) => !c.parent_id).slice(0, 8);
    const heroProducts = (featured.length >= 3 ? featured : newest).filter((p) => p.featured_image_url).slice(0, 3);
    const brand = tenant.branding;

    return (
        <div className="space-y-14">
            <section className="relative overflow-hidden rounded-[2rem] bg-accent text-accent-foreground shadow-(--shadow-lift)">
                <div
                    aria-hidden="true"
                    className="absolute -top-24 -end-24 size-80 rounded-full bg-accent-foreground/10 blur-2xl"
                />
                <div
                    aria-hidden="true"
                    className="absolute -bottom-32 -start-16 size-96 rounded-full bg-accent-foreground/10 blur-3xl"
                />
                <div className="relative grid items-center gap-8 p-7 sm:p-12 lg:grid-cols-[1.1fr_1fr]">
                    <div className="space-y-5">
                        <p className="inline-flex items-center gap-2 rounded-full bg-accent-foreground/15 px-3 py-1 text-xs font-semibold">
                            <Sparkles aria-hidden="true" className="size-3.5" />
                            {t("heroEyebrow", { shop: brand.name })}
                        </p>
                        <h1 className="text-3xl leading-tight font-black tracking-tight sm:text-5xl sm:leading-tight">
                            {brand.tagline || brand.name}
                        </h1>
                        <div className="flex flex-wrap gap-3">
                            <Link
                                href="/products"
                                className={buttonClass(
                                    "secondary",
                                    "lg",
                                    "bg-accent-foreground text-accent hover:bg-accent-foreground/90",
                                )}
                            >
                                {t("heroCta")}
                            </Link>
                            <Link
                                href="/categories"
                                className={buttonClass(
                                    "ghost",
                                    "lg",
                                    "text-accent-foreground ring-1 ring-accent-foreground/40 hover:bg-accent-foreground/10",
                                )}
                            >
                                {t("heroSecondary")}
                            </Link>
                        </div>
                    </div>
                    {heroProducts.length > 0 ? (
                        <div className="hidden grid-cols-3 gap-3 sm:grid">
                            {heroProducts.map((product, index) => (
                                <Link
                                    key={product.id}
                                    href={`/product/${encodeURIComponent(product.slug ?? String(product.id))}`}
                                    className={`relative aspect-[3/4] overflow-hidden rounded-3xl bg-background shadow-(--shadow-lift) ring-4 ring-accent-foreground/20 transition hover:-translate-y-1 ${index === 1 ? "translate-y-6" : ""}`}
                                >
                                    <ProductImage
                                        src={product.gallery_image_urls?.[0] ?? product.featured_image_url}
                                        alt={product.name ?? ""}
                                        sizes="(min-width: 1024px) 15vw, 25vw"
                                        priority
                                    />
                                </Link>
                            ))}
                        </div>
                    ) : null}
                </div>
            </section>

            {roots.length > 0 ? (
                <section aria-labelledby="home-categories" className="space-y-4">
                    <h2 id="home-categories" className="text-xl font-extrabold tracking-tight text-foreground">
                        {t("shopByCategory")}
                    </h2>
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {roots.map((category) => (
                            <li key={category.id}>
                                <Link
                                    href={`/category/${encodeURIComponent(category.slug ?? String(category.id))}`}
                                    className="group flex h-full items-center justify-between gap-3 rounded-3xl border border-border bg-surface p-4 transition hover:border-accent hover:shadow-(--shadow-card) sm:p-5"
                                >
                                    <span className="font-bold text-foreground group-hover:text-accent">{category.name}</span>
                                    <span
                                        aria-hidden="true"
                                        className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-lg font-black text-accent"
                                    >
                                        {[...(category.name ?? "•")][0]}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}

            <ProductRail
                title={t("featured")}
                icon={<Star aria-hidden="true" className="size-4.5" />}
                href="/products?featured=1"
                products={featured}
            />
            <ProductRail
                title={t("onSale")}
                icon={<Percent aria-hidden="true" className="size-4.5" />}
                href="/products?on_sale=1"
                products={onSale}
            />
            <ProductRail
                title={t("newArrivals")}
                icon={<Sparkles aria-hidden="true" className="size-4.5" />}
                href="/products?sort=newest"
                products={newest}
            />
            <ProductRail
                title={t("popular")}
                icon={<Flame aria-hidden="true" className="size-4.5" />}
                href="/products?sort=popularity"
                products={popular}
            />
        </div>
    );
}
