import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the return streams in; the same geometry as the record page. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={3} />;
}
