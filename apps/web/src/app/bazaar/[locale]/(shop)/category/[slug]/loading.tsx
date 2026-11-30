import { ListingSkeleton } from "#/templates/bazaar/catalog/listing-skeleton";

/** `/category/[slug]` loading state: breadcrumbs, title and the listing geometry. */
export default function Loading() {
    return <ListingSkeleton />;
}
