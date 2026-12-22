import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { OrdersDetail } from "#/views/orders/detail/orders-detail";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale, id } = await params;
    const t = await getTranslations({ locale, namespace: "Orders.record" });
    return { title: /^\d+$/.test(id) ? t("title", { number: id }) : t("metaTitle") };
}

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
