import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The product record page's geometry (stats strip, four main cards, three aside cards), shown on the click. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" stats mainCards={4} asideCards={3} />;
}
