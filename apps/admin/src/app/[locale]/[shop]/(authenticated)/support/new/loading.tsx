import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the new-ticket page loads; the same geometry as the form. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={2} />;
}
