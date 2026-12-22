import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ProductsList } from "#/views/products/list/products-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("products");

/**
 * Products list page. The page itself is a server component (so next-intl's static optimization
 * still kicks in); the interactive list, including TanStack Query hooks and TanStack Table
 * state, lives inside {@link ProductsList} as a client component.
 */
export default async function ProductsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);

    /** The quick edit sheet reuses the product page's price, stock, organisation and status fields. */
    return (
        <ClientMessages
            namespaces={[
                "Products.record.errors",
                "Products.record.organisation",
                "Products.record.pricing",
                "Products.record.statusCard",
                "Products.record.stock",
            ]}
        >
            <ProductsList />
        </ClientMessages>
    );
}
