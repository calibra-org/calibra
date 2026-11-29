import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { CartView } from "#/components/cart/cart-view";
import { PageHeader } from "#/components/ui/misc";
import { getCart } from "#/lib/data";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("cart");
    return { title: t("title"), robots: { index: false } };
}

/** The shopper's cart, server-rendered from the API and then managed client-side through server actions. */
export default async function CartPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, cart] = await Promise.all([getTranslations("cart"), getCart()]);
    return (
        <div>
            <PageHeader title={t("title")} />
            <CartView initial={cart} />
        </div>
    );
}
