import { Package } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { OrderList } from "#/components/account/order-list";
import { ProfileForm } from "#/components/account/profile-form";
import { buttonClass } from "#/components/ui/button";
import { Card, EmptyState } from "#/components/ui/misc";
import { getMe, getOrders } from "#/lib/data";
import { Link } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("title"), robots: { index: false } };
}

/** Account overview: greeting, profile, and the three most recent orders. */
export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, tc, me, orders] = await Promise.all([
        getTranslations("account"),
        getTranslations("common"),
        getMe(),
        getOrders(1).catch(() => null),
    ]);
    const name = [me?.customer?.first_name, me?.customer?.last_name].filter(Boolean).join(" ");
    const recent = orders?.data.slice(0, 3) ?? [];
    return (
        <div className="space-y-8">
            <h2 className="text-2xl font-extrabold text-foreground">{t("hello", { name: name || "empty" })}</h2>
            <section aria-labelledby="recent" className="space-y-3">
                <div className="flex items-center justify-between">
                    <h3 id="recent" className="text-lg font-bold text-foreground">
                        {t("recentOrders")}
                    </h3>
                    {recent.length > 0 ? (
                        <Link href="/account/orders" className="text-sm font-semibold text-accent-ink hover:underline">
                            {tc("viewAll")}
                        </Link>
                    ) : null}
                </div>
                {recent.length === 0 ? (
                    <EmptyState
                        icon={<Package aria-hidden="true" className="size-8" />}
                        title={t("noOrders")}
                        action={
                            <Link href="/products" className={buttonClass()}>
                                {tc("allProducts")}
                            </Link>
                        }
                    />
                ) : (
                    <OrderList orders={recent} />
                )}
            </section>
            <Card className="p-5 sm:p-6">
                <h3 className="mb-4 text-lg font-bold text-foreground">{t("profile")}</h3>
                <ProfileForm
                    firstName={me?.customer?.first_name ?? ""}
                    lastName={me?.customer?.last_name ?? ""}
                    phone={me?.customer?.phone ?? null}
                />
            </Card>
        </div>
    );
}
