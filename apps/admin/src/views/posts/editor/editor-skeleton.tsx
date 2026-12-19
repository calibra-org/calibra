import { RecordPageSkeleton } from "#/components/record/record-skeleton";

/** The editor's loading geometry: the editor frame (bar, document, the inspector's sections). */
export function EditorSkeleton() {
    return <RecordPageSkeleton archetype="editor" asideCards={3} />;
}
