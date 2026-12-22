import { ClientMessages } from "#/lib/i18n/client-messages";
import { ReviewsList } from "#/views/products/reviews";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsReviewsScreen() {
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
