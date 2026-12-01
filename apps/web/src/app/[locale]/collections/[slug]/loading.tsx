import { CatalogSkeleton } from "#/components/ui/skeletons";

/** Streaming fallback for a collection listing (it reads the query string): the catalog in silhouette. */
export default function Loading() {
    return <CatalogSkeleton />;
}
