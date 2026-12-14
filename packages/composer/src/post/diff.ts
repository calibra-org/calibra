import { canonicalJson } from "../core/ids";

import type { PostBlock, PostDocument } from "./model";

/**
 * A block-level diff between two versions of a post: the top-level blocks are matched by content
 * (a longest common subsequence over their canonical JSON), and between two matched blocks a removed
 * and an added block of the same type pair up as `changed`, so the admin can show them side by side.
 * There is no word-level diff.
 */
export type BlockDiff =
    | { kind: "same"; before: PostBlock; after: PostBlock; beforeIndex: number; afterIndex: number }
    | { kind: "changed"; before: PostBlock; after: PostBlock; beforeIndex: number; afterIndex: number }
    | { kind: "removed"; before: PostBlock; beforeIndex: number }
    | { kind: "added"; after: PostBlock; afterIndex: number };

/** The diff from `before` to `after`, in reading order of `after` (removals sit where they were). */
export function diffPostBlocks(before: PostDocument | null | undefined, after: PostDocument | null | undefined): BlockDiff[] {
    const a = before?.content ?? [];
    const b = after?.content ?? [];
    const keyA = a.map((block) => canonicalJson(block));
    const keyB = b.map((block) => canonicalJson(block));
    const n = a.length;
    const m = b.length;
    const width = m + 1;
    /** `lcs[i * width + j]`: the LCS length of `a[i..]` and `b[j..]`. */
    const lcs = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
            lcs[i * width + j] =
                keyA[i] === keyB[j]
                    ? lcs[(i + 1) * width + j + 1]! + 1
                    : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
        }
    }

    const out: BlockDiff[] = [];
    let removed: number[] = [];
    let added: number[] = [];
    /** Pairs the k-th removed block with the k-th added one when their types match. */
    const flush = () => {
        for (let k = 0; k < Math.max(removed.length, added.length); k += 1) {
            const i = removed[k];
            const j = added[k];
            if (i !== undefined && j !== undefined && a[i]!.type === b[j]!.type) {
                out.push({ kind: "changed", before: a[i]!, after: b[j]!, beforeIndex: i, afterIndex: j });
                continue;
            }
            if (i !== undefined) out.push({ kind: "removed", before: a[i]!, beforeIndex: i });
            if (j !== undefined) out.push({ kind: "added", after: b[j]!, afterIndex: j });
        }
        removed = [];
        added = [];
    };

    let i = 0;
    let j = 0;
    while (i < n || j < m) {
        if (i < n && j < m && keyA[i] === keyB[j]) {
            flush();
            out.push({ kind: "same", before: a[i]!, after: b[j]!, beforeIndex: i, afterIndex: j });
            i += 1;
            j += 1;
        } else if (j < m && (i >= n || lcs[i * width + j + 1]! >= lcs[(i + 1) * width + j]!)) {
            added.push(j);
            j += 1;
        } else {
            removed.push(i);
            i += 1;
        }
    }
    flush();
    return out;
}

/** Whether two documents have the same blocks (canonical JSON equality). */
export function samePostDocument(a: PostDocument | null | undefined, b: PostDocument | null | undefined): boolean {
    return canonicalJson(a?.content ?? []) === canonicalJson(b?.content ?? []);
}
