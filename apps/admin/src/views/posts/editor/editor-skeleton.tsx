import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The editor's loading geometry: the canvas, then the inspector's cards. */
export function EditorSkeleton() {
    return <RecordPageSkeleton archetype="split" mainCards={1} asideCards={3} />;
}
