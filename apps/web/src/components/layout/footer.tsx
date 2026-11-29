import { CreditCard, Headphones, RotateCcw, Truck } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { BrandMark } from "#/components/layout/brand";
import { getCategories } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";
import type { StorefrontTenant } from "#/lib/tenant/current-tenant";

/** Site footer: shop promises, brand + tagline, top categories, account links. */
export async function Footer({ tenant }: { tenant: StorefrontTenant }) {
    const [t, th, ta, categories] = await Promise.all([
        getTranslations("common"),
        getTranslations("home"),
        getTranslations("account"),
        getCategories(),
    ]);
    const roots = categories.filter((c) => !c.parent_id).slice(0, 6);
    const perks = [
        { icon: Truck, label: th("perkShipping") },
        { icon: CreditCard, label: th("perkSecure") },
        { icon: Headphones, label: th("perkSupport") },
        { icon: RotateCcw, label: th("perkReturns") },
    ];
    return (
        <footer className="mt-20 border-t border-border bg-muted/50 pb-24 md:pb-0">
            <div className="mx-auto max-w-7xl px-4">
                <ul className="grid grid-cols-2 gap-4 border-b border-border py-8 md:grid-cols-4">
                    {perks.map(({ icon: Icon, label }) => (
                        <li key={label} className="flex items-center gap-3 text-sm font-medium text-foreground">
                            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
                                <Icon aria-hidden="true" className="size-5" />
                            </span>
                            {label}
                        </li>
                    ))}
                </ul>
                <div className="grid gap-8 py-10 md:grid-cols-[2fr_1fr_1fr]">
                    <div className="space-y-3">
                        <div className="flex items-center gap-2.5">
                            <BrandMark name={tenant.branding.name} logoUrl={tenant.branding.logoUrl} />
                            <span className="text-lg font-black text-foreground">{tenant.branding.name}</span>
                        </div>
                        {tenant.branding.tagline ? (
                            <p className="max-w-sm text-sm leading-7 text-muted-foreground">{tenant.branding.tagline}</p>
                        ) : null}
                    </div>
                    <nav aria-label={t("categories")}>
                        <h2 className="mb-3 text-sm font-bold text-foreground">{t("categories")}</h2>
                        <ul className="space-y-2 text-sm">
                            {roots.map((c) => (
                                <li key={c.id}>
                                    <Link
                                        href={`/category/${encodeURIComponent(c.slug ?? String(c.id))}`}
                                        className="text-muted-foreground hover:text-accent"
                                    >
                                        {c.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </nav>
                    <nav aria-label={t("account")}>
                        <h2 className="mb-3 text-sm font-bold text-foreground">{t("account")}</h2>
                        <ul className="space-y-2 text-sm">
                            <li>
                                <Link href="/account" className="text-muted-foreground hover:text-accent">
                                    {t("account")}
                                </Link>
                            </li>
                            <li>
                                <Link href="/account/orders" className="text-muted-foreground hover:text-accent">
                                    {ta("orders")}
                                </Link>
                            </li>
                            <li>
                                <Link href="/cart" className="text-muted-foreground hover:text-accent">
                                    {t("cart")}
                                </Link>
                            </li>
                        </ul>
                    </nav>
                </div>
                <p className="border-t border-border py-6 text-center text-xs text-muted-foreground">
                    © {new Date().getFullYear()} {tenant.branding.name} · {t("poweredBy")}
                </p>
            </div>
        </footer>
    );
}
