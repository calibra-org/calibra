import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { NewOrder } from "#/views/orders/new/new-order";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("orderNew");

export default async function NewOrderPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Orders.new", "ProductPicker"]}>
            <NewOrder />
        </ClientMessages>
    );
}
