/// <reference types="next/image-types/global" />
import { CreditCard, Headphones, RotateCcw, Truck } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { cacheLife } from "next/cache";

import raaytiIcon from "#/brand/icon.svg";
import { BrandMark } from "#/components/layout/brand";
import { getCategories } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";

/**
 * The current year in the shop's calendar (Solar Hijri for Persian), cached for a day. Reading the
 * clock during render blocked the prerender of every default-template page (Cache Components); the
 * cached value is prerendered and refreshed daily, which is all a copyright year needs.
 */
async function shopYear(locale: string): Promise<string> {
    "use cache";
    cacheLife("days");
    return new Intl.DateTimeFormat(locale === "fa" ? "fa-IR-u-ca-persian" : "en-GB", {
        year: "numeric",
        timeZone: "Asia/Tehran",
    })
        .format(new Date())
        .replace(/\s.*$/, "");
}

/** Site footer: the shop's promises, brand + tagline, top categories, account links. */
export async function Footer({ tenant }: { tenant: StorefrontTenant }) {
    const [t, th, ta, locale, categories] = await Promise.all([
        getTranslations("common"),
        getTranslations("home"),
        getTranslations("account"),
        getLocale(),
        getCategories(),
    ]);
    const roots = categories.filter((c) => !c.parent_id).slice(0, 6);
    const perks = [
        { icon: Truck, label: th("perkShipping"), body: th("perkShippingBody") },
        { icon: CreditCard, label: th("perkSecure"), body: th("perkSecureBody") },
        { icon: RotateCcw, label: th("perkReturns"), body: th("perkReturnsBody") },
        { icon: Headphones, label: th("perkSupport"), body: th("perkSupportBody") },
    ];
    const year = await shopYear(locale);
    const linkClass = "rounded-sm text-muted-foreground transition-colors hover:text-foreground";
    return (
        <footer className="mt-16 border-t border-border bg-surface pb-24 sm:mt-24 md:pb-0">
            <div className="mx-auto max-w-7xl px-4">
                <ul className="grid grid-cols-2 gap-x-4 gap-y-6 border-b border-border py-8 lg:grid-cols-4">
                    {perks.map(({ icon: Icon, label, body }) => (
                        <li key={label} className="flex items-start gap-3">
                            <Icon aria-hidden="true" strokeWidth={1.6} className="mt-0.5 size-6 shrink-0 text-accent-ink" />
                            <span className="space-y-0.5">
                                <span className="block text-sm font-semibold text-foreground">{label}</span>
                                <span className="block text-xs leading-5 text-muted-foreground">{body}</span>
                            </span>
                        </li>
                    ))}
                </ul>
                <div className="grid gap-10 py-10 md:grid-cols-[2fr_1fr_1fr]">
                    <div className="space-y-3">
                        <div className="flex items-center gap-2.5">
                            <BrandMark name={tenant.branding.name} logoUrl={tenant.branding.logoUrl} />
                            <span className="text-lg font-extrabold text-foreground">{tenant.branding.name}</span>
                        </div>
                        {tenant.branding.tagline ? (
                            <p className="max-w-sm text-sm leading-7 text-muted-foreground">{tenant.branding.tagline}</p>
                        ) : null}
                    </div>
                    {roots.length > 0 ? (
                        <nav aria-label={t("categories")}>
                            <h2 className="mb-3 text-sm font-bold text-foreground">{t("categories")}</h2>
                            <ul className="space-y-2.5 text-sm">
                                {roots.map((c) => (
                                    <li key={c.id}>
                                        <Link
                                            href={routes.category.generate({ slug: c.slug ?? String(c.id) })}
                                            className={linkClass}
                                        >
                                            {c.name}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    ) : null}
                    <nav aria-label={t("account")}>
                        <h2 className="mb-3 text-sm font-bold text-foreground">{t("account")}</h2>
                        <ul className="space-y-2.5 text-sm">
                            <li>
                                <Link href={routes.account.overview.generate()} className={linkClass}>
                                    {ta("overview")}
                                </Link>
                            </li>
                            <li>
                                <Link href={routes.account.orders.generate()} className={linkClass}>
                                    {ta("orders")}
                                </Link>
                            </li>
                            <li>
                                <Link href={routes.cart.generate()} className={linkClass}>
                                    {t("cart")}
                                </Link>
                            </li>
                        </ul>
                    </nav>
                </div>
                <p className="flex flex-wrap justify-between gap-2 border-t border-border py-6 text-xs text-muted-foreground">
                    <span>
                        © {year} {tenant.branding.name}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        {/* oxlint-disable-next-line nextjs/no-img-element -- a tiny static SVG; next/image has nothing to resize */}
                        <img src={raaytiIcon.src} alt="" className="size-4" />
                        {t("poweredBy")}
                    </span>
                </p>
            </div>
        </footer>
    );
}
