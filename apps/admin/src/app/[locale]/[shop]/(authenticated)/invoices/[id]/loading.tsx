import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The sales-invoice editor's geometry while it streams in. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={2} />;
}
