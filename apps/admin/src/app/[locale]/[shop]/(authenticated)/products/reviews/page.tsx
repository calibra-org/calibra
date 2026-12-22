import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { ReviewsList } from "#/views/products/reviews";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("reviews");

export default async function ReviewsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        /** A review sheet stacks its product's quick edit, which reuses the product page's fields. */
        <ClientMessages
            namespaces={[
                "Reviews.list",
                "Products.record.errors",
                "Products.record.organisation",
                "Products.record.pricing",
                "Products.record.statusCard",
                "Products.record.stock",
            ]}
        >
            <ReviewsList />
        </ClientMessages>
    );
}
