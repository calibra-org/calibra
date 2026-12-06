import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The new-page geometry (archetype B: starter pages, then titles and address). */
export default function Loading() {
    return <RecordPageSkeleton archetype="single" mainCards={2} />;
}
