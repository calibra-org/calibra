import type { Metadata } from "next";
import { getTranslations, setRequestLocale, getLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { getInvoice, type OrderInvoice, getAccountOrder } from "#/lib/account-data";
import { getRegions } from "#/lib/data";
import { apiError } from "#/lib/errors";
import { localDigits } from "#/lib/format";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { AccountSkeleton } from "#/templates/bazaar/account/skeleton";
import { AccountInvoiceView } from "#/templates/bazaar/views/account-invoice";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const [{ id }, t, locale] = await Promise.all([params, getTranslations("invoice"), getLocale()]);
    const order = Number.isFinite(Number(id)) ? await getAccountOrder(Number(id)).catch(() => null) : null;
    /** The browser names a saved PDF after the title: the order's own number, never the address's id. */
    return {
        title: order ? t("documentTitle", { number: localDigits(String(order.order_number), locale) }) : t("title"),
        robots: { index: false },
    };
}

/** `/account/orders/[id]/invoice` (bazaar): the printable invoice (or why there is none). */
async function InvoicePageContent({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) notFound();
    const regions = await getRegions();
    let invoice: OrderInvoice | null = null;
    try {
        invoice = await getInvoice(orderId);
        if (!invoice) notFound();
    } catch (error) {
        if (apiError(error).code !== "E_INVOICE_UNAVAILABLE") throw error;
    }
    return <AccountInvoiceView orderId={orderId} invoice={invoice} regions={regions} />;
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function InvoicePage(props: { params: Params }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.orderInvoice.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <InvoicePageContent {...props} />}
        </ShopperHole>
    );
}
