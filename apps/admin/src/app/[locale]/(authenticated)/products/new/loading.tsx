import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The new-product page's geometry (no stats strip on `/new`), shown on the click. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={3} />;
}
