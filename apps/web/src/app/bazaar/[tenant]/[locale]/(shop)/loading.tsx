import { PageSkeleton } from "#/templates/bazaar/views/system";

/** Route-level loading state for browsing pages (views ship their own finer skeletons). */
export default function Loading() {
    return <PageSkeleton />;
}
