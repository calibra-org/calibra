import { ListingSkeleton } from "#/templates/bazaar/catalog/listing-skeleton";

/** `/collections/<slug>` loading state: the listing's own skeleton (no layout shift when it streams in). */
export default function Loading() {
    return <ListingSkeleton />;
}
