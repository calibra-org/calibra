import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ProductDetailLoader } from "#/views/products/detail/product-detail-loader";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("productNew");

/**
 * Thin server shell for `New product`: resolves the locale and renders the client loader in create
 * mode. The loader fetches the tax/shipping-class options via React Query and renders the empty
 * editor form once they resolve. No data is fetched here — by design.
 */
export default async function NewProductPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages
            namespaces={[
                "ProductPicker",
                "LinkPicker",
                "Products.detail",
                "Products.list",
                "Products.record",
                "RichTextEditor",
                "Recommendations",
            ]}
        >
            <ProductDetailLoader isNew />
        </ClientMessages>
    );
}
