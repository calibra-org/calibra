import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the profile streams in; the same geometry as the page. */
export default function Loading() {
    return <RecordPageSkeleton archetype="single" mainCards={3} />;
}
