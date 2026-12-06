import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The collection record page's geometry (split: basics, products, preview; visibility, image, details). */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={3} />;
}
