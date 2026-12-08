import { DocumentPageSkeleton } from "#/components/page-skeletons";

/** Shown on the click while the page streams in; also the boundary the router prefetches up to. */
export default function Loading() {
    return <DocumentPageSkeleton />;
}
