import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The page settings geometry (split: titles, SEO, social image; visibility, links, details). */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={3} asideCards={3} />;
}
