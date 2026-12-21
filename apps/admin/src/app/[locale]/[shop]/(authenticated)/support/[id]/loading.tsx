import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** Shown on the click while the ticket streams in; the same geometry as the thread page. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={2} asideCards={3} />;
}
