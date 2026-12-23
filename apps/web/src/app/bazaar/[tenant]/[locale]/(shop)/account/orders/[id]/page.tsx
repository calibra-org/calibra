import type { Metadata } from "next";
import { getTranslations, setRequestLocale, getLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getAccountOrder } from "#/lib/account-data";
import { getOrderHistory, getOrderNotes, getPaymentMethods, getRegions } from "#/lib/data";
import { localDigits } from "#/lib/format";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { OrderDetailSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountOrderView } from "#/templates/bazaar/views/account-order";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const [{ id }, t, locale] = await Promise.all([params, getTranslations("order"), getLocale()]);
    const order = Number.isFinite(Number(id)) ? await getAccountOrder(Number(id)).catch(() => null) : null;
    return {
        title: order ? t("number", { number: localDigits(String(order.order_number), locale) }) : t("title"),
        robots: { index: false },
    };
}

/** `/account/orders/[id]` (bazaar): one order with its actions, timeline, totals and delivery. */
async function OrderPageContent({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) notFound();
    const order = await getAccountOrder(orderId);
    if (!order) notFound();
    const [history, notes, regions, methods] = await Promise.all([
        getOrderHistory(orderId),
        getOrderNotes(orderId),
        getRegions(),
        getPaymentMethods(),
    ]);
    return <AccountOrderView data={{ order, history, notes, regions, methods }} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function OrderPage(props: { params: Params }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.order.generate({ id }))}
            fallback={<OrderDetailSkeleton />}
        >
            {() => <OrderPageContent {...props} />}
        </ShopperHole>
    );
}
