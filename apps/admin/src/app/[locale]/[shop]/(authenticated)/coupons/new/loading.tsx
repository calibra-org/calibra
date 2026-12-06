import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The new-coupon page's geometry (split, summary lead, no stats) while it streams in. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={1} />;
}
