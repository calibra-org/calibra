import { ListingSkeleton } from "#/templates/bazaar/catalog/listing-skeleton";

/** `/search` loading state: the listing skeleton (search results share the listing layout). */
export default function Loading() {
    return <ListingSkeleton withCrumbs={false} />;
}
