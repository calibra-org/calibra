import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The order record's geometry (`docs/detail-pages.md` §1.8): the same skeleton the view shows while it loads. */
export default function Loading() {
    return <RecordPageSkeleton archetype="split" mainCards={4} asideCards={3} />;
}
