import { EditorSkeleton } from "#/views/posts/editor/editor-skeleton";

/** The editor's geometry (canvas, then the inspector's cards) while the post loads. */
export default function Loading() {
    return <EditorSkeleton />;
}
