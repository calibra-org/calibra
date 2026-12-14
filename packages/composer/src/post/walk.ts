import type { PostDocument, PostNode } from "./model";

/**
 * Visits every node of a document depth-first, in document order. Defensive about shape (the read
 * path may see a stored document from an older build): anything that is not a node is skipped.
 */
export function walkPost(doc: PostDocument | null | undefined, visit: (node: PostNode) => void): void {
    if (!doc || !Array.isArray(doc.content)) return;
    const stack: unknown[] = [...doc.content].reverse();
    while (stack.length > 0) {
        const node = stack.pop();
        if (node === null || typeof node !== "object" || typeof (node as PostNode).type !== "string") continue;
        visit(node as PostNode);
        const content = (node as { content?: unknown }).content;
        if (Array.isArray(content)) for (let index = content.length - 1; index >= 0; index -= 1) stack.push(content[index]);
    }
}
