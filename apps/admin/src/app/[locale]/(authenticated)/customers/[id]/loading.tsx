import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the customer streams in; the same geometry as the record page. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" stats mainCards={3} asideCards={3} />;
}
