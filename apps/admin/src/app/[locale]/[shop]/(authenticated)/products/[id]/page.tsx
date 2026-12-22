import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ProductDetailLoader } from "#/views/products/detail/product-detail-loader";

interface PageProps {
    params: Promise<{ locale: string; id: string }>;
}

export const generateMetadata = tabMetadata("product");

/**
 * Thin server shell for product detail: resolves the locale for next-intl's static optimization and
 * forwards only the route id into the client loader, which owns the React Query subscriptions
 * (`useProductDetail`, `useTaxClassOptions`, `useShippingClassOptions`) and renders a skeleton while
 * they resolve. No data is fetched here — by design.
 */
export default async function ProductDetailPage({ params }: PageProps) {
    const { locale, id } = await params;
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
            <ProductDetailLoader productId={Number(id)} />
        </ClientMessages>
    );
}
