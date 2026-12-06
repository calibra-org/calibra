import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The coupon record page's geometry (split, stats strip, summary lead) while it streams in. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" stats mainCards={4} asideCards={1} />;
}
