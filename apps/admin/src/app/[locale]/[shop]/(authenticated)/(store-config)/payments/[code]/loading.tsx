import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the gateway streams in; the same geometry as the record page. */
export default function Loading() {
    return <RecordPageSkeleton archetype="single" mainCards={3} />;
}
