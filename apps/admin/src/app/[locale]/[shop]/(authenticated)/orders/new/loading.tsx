import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the new-order page loads; the same geometry as the record page. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={1} />;
}
