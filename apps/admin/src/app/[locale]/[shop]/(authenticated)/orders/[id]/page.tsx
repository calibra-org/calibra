import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { OrdersDetail } from "#/views/orders/detail/orders-detail";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("order");

export default async function OrderDetailPage({ params }: PageProps) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages
            namespaces={[
                "Orders.record",
                "Orders.pdf",
                "PdfExport",
                "Orders.detail.addressForm",
                "Orders.list.riskFlags",
                "Orders.new.address",
                "ProductPicker",
            ]}
        >
            <OrdersDetail id={Number(id)} />
        </ClientMessages>
    );
}
